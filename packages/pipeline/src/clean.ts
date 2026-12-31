import { fnv1a32, type CleanedBlock, type RawDocument } from '@webrag/core';

export interface CleanStats {
  rawBlocks: number;
  keptBlocks: number;
  droppedDuplicates: number;
  droppedEmpty: number;
  droppedNonEnglish: number;
  piiFlagCount: number;
  piiFlagsSample: Array<{ blockId: string; flags: string[] }>;
}

const PII_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: 'openai_or_api_key', regex: /\bsk-[A-Za-z0-9]{20,}\b/g },
  { name: 'github_token', regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { name: 'google_api_key', regex: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { name: 'aws_access_key', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'ssn_pattern', regex: /\b\d{3}-\d{2}-\d{4}\b/g },
  { name: 'email_address', regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { name: 'phone_number', regex: /\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g }
];

const EN_COMMON_WORDS = new Set([
  'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'is', 'it', 'for',
  'not', 'on', 'with', 'as', 'you', 'at', 'this', 'but', 'from', 'or', 'an',
  'by', 'are', 'will', 'can', 'all', 'use', 'your', 'when', 'more', 'build'
]);

/** De-hyphenate PDF line breaks ("embed-\nding" -> "embedding") and normalize Unicode/whitespace. */
export function normalizeText(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/\u00ad/g, '') // soft hyphen
    .replace(/([A-Za-z])-\s*\r?\n\s*([a-z])/g, '$1$2')
    .replace(/\r?\n/g, ' ')
    .replace(/[\t\u00a0]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function detectLanguageHint(text: string): 'en' | 'non_en' | 'unknown' {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const nonAsciiLetters = (text.match(/[^\x00-\x7F]/g) ?? []).length;
  if (words.length < 4 && nonAsciiLetters === 0) return 'unknown';
  if (nonAsciiLetters > Math.max(8, text.length * 0.25)) return 'non_en';
  let hits = 0;
  for (const w of words) if (EN_COMMON_WORDS.has(w)) hits++;
  if (words.length >= 12 && hits === 0) return 'non_en';
  return 'en';
}

function scanPii(text: string): string[] {
  const flags: string[] = [];
  for (const p of PII_PATTERNS) {
    p.regex.lastIndex = 0;
    if (p.regex.test(text)) flags.push(p.name);
  }
  return flags;
}

function shingleSet(text: string): Set<string> {
  const tokens = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const set = new Set<string>();
  if (tokens.length <= 3) {
    set.add(tokens.join(' '));
    return set;
  }
  for (let i = 0; i <= tokens.length - 3; i++) {
    set.add(`${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`);
  }
  return set;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/**
 * Stage 2: Clean & Deduplicate raw extracted blocks.
 * - NFKC normalization + PDF de-hyphenation + repeating line removal
 * - Exact hash dedup + near-duplicate Jaccard dedup (>= 0.88)
 * - English language check
 * - PII/secret exposure warning scan (emails/keys/SSNs/phones)
 */
export function cleanDocuments(docs: RawDocument[]): { blocks: CleanedBlock[]; stats: CleanStats } {
  const stats: CleanStats = {
    rawBlocks: 0,
    keptBlocks: 0,
    droppedDuplicates: 0,
    droppedEmpty: 0,
    droppedNonEnglish: 0,
    piiFlagCount: 0,
    piiFlagsSample: []
  };

  // Detect exact lines appearing across >= 3 blocks of the same PDF (running headers/footers)
  const repeatingLines = new Set<string>();
  for (const doc of docs) {
    if (doc.kind !== 'pdf') continue;
    const freq = new Map<string, number>();
    for (const b of doc.blocks) {
      const firstLine = b.text.split('\n')[0]?.trim();
      if (firstLine && firstLine.length < 110) freq.set(firstLine, (freq.get(firstLine) ?? 0) + 1);
    }
    for (const [line, count] of freq.entries()) {
      if (count >= 3) repeatingLines.add(line);
    }
  }

  const seenExact = new Set<string>();
  const seenShingles: Array<{ textLen: number; set: Set<string> }> = [];
  const blocks: CleanedBlock[] = [];

  for (const doc of docs) {
    let idx = 0;
    for (const raw of doc.blocks) {
      stats.rawBlocks++;
      idx++;
      const filteredRaw =
        doc.kind === 'pdf'
          ? raw.text
              .split('\n')
              .filter((line) => !repeatingLines.has(line.trim()))
              .join('\n')
          : raw.text;

      const text = normalizeText(filteredRaw);
      const words = text.split(/\s+/).filter(Boolean);
      if (text.length < 18 || words.length < 3) {
        stats.droppedEmpty++;
        continue;
      }

      const normKey = fnv1a32(text.toLowerCase());
      if (seenExact.has(normKey)) {
        stats.droppedDuplicates++;
        continue;
      }

      const sh = shingleSet(text);
      let isNearDup = false;
      for (const prev of seenShingles) {
        if (Math.abs(prev.textLen - text.length) / Math.max(prev.textLen, text.length) > 0.35) continue;
        if (jaccard(sh, prev.set) >= 0.88) {
          isNearDup = true;
          break;
        }
      }
      if (isNearDup) {
        stats.droppedDuplicates++;
        continue;
      }

      const lang = detectLanguageHint(text);
      if (lang === 'non_en') {
        stats.droppedNonEnglish++;
        continue;
      }

      seenExact.add(normKey);
      seenShingles.push({ textLen: text.length, set: sh });

      const piiFlags = scanPii(text);
      const id = `${doc.id}#b${String(idx).padStart(3, '0')}`;
      if (piiFlags.length > 0) {
        stats.piiFlagCount++;
        if (stats.piiFlagsSample.length < 10) stats.piiFlagsSample.push({ blockId: id, flags: piiFlags });
      }

      blocks.push({
        id,
        text,
        heading: raw.heading ? normalizeText(raw.heading) : undefined,
        sourceRef: {
          sourcePath: doc.sourcePath,
          kind: doc.kind,
          page: raw.page,
          section: raw.heading ? normalizeText(raw.heading) : undefined,
          anchor: raw.anchor,
          url: raw.url,
          quote: text.slice(0, 140)
        },
        meta: raw.meta,
        charCount: text.length,
        wordCount: words.length,
        languageHint: lang,
        piiFlags
      });
    }
  }

  stats.keptBlocks = blocks.length;
  return { blocks, stats };
}
