import type { Bm25Index } from './types.js';

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'does', 'for',
  'from', 'has', 'have', 'he', 'her', 'here', 'his', 'how', 'i', 'if', 'in',
  'into', 'is', 'it', 'its', 'me', 'my', 'of', 'on', 'or', 'our', 's', 'she',
  'should', 'so', 'some', 'such', 'tell', 'than', 'that', 'the', 'their', 'them',
  'then', 'there', 'these', 'they', 'this', 'those', 'to', 'us', 'was', 'we',
  'were', 'what', 'when', 'where', 'which', 'who', 'why', 'will', 'with', 'would',
  'you', 'your', 'about', 'any', 'did', 'done', 'get', 'got', 'just', 'like',
  'more', 'most', 'very', 'please', 'give', 'know'
]);

/** Lightweight deterministic suffix stemmer (no heavy NLP dependency). */
function stemToken(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith('ies') && token.length > 4) return token.slice(0, -3) + 'y';
  if (token.endsWith('ing') && token.length > 5) return token.slice(0, -3);
  if (token.endsWith('ed') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('ers') && token.length > 5) return token.slice(0, -3);
  if (token.endsWith('er') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('es') && token.length > 4 && /(ch|sh|x|s|z)es$/.test(token)) {
    return token.slice(0, -2);
  }
  if (token.endsWith('s') && !token.endsWith('ss') && token.length > 3) return token.slice(0, -1);
  return token;
}

/** Tokenize text for BM25 keeping acronyms, hyphenated tech terms, and numbers. */
export function tokenizeLexical(text: string): string[] {
  const lower = text.toLowerCase();
  const raw = lower.match(/[a-z0-9][a-z0-9+#._-]*[a-z0-9]|[a-z0-9]+/g) ?? [];
  const out: string[] = [];
  for (const tok of raw) {
    // Also split hyphen/dot compounds so "ag-ui" matches both "ag-ui", "ag", and "ui"
    if (tok.includes('-') || tok.includes('/')) {
      if (!STOP_WORDS.has(tok)) out.push(stemToken(tok));
      for (const part of tok.split(/[-/]/)) {
        if (part.length >= 2 && !STOP_WORDS.has(part)) out.push(stemToken(part));
      }
    } else if (!STOP_WORDS.has(tok) && (tok.length >= 2 || /\d/.test(tok))) {
      out.push(stemToken(tok));
    }
  }
  return out;
}

/** Extract character 3-grams for typo tolerance. */
function charGrams(term: string): Set<string> {
  const padded = `^${term}$`;
  const grams = new Set<string>();
  for (let i = 0; i <= padded.length - 3; i++) {
    grams.add(padded.slice(i, i + 3));
  }
  return grams;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const g of a) if (b.has(g)) inter++;
  return inter / (a.size + b.size - inter);
}

export interface Bm25Document {
  id: string;
  text: string;
  /** Higher-weight fields (title, question, entities, paraphrases) */
  boostText?: string;
}

/** Build a compact inverted BM25+ index. */
export function buildBm25Index(docs: Bm25Document[]): Bm25Index {
  const docCount = docs.length;
  const docLens: number[] = new Array(docCount);
  const recordIds: string[] = new Array(docCount);
  const postings: Record<string, number[]> = {};
  const df = new Map<string, number>();
  const vocabSet = new Set<string>();
  let totalLen = 0;

  for (let i = 0; i < docCount; i++) {
    const doc = docs[i];
    recordIds[i] = doc.id;
    const baseTokens = tokenizeLexical(doc.text);
    const boostTokens = doc.boostText ? tokenizeLexical(doc.boostText) : [];
    const tf = new Map<string, number>();
    for (const t of baseTokens) {
      tf.set(t, (tf.get(t) ?? 0) + 1);
      if (t.length >= 4) vocabSet.add(t);
    }
    // Weight title/question/entity tokens 2x so exact matches pop cleanly
    for (const t of boostTokens) {
      tf.set(t, (tf.get(t) ?? 0) + 2);
      if (t.length >= 4) vocabSet.add(t);
    }
    let dlen = 0;
    for (const count of tf.values()) dlen += count;
    docLens[i] = dlen;
    totalLen += dlen;

    for (const [term, count] of tf.entries()) {
      df.set(term, (df.get(term) ?? 0) + 1);
      if (!postings[term]) postings[term] = [];
      postings[term].push(i, count);
    }
  }

  const idf: Record<string, number> = {};
  for (const [term, freq] of df.entries()) {
    idf[term] = Math.log(1 + (docCount - freq + 0.5) / (freq + 0.5));
  }

  return {
    avgDocLen: docCount > 0 ? totalLen / docCount : 1,
    docCount,
    docLens,
    recordIds,
    idf,
    postings,
    fuzzyTerms: Array.from(vocabSet).sort()
  };
}

export interface Bm25ScoreResult {
  bm25: Float32Array;
  fuzzy: Float32Array;
  normalized: Float32Array;
}

/**
 * Score a query against a Bm25Index using BM25+ with lightweight char-3-gram
 * typo recovery for out-of-vocabulary query tokens.
 */
export function scoreBm25(
  index: Bm25Index,
  query: string,
  k1 = 1.4,
  b = 0.65,
  delta = 0.5
): Bm25ScoreResult {
  const n = index.docCount;
  const bm25 = new Float32Array(n);
  const fuzzy = new Float32Array(n);
  const normalized = new Float32Array(n);
  if (n === 0) return { bm25, fuzzy, normalized };

  const tokens = Array.from(new Set(tokenizeLexical(query)));
  if (tokens.length === 0) return { bm25, fuzzy, normalized };

  let maxTheoreticalIdf = 0;
  const avgLen = index.avgDocLen || 1;
  const fallbackIdf = Math.log(1 + n / 2);

  for (const term of tokens) {
    const posting = index.postings[term];
    if (posting) {
      const termIdf = index.idf[term] ?? fallbackIdf;
      maxTheoreticalIdf += termIdf;
      for (let p = 0; p < posting.length; p += 2) {
        const docIdx = posting[p];
        const tf = posting[p + 1];
        const dlen = index.docLens[docIdx] || 1;
        const denom = tf + k1 * (1 - b + b * (dlen / avgLen));
        const score = termIdf * ((tf * (k1 + 1)) / denom + delta);
        bm25[docIdx] += score;
      }
    } else if (term.length >= 4 && index.fuzzyTerms.length > 0) {
      // Typo recovery: find closest known term(s) via char 3-gram Jaccard
      const qg = charGrams(term);
      let bestTerm = '';
      let bestSim = 0;
      for (const cand of index.fuzzyTerms) {
        if (Math.abs(cand.length - term.length) > 3) continue;
        const sim = jaccard(qg, charGrams(cand));
        if (sim > bestSim) {
          bestSim = sim;
          bestTerm = cand;
        }
      }
      if (bestSim >= 0.45 && bestTerm) {
        const fPosting = index.postings[bestTerm];
        const fIdf = index.idf[bestTerm] ?? fallbackIdf;
        maxTheoreticalIdf += fIdf;
        if (fPosting) {
          for (let p = 0; p < fPosting.length; p += 2) {
            const docIdx = fPosting[p];
            fuzzy[docIdx] += fIdf * bestSim * 0.75;
          }
        }
      } else {
        maxTheoreticalIdf += fallbackIdf;
      }
    } else {
      maxTheoreticalIdf += fallbackIdf;
    }
  }

  // Normalize onto ~[0, 1] using theoretical query ceiling so scores stay comparable across queries
  const scale = maxTheoreticalIdf > 0 ? maxTheoreticalIdf * (k1 + 1 + delta * 0.4) * 0.65 : 1;
  for (let i = 0; i < n; i++) {
    const raw = bm25[i] + fuzzy[i];
    normalized[i] = Math.min(1, raw / scale);
  }
  return { bm25, fuzzy, normalized };
}
