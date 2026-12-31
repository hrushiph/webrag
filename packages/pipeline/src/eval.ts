import {
  WebRagClient,
  type EmbeddingProvider,
  type EvalMetrics,
  type EvalQuery,
  type WebRagCalibration,
  type WebRagManifest
} from '@webrag/core';

/** Expected Calibration Error (ECE) over 10 equal-width bins. */
function computeEce(pairs: Array<{ prob: number; correct: number }>): number {
  if (pairs.length === 0) return 0;
  const bins = Array.from({ length: 10 }, () => ({ sumProb: 0, sumCorr: 0, count: 0 }));
  for (const p of pairs) {
    const b = Math.min(9, Math.max(0, Math.floor(p.prob * 10)));
    bins[b].sumProb += p.prob;
    bins[b].sumCorr += p.correct;
    bins[b].count++;
  }
  let ece = 0;
  for (const bin of bins) {
    if (bin.count === 0) continue;
    ece += (bin.count / pairs.length) * Math.abs(bin.sumCorr / bin.count - bin.sumProb / bin.count);
  }
  return Math.round(ece * 1000) / 1000;
}

export function evaluateClient(
  client: WebRagClient,
  evalQueries: EvalQuery[],
  mode: 'bm25' | 'dense' | 'hybrid'
): EvalMetrics {
  const inDomain = evalQueries.filter((q) => q.expectedId !== null);
  const ood = evalQueries.filter((q) => q.expectedId === null);

  let r1 = 0;
  let r3 = 0;
  let rrSum = 0;
  let answeredTotal = 0;
  let answeredCorrect = 0;
  let oodAccepted = 0;
  let ambiguousCount = 0;
  const ecePairs: Array<{ prob: number; correct: number }> = [];
  const failures: EvalMetrics['failures'] = [];

  for (const q of evalQueries) {
    const res = client.query(q.query, { mode, topK: 5 });
    const rankedIds = [
      ...(res.answer ? [res.answer.record.id] : []),
      ...res.suggestions.map((s) => s.record.id)
    ];
    // Deduplicate while keeping order
    const uniqRanked = Array.from(new Set(rankedIds));
    const topGotId = res.answer?.record.id ?? uniqRanked[0] ?? null;

    if (res.decision === 'ambiguous') ambiguousCount++;

    if (q.expectedId === null) {
      ecePairs.push({ prob: res.topScore, correct: 0 });
      if (res.decision === 'answered') {
        oodAccepted++;
        answeredTotal++;
        failures.push({
          queryId: q.id,
          query: q.query,
          expectedId: null,
          gotId: res.answer?.record.id ?? null,
          decision: res.decision,
          topScore: Math.round(res.topScore * 1000) / 1000,
          margin: Math.round(res.margin * 1000) / 1000,
          kind: 'missed_abstain'
        });
      }
    } else {
      const rankIdx = uniqRanked.indexOf(q.expectedId);
      if (rankIdx === 0) r1++;
      if (rankIdx >= 0 && rankIdx < 3) r3++;
      if (rankIdx >= 0) rrSum += 1 / (rankIdx + 1);

      const isCorrect = res.decision === 'answered' && res.answer?.record.id === q.expectedId;
      ecePairs.push({ prob: res.topScore, correct: topGotId === q.expectedId ? 1 : 0 });

      if (res.decision === 'answered') {
        answeredTotal++;
        if (isCorrect) answeredCorrect++;
        else {
          failures.push({
            queryId: q.id,
            query: q.query,
            expectedId: q.expectedId,
            gotId: res.answer?.record.id ?? null,
            decision: res.decision,
            topScore: Math.round(res.topScore * 1000) / 1000,
            margin: Math.round(res.margin * 1000) / 1000,
            kind: 'wrong_match'
          });
        }
      } else {
        failures.push({
          queryId: q.id,
          query: q.query,
          expectedId: q.expectedId,
          gotId: topGotId,
          decision: res.decision,
          topScore: Math.round(res.topScore * 1000) / 1000,
          margin: Math.round(res.margin * 1000) / 1000,
          kind: 'false_abstain'
        });
      }
    }
  }

  const inN = inDomain.length || 1;
  const oodN = ood.length || 1;
  return {
    mode,
    totalInDomain: inDomain.length,
    totalOod: ood.length,
    recallAt1: Math.round((r1 / inN) * 1000) / 1000,
    recallAt3: Math.round((r3 / inN) * 1000) / 1000,
    mrr: Math.round((rrSum / inN) * 1000) / 1000,
    precisionAtThreshold: answeredTotal > 0 ? Math.round((answeredCorrect / answeredTotal) * 1000) / 1000 : 1,
    inDomainCoverage: Math.round((answeredCorrect / inN) * 1000) / 1000,
    oodFalseAcceptRate: ood.length > 0 ? Math.round((oodAccepted / oodN) * 1000) / 1000 : 0,
    ambiguousRate: evalQueries.length > 0 ? Math.round((ambiguousCount / evalQueries.length) * 1000) / 1000 : 0,
    ece: computeEce(ecePairs),
    threshold: 0,
    margin: 0,
    failures
  };
}

/**
 * Grid-search threshold, margin, and fusion weights strictly on the `val` split
 * (never peeking at `test`!) to maximize precision & coverage while capping OOD false accepts.
 */
export function calibrateOnValidation(
  manifest: WebRagManifest,
  vectorBytes: Uint8Array | undefined,
  embedder: EmbeddingProvider | undefined,
  valQueries: EvalQuery[],
  hasClassifier: boolean
): WebRagCalibration {
  const mode: WebRagCalibration['mode'] = embedder && vectorBytes ? 'hybrid' : 'bm25';
  const weightGrid =
    mode === 'bm25'
      ? [{ d: 0, b: 1, i: 0 }]
      : hasClassifier
        ? [
            { d: 0.5, b: 0.45, i: 0.05 },
            { d: 0.6, b: 0.35, i: 0.05 },
            { d: 0.4, b: 0.55, i: 0.05 },
            { d: 0.55, b: 0.45, i: 0 }
          ]
        : [
            { d: 0.45, b: 0.55, i: 0 },
            { d: 0.55, b: 0.45, i: 0 },
            { d: 0.65, b: 0.35, i: 0 }
          ];

  const thresholds = [0.28, 0.32, 0.36, 0.40, 0.44, 0.48, 0.52, 0.56, 0.60, 0.64, 0.68];
  const margins = [0.02, 0.04, 0.06];

  let bestScore = -Infinity;
  let bestCal: WebRagCalibration = {
    mode,
    denseWeight: weightGrid[0].d,
    bm25Weight: weightGrid[0].b,
    intentWeight: weightGrid[0].i,
    threshold: 0.44,
    margin: 0.04
  };

  for (const w of weightGrid) {
    for (const threshold of thresholds) {
      for (const margin of margins) {
        const candidateCal: WebRagCalibration = {
          mode,
          denseWeight: w.d,
          bm25Weight: w.b,
          intentWeight: w.i,
          threshold,
          margin
        };
        const tempManifest: WebRagManifest = { ...manifest, calibration: candidateCal };
        const client = new WebRagClient({ manifest: tempManifest, vectorBytes, embedder });
        const m = evaluateClient(client, valQueries, mode);
        // Strong penalty for accepting OOD negatives; reward precision + coverage + small margin safety
        const oodPenalty = m.oodFalseAcceptRate * 2.5;
        const score = m.precisionAtThreshold * 1.1 + m.inDomainCoverage * 0.9 - oodPenalty - m.ambiguousRate * 0.05;
        if (score > bestScore) {
          bestScore = score;
          bestCal = candidateCal;
        }
      }
    }
  }

  return bestCal;
}
