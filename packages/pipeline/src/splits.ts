import type { ClassifiedRecord, EvalQuery, SplitReport } from '@webrag/core';

const DEFAULT_OOD_NEGATIVES = [
  'what is the weather in tokyo tomorrow?',
  'give me a vegan chocolate chip cookie recipe',
  'how do I reset my netflix password?',
  'who won the world cup in 2018?',
  'translate good morning to spanish',
  'what is the stock price of apple right now?'
];

/**
 * Generate a deterministic starter eval set when no human/agent-authored eval file
 * is supplied. Clearly marked `origin: "heuristic"` so buyers know to upgrade it!
 */
export function generateStarterEvalSet(records: ClassifiedRecord[]): EvalQuery[] {
  const active = records.filter((r) => !r.dropped);
  const queries: EvalQuery[] = [];
  let qIdx = 0;

  for (let i = 0; i < active.length; i++) {
    const r = active[i];
    // Use non-exact query phrasing where possible (entity keywords / paraphrased) to avoid trivial leakage
    const kwPhrase = r.entities.length >= 2 ? r.entities.slice(0, 3).join(' ') : r.keywords.slice(0, 4).join(' ');
    if (kwPhrase && kwPhrase.length >= 4) {
      qIdx++;
      queries.push({
        id: `auto-q-${qIdx}`,
        query: kwPhrase,
        expectedId: r.id,
        expectedClass: r.recordClass,
        split: i % 2 === 0 ? 'val' : 'test',
        difficulty: 'exact_entity',
        origin: 'heuristic'
      });
    }
  }

  DEFAULT_OOD_NEGATIVES.forEach((neg, idx) => {
    queries.push({
      id: `auto-ood-${idx + 1}`,
      query: neg,
      expectedId: null,
      split: idx % 2 === 0 ? 'val' : 'test',
      difficulty: 'ood_negative',
      origin: 'heuristic'
    });
  });

  return queries;
}

/**
 * Stage 5: Audit dataset splits and flag cross-split data leakage
 * (e.g., an eval query copied verbatim from an indexed question/paraphrase).
 */
export function auditSplits(records: ClassifiedRecord[], evalSet: EvalQuery[]): SplitReport {
  const active = records.filter((r) => !r.dropped);
  const val = evalSet.filter((q) => q.split === 'val');
  const test = evalSet.filter((q) => q.split === 'test');
  const leakageIssues: SplitReport['leakageIssues'] = [];

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
  const indexedTexts = new Map<string, string>();
  for (const r of active) {
    indexedTexts.set(norm(r.question), r.id);
    for (const p of r.paraphrases) indexedTexts.set(norm(p), r.id);
  }

  for (const q of evalSet) {
    if (q.expectedId === null) continue;
    const hitId = indexedTexts.get(norm(q.query));
    if (hitId) {
      leakageIssues.push({
        queryId: q.id,
        matchedRecordId: hitId,
        reason: 'Eval query matches indexed question/paraphrase verbatim (rephrase eval query for honest metrics).'
      });
    }
  }

  return {
    indexCount: active.length,
    valCount: val.length,
    testCount: test.length,
    oodValCount: val.filter((q) => q.expectedId === null).length,
    oodTestCount: test.filter((q) => q.expectedId === null).length,
    leakageIssues
  };
}
