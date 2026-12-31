import type {
  IndexManifestRecord,
  QueryCandidate,
  QueryDecision,
  RecordClass,
  WebRagCalibration
} from './types.js';

export interface ScoreFusionInput {
  records: IndexManifestRecord[];
  denseScores?: Float32Array;
  denseMatchedKind?: Array<'question' | 'paraphrase' | 'title_body'>;
  bm25Normalized?: Float32Array;
  bm25Raw?: Float32Array;
  fuzzyRaw?: Float32Array;
  intentProbs?: Record<string, number>;
  calibration: WebRagCalibration;
  topK?: number;
}

export interface RankedResult {
  decision: QueryDecision;
  topScore: number;
  margin: number;
  candidates: QueryCandidate[];
  answer: QueryCandidate | null;
  suggestions: QueryCandidate[];
}

/**
 * Fuse dense cosine similarity, normalized BM25+ score, and optional intent
 * classifier probability with calibrated threshold + margin abstention gating.
 */
export function rankAndGate(input: ScoreFusionInput): RankedResult {
  const {
    records,
    denseScores,
    denseMatchedKind,
    bm25Normalized,
    bm25Raw,
    fuzzyRaw,
    intentProbs,
    calibration,
    topK = 5
  } = input;

  const hasDense = Boolean(denseScores && denseScores.length === records.length);
  const wDense = hasDense ? calibration.denseWeight : 0;
  const wBm25 = hasDense ? calibration.bm25Weight : 1;
  const wIntent = hasDense && intentProbs ? calibration.intentWeight : 0;
  const wSum = wDense + wBm25 + wIntent || 1;

  const scored: QueryCandidate[] = new Array(records.length);
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const dScore = hasDense ? Math.max(0, denseScores![i]) : 0;
    const bScore = bm25Normalized ? bm25Normalized[i] : 0;
    const fRaw = fuzzyRaw ? fuzzyRaw[i] : 0;
    const bRaw = bm25Raw ? bm25Raw[i] : 0;
    const iBoost = intentProbs ? (intentProbs[rec.recordClass as RecordClass] ?? 0) : 0;

    // Slight synergy bonus when dense and lexical agree strongly
    const rawScore = (wDense * dScore + wBm25 * bScore + wIntent * iBoost) / wSum;
    const synergy = hasDense && dScore >= 0.45 && bScore >= 0.35 ? 0.04 * Math.min(dScore, bScore) : 0;
    const score = Math.min(1, rawScore + synergy);

    scored[i] = {
      record: rec,
      score,
      denseScore: dScore,
      bm25Score: bScore,
      fuzzyScore: bRaw > 0 ? 0 : fRaw,
      intentBoost: iBoost,
      matchedKind: hasDense && denseMatchedKind ? denseMatchedKind[i] : 'bm25'
    };
  }

  scored.sort((a, b) => b.score - a.score);
  const candidates = scored.slice(0, topK);
  const top = candidates[0];
  const second = candidates[1];

  const topScore = top ? top.score : 0;
  const margin = top && second ? top.score - second.score : topScore;

  let decision: QueryDecision = 'fallback';
  if (top && topScore >= calibration.threshold) {
    // Require separation only when second candidate is genuinely strong as well
    if (second && second.score >= calibration.threshold * 0.92 && margin < calibration.margin) {
      decision = 'ambiguous';
    } else {
      decision = 'answered';
    }
  } else if (top && topScore >= calibration.threshold * 0.78) {
    decision = 'ambiguous';
  }

  return {
    decision,
    topScore,
    margin,
    candidates,
    answer: decision === 'answered' ? top : null,
    suggestions: decision === 'answered' ? candidates.slice(1, 4).filter((c) => c.score >= calibration.threshold * 0.65) : candidates.slice(0, 3).filter((c) => c.score > 0.12)
  };
}
