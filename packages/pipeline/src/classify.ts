import type { CleanedBlock, RecordClass } from '@webrag/core';

export interface ClassificationResult {
  recordClass: RecordClass;
  topic: string;
  qualityScore: number;
  entities: string[];
  keywords: string[];
  dropped: boolean;
  dropReason?: string;
}

const BOILERPLATE_RE =
  /^(?:all rights reserved|copyright\s*©|table of contents|prepared by|page \d+|confidential|click here to|accept cookies|scroll$)/i;

const TECH_ENTITY_RE =
  /\b(?:WebGPU|WASM|ONNX|IndexedDB|Cache API|OPFS|Transformers\.js|Model2Vec|MiniLM|BM25|RAG|LLM|SLM|MCP|AG-UI|ADK|FinOps|React|Angular|Signals|Standalone|TypeScript|JavaScript|Node\.js|Vite|Firebase|Kubernetes|GKE|GCP|AWS|Java|Spring Boot|RxJS|Microblink|Trellis|GitHub Universe|ODSC|DevOpsCon|AgentCon|BSides|WeAreDevelopers|Equifax|SJSU|San Jose|San Francisco|New York|Miami|Bloomington|San Diego|Python|Cloud Spanner|ESM|UMD|API|CLI|npm|JSON|PDF|HTML|INT8|FP16|FP32|CPU|GPU|PCA)\b/gi;

function extractEntities(text: string, hint?: unknown): string[] {
  const found = new Set<string>();
  if (Array.isArray(hint)) {
    for (const h of hint) if (typeof h === 'string' && h.trim()) found.add(h.trim());
  }
  const matches = text.match(TECH_ENTITY_RE) ?? [];
  for (const m of matches) found.add(m);
  return Array.from(found).slice(0, 12);
}

function extractKeywords(text: string, heading?: string): string[] {
  const stop = new Set([
    'that', 'this', 'with', 'from', 'your', 'have', 'will', 'what', 'when', 'where',
    'which', 'about', 'into', 'more', 'than', 'also', 'only', 'their', 'there', 'been',
    'would', 'could', 'should', 'using', 'used', 'does', 'over', 'some', 'such', 'like'
  ]);
  const counts = new Map<string, number>();
  const tokens = `${heading ?? ''} ${heading ?? ''} ${text}`.toLowerCase().match(/[a-z0-9][a-z0-9+#._-]{2,}/g) ?? [];
  for (const t of tokens) {
    if (stop.has(t) || /^\d+$/.test(t)) continue;
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([k]) => k);
}

function inferTopic(heading: string | undefined, text: string): string {
  const h = (heading ?? '').toLowerCase();
  const s = `${h} ${text.slice(0, 180).toLowerCase()}`;
  if (/\b(?:storage|cache|indexeddb|opfs|cookie)\b/.test(s)) return 'storage';
  if (/\b(?:model|quantiz\w*|onnx|minilm|embedding\w*|potion|distill\w*|mb|gb)\b/.test(s)) return 'model_and_size';
  if (/\b(?:mileston\w*|phase|roadmap|next concrete|timeline|m\d)\b/.test(s)) return 'roadmap';
  if (/\b(?:risk\w*|mitigat\w*|fallback|limitation\w*|drift|jank)\b/.test(s)) return 'risks';
  if (/\b(?:metric\w*|success|precision|latency|target|constraint\w*)\b/.test(s)) return 'metrics';
  if (/\b(?:stack|npm|package|api|cli|pipeline|build|embed)\b/.test(s)) return 'packaging_and_pipeline';
  if (/\b(?:talk\w*|panel\w*|summit|conference|github universe|odsc|finops x|devopscon|bsides|agentcon)\b/.test(s)) return 'speaking';
  if (/\b(?:project\w*|platform|patent|ag-ui|adk|microblink|trellis|angular)\b/.test(s)) return 'projects';
  if (/\b(?:experience|equifax|pramati|tcs|infor|sjsu|degree|education|award\w*|hackathon)\b/.test(s)) return 'background';
  if (/\b(?:contact|linkedin|email|connect|sessionize|gitnation)\b/.test(s)) return 'contact';
  return 'general';
}

/**
 * Stage 3: Classify each cleaned block into a canonical semantic/structural class,
 * compute a quality score (0..1), extract entities & keywords, and drop boilerplate.
 */
export function classifyBlock(block: CleanedBlock): ClassificationResult {
  const text = block.text;
  const heading = block.heading ?? '';
  const combined = `${heading} ${text}`;
  const entities = extractEntities(combined, block.meta?.entityHint);
  const keywords = extractKeywords(text, heading);
  const topic = inferTopic(heading, text);

  // Explicit boilerplate check
  if (
    BOILERPLATE_RE.test(text) ||
    (block.wordCount <= 6 && !/\?/.test(text) && !block.meta?.categoryHint && !block.meta?.jsonLdFaq)
  ) {
    return {
      recordClass: 'boilerplate_drop',
      topic: 'boilerplate',
      qualityScore: 0.1,
      entities,
      keywords,
      dropped: true,
      dropReason: 'boilerplate_or_too_short'
    };
  }

  let recordClass: RecordClass = 'bio_or_fact';
  const hint = block.meta?.categoryHint as RecordClass | undefined;
  if (hint) {
    recordClass = hint;
  } else if (block.meta?.jsonLdFaq || /^q:\s+/i.test(text) || /\?\s*$/.test(heading)) {
    recordClass = 'faq_qa';
  } else if (/risk|must|should|never|constraint|requirement|limit|policy|privacy|security|quota/i.test(combined)) {
    recordClass = 'policy';
  } else if (/step|pipeline|1\.\s|2\.\s|install|run|milestone|workflow|how to|collect|serialize/i.test(combined)) {
    recordClass = 'procedure';
  } else if (/\|/.test(text) || /\b\d+\s*[–-]\s*\d+\s*MB\b|\bMB\b.*\bms\b|\bchoice\s+why\b|\boption\s+size\b/i.test(combined)) {
    recordClass = 'spec_table';
  } else if (/contact|linkedin|reach out|connect with|email/i.test(combined)) {
    recordClass = 'contact';
  } else if (/defined as|key insight|means|is a\s+[a-z]+\s+that|architecture|layer/i.test(combined)) {
    recordClass = 'definition';
  } else {
    recordClass = 'bio_or_fact';
  }

  // Quality score heuristic: rewards informative length, entity density, punctuation, headings
  let q = 0.55;
  if (block.wordCount >= 12 && block.wordCount <= 160) q += 0.2;
  else if (block.wordCount > 160) q += 0.1;
  if (entities.length >= 2) q += 0.12;
  if (heading.length >= 5 && heading.length <= 90) q += 0.08;
  if (/[.!?]/.test(text)) q += 0.05;
  // Penalize overly noisy symbol ratios
  const alphaRatio = (text.match(/[A-Za-z0-9 ]/g) ?? []).length / Math.max(1, text.length);
  if (alphaRatio < 0.72) q -= 0.25;
  q = Math.max(0, Math.min(1, Math.round(q * 100) / 100));

  if (q < 0.35) {
    return {
      recordClass: 'boilerplate_drop',
      topic,
      qualityScore: q,
      entities,
      keywords,
      dropped: true,
      dropReason: 'low_quality_score'
    };
  }

  return {
    recordClass,
    topic,
    qualityScore: q,
    entities,
    keywords,
    dropped: false
  };
}
