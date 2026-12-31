import type { EvalMetrics, ModelCardReport } from '@webrag/core';

function fmtBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

function evalRow(label: string, m: EvalMetrics | null): string {
  if (!m) return `| ${label} | — | — | — | — | — | — | — |`;
  return `| ${label} | ${pct(m.recallAt1)} | ${pct(m.recallAt3)} | ${m.mrr.toFixed(3)} | ${pct(m.precisionAtThreshold)} | ${pct(m.inDomainCoverage)} | ${pct(m.oodFalseAcceptRate)} | ${m.ece.toFixed(3)} |`;
}

/** Generate a readable Buyer Model Card (`webrag-report.md`). */
export function renderModelCardMarkdown(report: ModelCardReport): string {
  const gateRows = report.gates.checks
    .map((c) => `| ${c.passed ? 'PASS' : 'FAIL'} | ${c.name} | ${c.actual} | ${c.target} |`)
    .join('\n');

  const sourceRows = report.sources
    .map((s) => `| \`${s.path}\` | ${s.kind} | ${s.blockCount} | ${s.warnings.length ? s.warnings.join('; ') : 'None'} |`)
    .join('\n');

  const classRows = Object.entries(report.classification.classCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `| \`${k}\` | ${v} |`)
    .join('\n');

  return `# webrag Model Card — ${report.name}

> Generated: ${report.generatedAt} | Schema v${report.schemaVersion} | Quality Gates: **${report.gates.passed ? 'PASSED' : 'FAILED'}**

## 1. Bundle Footprint (Budget: ≤ 10 MB)

| Asset | Raw | Gzip | Brotli |
|---|---:|---:|---:|
| Manifest + BM25 + Classifier | ${fmtBytes(report.sizes.manifestRawBytes)} | ${fmtBytes(report.sizes.manifestGzipBytes)} | — |
| Static Embedding Model (\`.wrm\`) | ${fmtBytes(report.sizes.modelRawBytes)} | ${fmtBytes(report.sizes.modelGzipBytes)} | ${fmtBytes(report.sizes.modelBrotliBytes)} |
| Index Vectors (\`.wri\`) | ${fmtBytes(report.sizes.vectorsRawBytes)} | ${fmtBytes(report.sizes.vectorsGzipBytes)} | — |
| **Total** | **${fmtBytes(report.sizes.totalRawBytes)}** | **${fmtBytes(report.sizes.totalGzipBytes)}** | **${fmtBytes(report.sizes.totalBrotliBytes)}** |

Within 10 MB raw cap: **${report.sizes.withinBudget10MB ? 'YES' : 'NO'}**

## 2. Sources & Ingestion Warnings

| Source | Kind | Raw Blocks | Warnings |
|---|---|---:|---|
${sourceRows}

## 3. Data Cleaning & PII Safety Funnel

- Raw blocks extracted: **${report.cleaning.rawBlocks}**
- Kept after cleaning: **${report.cleaning.keptBlocks}**
- Dropped empty/short: **${report.cleaning.droppedEmpty}**
- Dropped exact/near duplicates: **${report.cleaning.droppedDuplicates}**
- Dropped non-English: **${report.cleaning.droppedNonEnglish}**
- PII / secret pattern flags: **${report.cleaning.piiFlagCount}**${
    report.cleaning.piiFlagsSample.length
      ? '\n  - Sample flagged blocks: ' + report.cleaning.piiFlagsSample.map((s) => `\`${s.blockId}\` (${s.flags.join(', ')})`).join(', ')
      : ''
  }

## 4. Data Classification Distribution

Average quality score: **${report.classification.avgQualityScore.toFixed(2)}** | Kept: **${report.classification.keptRecords}** / ${report.classification.totalRecords} (dropped boilerplate: **${report.classification.droppedBoilerplate}**)

| Class | Count |
|---|---:|
${classRows}

## 5. Split Hygiene & Calibration

- Indexed records: **${report.splits.indexCount}**
- Validation split: **${report.splits.valCount}** (${report.splits.oodValCount} OOD negatives)
- Test split (held-out): **${report.splits.testCount}** (${report.splits.oodTestCount} OOD negatives)
- Cross-split leakage flags: **${report.splits.leakageIssues.length}**
- Calibrated parameters (\`val\` split only): mode=\`${report.calibration.mode}\`, threshold=\`${report.calibration.threshold}\`, margin=\`${report.calibration.margin}\`, weights=(dense=${report.calibration.denseWeight}, bm25=${report.calibration.bm25Weight}, intent=${report.calibration.intentWeight})
- Tier 2a Intent Classifier Head: **${
    report.classifier.trained
      ? `trained (${report.classifier.classes.length} classes, train=${pct(report.classifier.trainAccuracy)}, val=${pct(report.classifier.valAccuracy)})`
      : 'skipped (insufficient labeled classes)'
  }**

## 6. Evaluation Results (Held-Out \`test\` Split)

| Mode | Recall@1 | Recall@3 | MRR | Precision@Thr | Coverage | OOD False-Accept | ECE |
|---|---:|---:|---:|---:|---:|---:|---:|
${evalRow('BM25 (lexical + fuzzy)', report.eval.test.bm25)}
${evalRow('Dense (static embeddings)', report.eval.test.dense)}
${evalRow('Hybrid (calibrated)', report.eval.test.hybrid)}

## 7. Automated Quality Gates

| Status | Gate | Actual | Target |
|---|---|---|---|
${gateRows}

## 8. Limitations & Buyer Guidance

${report.limitations.map((l) => `- ${l}`).join('\n')}
`;
}
