import { fnv1a32, type ClassifiedRecord, type CleanedBlock } from '@webrag/core';
import { classifyBlock } from './classify.js';

export interface TransformOptions {
  chunkMaxWords?: number;
  chunkOverlapWords?: number;
  overrides?: ClassifiedRecord[];
}

function splitWithOverlap(text: string, maxWords: number, overlapWords: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return [text];
  const chunks: string[] = [];
  let start = 0;
  while (start < words.length) {
    const end = Math.min(words.length, start + maxWords);
    chunks.push(words.slice(start, end).join(' '));
    if (end >= words.length) break;
    start = Math.max(start + 1, end - overlapWords);
  }
  return chunks;
}

function deriveQuestion(title: string, recordClass: ClassifiedRecord['recordClass']): string {
  const t = title.replace(/^\d+(?:\.\d+)*\s*[.)—–-]\s*/, '').trim();
  if (!t) return 'What information is in this section?';
  if (t.endsWith('?')) return t;
  switch (recordClass) {
    case 'procedure':
      return `How does ${t.toLowerCase()} work?`;
    case 'spec_table':
      return `What are the details for ${t.toLowerCase()}?`;
    case 'policy':
      return `What are the constraints or risks for ${t.toLowerCase()}?`;
    case 'project':
      return `Tell me about the ${t} project`;
    case 'event_talk':
      return `What was the ${t} talk about?`;
    case 'contact':
      return t;
    default:
      return `What about ${t}?`;
  }
}

function deriveParaphrases(
  title: string,
  question: string,
  recordClass: ClassifiedRecord['recordClass'],
  entities: string[]
): string[] {
  const p = new Set<string>();
  const cleanTitle = title.replace(/^\d+(?:\.\d+)*\s*[.)—–-]\s*/, '').trim();
  if (cleanTitle && cleanTitle.toLowerCase() !== question.toLowerCase()) {
    p.add(cleanTitle);
  }
  if (recordClass === 'project' && entities.length > 0) {
    p.add(`${cleanTitle} ${entities.slice(0, 3).join(' ')}`);
  }
  if (recordClass === 'event_talk') {
    const eventName = cleanTitle.split(':')[0]?.trim();
    if (eventName && eventName.length >= 4) p.add(`${eventName} talk`);
  }
  if (recordClass === 'contact') {
    p.add('how do I reach you');
    p.add('linkedin profile');
  }
  if (entities.length >= 2) {
    p.add(entities.slice(0, 4).join(' '));
  }
  return Array.from(p).slice(0, 4);
}

function parseQaBlock(text: string): { question: string; answer: string } | null {
  const m = text.match(/^Q:\s*(.+?)\s+A:\s*(.+)$/i);
  if (m) return { question: m[1].trim(), answer: m[2].trim() };
  return null;
}

/**
 * Stage 4: Transform cleaned blocks into classified, chunked, canonical
 * retrieval records with source citations, paraphrases, and optional overrides.
 */
export function transformBlocks(
  blocks: CleanedBlock[],
  options: TransformOptions = {}
): ClassifiedRecord[] {
  const maxWords = options.chunkMaxWords ?? 130;
  const overlapWords = options.chunkOverlapWords ?? 24;
  const records: ClassifiedRecord[] = [];

  for (const block of blocks) {
    const cls = classifyBlock(block);
    const title = block.heading || block.sourceRef.section || 'Section';

    let links: ClassifiedRecord['links'];
    if (typeof block.meta?.linksJson === 'string' && block.meta.linksJson) {
      try {
        links = JSON.parse(block.meta.linksJson) as ClassifiedRecord['links'];
      } catch {
        links = undefined;
      }
    } else if (block.sourceRef.url) {
      links = [{ label: block.sourceRef.section || 'Open section', url: block.sourceRef.url }];
    }

    if (cls.dropped) {
      records.push({
        id: `drop-${fnv1a32(block.id)}`,
        recordClass: 'boilerplate_drop',
        topic: cls.topic,
        title,
        question: '',
        answer: block.text,
        paraphrases: [],
        entities: cls.entities,
        keywords: cls.keywords,
        qualityScore: cls.qualityScore,
        origin: 'extracted',
        sourceRef: block.sourceRef,
        dropped: true,
        dropReason: cls.dropReason
      });
      continue;
    }

    const qa = parseQaBlock(block.text);
    const extraParaphrases =
      typeof block.meta?.paraphrasesJson === 'string' && block.meta.paraphrasesJson
        ? (JSON.parse(block.meta.paraphrasesJson) as string[])
        : [];

    if (qa) {
      const id =
        (typeof block.meta?.faqId === 'string' && block.meta.faqId) ||
        `rec-${fnv1a32(qa.question + qa.answer.slice(0, 40))}`;
      records.push({
        id,
        recordClass: cls.recordClass,
        topic: cls.topic,
        title: qa.question,
        question: qa.question,
        answer: qa.answer,
        paraphrases: Array.from(
          new Set([...extraParaphrases, ...deriveParaphrases(qa.question, qa.question, cls.recordClass, cls.entities)])
        ),
        entities: cls.entities,
        keywords: cls.keywords,
        qualityScore: cls.qualityScore,
        origin: 'extracted',
        sourceRef: block.sourceRef,
        links
      });
      continue;
    }

    const chunks = splitWithOverlap(block.text, maxWords, overlapWords);
    for (let ci = 0; ci < chunks.length; ci++) {
      const chunkText = chunks[ci];
      const suffix = chunks.length > 1 ? ` (part ${ci + 1}/${chunks.length})` : '';
      const fullTitle = `${title}${suffix}`;
      const question = deriveQuestion(fullTitle, cls.recordClass);
      const id =
        (typeof block.meta?.projectId === 'string' && block.meta.projectId && ci === 0
          ? `proj-${block.meta.projectId}`
          : typeof block.meta?.folder === 'string' && block.meta.folder && ci === 0
            ? `talk-${block.meta.folder}`
            : `rec-${fnv1a32(`${block.id}:${ci}:${fullTitle}`)}`);

      records.push({
        id,
        recordClass: cls.recordClass,
        topic: cls.topic,
        title: fullTitle,
        question,
        answer: chunkText,
        paraphrases: Array.from(
          new Set([...extraParaphrases, ...deriveParaphrases(title, question, cls.recordClass, cls.entities)])
        ),
        entities: cls.entities,
        keywords: cls.keywords,
        qualityScore: cls.qualityScore,
        origin: 'extracted',
        sourceRef: { ...block.sourceRef, quote: chunkText.slice(0, 160) },
        links
      });
    }
  }

  // Merge agent/human-curated overrides cleanly (replace by id or append new)
  if (options.overrides && options.overrides.length > 0) {
    const byId = new Map<string, ClassifiedRecord>();
    for (const r of records) byId.set(r.id, r);
    for (const ov of options.overrides) {
      byId.set(ov.id, ov);
    }
    return Array.from(byId.values());
  }

  return records;
}

/**
 * Export the curated dataset as instruction-tuned JSONL for future Tier 2b/3
 * model distillation or LoRA fine-tuning (including grounded citations + abstention examples).
 */
export function exportSftJsonl(records: ClassifiedRecord[]): string {
  const lines: string[] = [];
  for (const r of records) {
    if (r.dropped) continue;
    const cite = r.sourceRef.page
      ? ` (Source: page ${r.sourceRef.page})`
      : r.sourceRef.anchor
        ? ` (Section: #${r.sourceRef.anchor})`
        : '';
    lines.push(
      JSON.stringify({
        messages: [
          { role: 'system', content: 'Answer strictly using the provided knowledge base and cite the source. If not found, abstain.' },
          { role: 'user', content: r.question },
          { role: 'assistant', content: `${r.answer}${cite}` }
        ],
        meta: {
          id: r.id,
          recordClass: r.recordClass,
          topic: r.topic,
          origin: r.origin,
          sourceRef: r.sourceRef
        }
      })
    );
  }
  return lines.join('\n') + (lines.length ? '\n' : '');
}
