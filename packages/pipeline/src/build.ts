import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import {
  WebRagClient,
  buildBm25Index,
  packVectors,
  sha256Hex,
  trainClassifierHead,
  type ClassifiedRecord,
  type EvalQuery,
  type IndexEntryMeta,
  type IndexManifestRecord,
  type ModelCardReport,
  type QualityGates,
  type WebRagConfig,
  type WebRagManifest
} from '@webrag/core';
import { ingestSource } from './ingest/index.js';
import { cleanDocuments } from './clean.js';
import { exportSftJsonl, transformBlocks } from './transform.js';
import { auditSplits, generateStarterEvalSet } from './splits.js';
import { calibrateOnValidation, evaluateClient } from './eval.js';
import { downloadAndLoadModel } from './hub.js';
import { renderModelCardMarkdown } from './report.js';

const DEFAULT_GATES: QualityGates = {
  maxTotalBytes: 10 * 1024 * 1024, // 10 MB strict product cap
  maxOodFalseAcceptRate: 0.15,
  minRecallAt3: 0.75,
  minPrecisionAtThreshold: 0.75
};

export interface BuildResult {
  outDir: string;
  manifest: WebRagManifest;
  report: ModelCardReport;
  records: ClassifiedRecord[];
}

export async function runPipelineBuild(config: WebRagConfig): Promise<BuildResult> {
  const outDir = path.resolve(config.outDir);
  await mkdir(outDir, { recursive: true });

  // Stage 1: Ingestion
  const rawDocs = [];
  for (const src of config.sources) {
    rawDocs.push(await ingestSource(src));
  }

  // Stage 2: Cleaning, deduplication, language gate, PII scan
  const { blocks, stats: cleanStats } = cleanDocuments(rawDocs);

  // Optional curated overrides (from human or @webrag/agent-kit harness)
  let overrides: ClassifiedRecord[] | undefined;
  if (config.overridesPath && existsSync(config.overridesPath)) {
    overrides = JSON.parse(await readFile(config.overridesPath, 'utf8')) as ClassifiedRecord[];
  }

  // Stage 3 & 4: Classification + semantic chunking + transformation
  const allRecords = transformBlocks(blocks, {
    chunkMaxWords: config.chunkMaxWords,
    chunkOverlapWords: config.chunkOverlapWords,
    overrides
  });
  const activeRecords = allRecords.filter((r) => !r.dropped);
  const droppedCount = allRecords.length - activeRecords.length;

  const classCounts: Record<string, number> = {};
  let qualitySum = 0;
  for (const r of allRecords) {
    classCounts[r.recordClass] = (classCounts[r.recordClass] ?? 0) + 1;
    if (!r.dropped) qualitySum += r.qualityScore;
  }

  // Stage 5: Eval set & split hygiene audit
  let evalSet: EvalQuery[];
  let evalWasHeuristic = false;
  if (config.evalSetPath && existsSync(config.evalSetPath)) {
    evalSet = JSON.parse(await readFile(config.evalSetPath, 'utf8')) as EvalQuery[];
  } else {
    evalSet = generateStarterEvalSet(allRecords);
    evalWasHeuristic = true;
  }
  const splitReport = auditSplits(allRecords, evalSet);
  const valQueries = evalSet.filter((q) => q.split === 'val');
  const testQueries = evalSet.filter((q) => q.split === 'test');

  // Build BM25+ lexical index
  const bm25 = buildBm25Index(
    activeRecords.map((r) => ({
      id: r.id,
      text: `${r.answer} ${r.keywords.join(' ')}`,
      boostText: `${r.title} ${r.question} ${r.paraphrases.join(' ')} ${r.entities.join(' ')}`
    }))
  );

  // Stage 6 & 7: Static Embedding Model + optional pruning + int8 quantization + Tier 2a Classifier
  let modelMeta: WebRagManifest['model'] = null;
  let modelRawBytes: Buffer = Buffer.alloc(0);
  let vectorsRawBytes: Buffer = Buffer.alloc(0);
  let vectorsSha256: string | null = null;
  let vectorsFile: string | null = null;
  let entries: IndexEntryMeta[] = [];
  let dims = 0;
  let packedModelObj: Awaited<ReturnType<typeof downloadAndLoadModel>> | undefined;
  let classifierHead: WebRagManifest['classifier'] = null;
  const vectorQuant = config.model?.quant ?? 'int8';

  if (config.model) {
    const baseModel = await downloadAndLoadModel(config.model.id);
    const corpusTexts = activeRecords.flatMap((r) => [r.title, r.question, r.answer, ...r.paraphrases, ...r.entities]);
    const workingModel = config.model.pruneVocab
      ? baseModel.pruneVocab(corpusTexts, config.model.minVocabExtra ?? 12000)
      : baseModel;

    const packedModel = workingModel.pack(vectorQuant, Boolean(config.model.pruneVocab));
    modelRawBytes = Buffer.from(packedModel.bytes);
    const modelSha = await sha256Hex(packedModel.bytes);
    const modelFile = `model-${config.model.id}-${vectorQuant}${config.model.pruneVocab ? '-pruned' : ''}-${modelSha.slice(0, 8)}.wrm`;
    await writeFile(path.join(outDir, modelFile), modelRawBytes);

    // Unpack packed model right back so index embeddings match exact browser quantization!
    const { StaticEmbeddingModel } = await import('@webrag/runtime-static');
    packedModelObj = StaticEmbeddingModel.unpack(packedModel.bytes);
    dims = packedModelObj.dims;

    modelMeta = {
      id: config.model.id,
      file: modelFile,
      sha256: modelSha,
      bytes: modelRawBytes.byteLength,
      dims,
      vocabSize: packedModelObj.vocabSize,
      quant: vectorQuant,
      pruned: Boolean(config.model.pruneVocab)
    };

    // Embed canonical question + paraphrases + title/body for max-sim pooling
    const rows: Float32Array[] = [];
    entries = [];
    const classifierTrain: Array<{ embedding: Float32Array; label: ClassifiedRecord['recordClass'] }> = [];
    const classifierVal: Array<{ embedding: Float32Array; label: ClassifiedRecord['recordClass'] }> = [];

    for (const r of activeRecords) {
      const qVec = packedModelObj.embed(r.question);
      entries.push({ id: `${r.id}:q`, recordId: r.id, textKind: 'question' });
      rows.push(qVec);
      classifierTrain.push({ embedding: qVec, label: r.recordClass });

      const tbVec = packedModelObj.embed(`${r.title}. ${r.answer.slice(0, 320)}`);
      entries.push({ id: `${r.id}:tb`, recordId: r.id, textKind: 'title_body' });
      rows.push(tbVec);
      classifierTrain.push({ embedding: tbVec, label: r.recordClass });

      for (let pi = 0; pi < r.paraphrases.length; pi++) {
        const pVec = packedModelObj.embed(r.paraphrases[pi]);
        entries.push({ id: `${r.id}:p${pi}`, recordId: r.id, textKind: 'paraphrase' });
        rows.push(pVec);
        classifierTrain.push({ embedding: pVec, label: r.recordClass });
      }
    }

    for (const q of valQueries) {
      if (q.expectedClass) {
        classifierVal.push({ embedding: packedModelObj.embed(q.query), label: q.expectedClass });
      }
    }

    const packedVecs = packVectors(rows, vectorQuant);
    vectorsRawBytes = Buffer.from(packedVecs.bytes);
    vectorsSha256 = await sha256Hex(packedVecs.bytes);
    vectorsFile = `vectors-${vectorQuant}-${vectorsSha256.slice(0, 8)}.wri`;
    await writeFile(path.join(outDir, vectorsFile), vectorsRawBytes);

    // Tier 2a: In-Node supervised intent classifier head
    if (config.trainClassifier !== false) {
      classifierHead = trainClassifierHead(classifierTrain, classifierVal);
    }
  }

  const manifestRecords: IndexManifestRecord[] = activeRecords.map((r) => ({
    id: r.id,
    recordClass: r.recordClass,
    topic: r.topic,
    title: r.title,
    question: r.question,
    answer: r.answer,
    entities: r.entities,
    links: r.links,
    sourceRef: r.sourceRef
  }));

  const draftManifest: WebRagManifest = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    name: config.name,
    model: modelMeta,
    index: {
      vectorsFile,
      vectorsSha256,
      vectorsBytes: vectorsRawBytes.byteLength,
      dims,
      quant: vectorQuant,
      entryCount: entries.length,
      recordCount: manifestRecords.length,
      entries
    },
    bm25,
    classifier: classifierHead,
    calibration: {
      mode: packedModelObj ? 'hybrid' : 'bm25',
      denseWeight: packedModelObj ? 0.55 : 0,
      bm25Weight: packedModelObj ? 0.45 : 1,
      intentWeight: packedModelObj && classifierHead ? 0.05 : 0,
      threshold: 0.44,
      margin: 0.04
    },
    records: manifestRecords,
    fallbackUrl: config.fallbackUrl
  };

  // Stage 8: Calibration strictly on `val` split
  const calibration = calibrateOnValidation(
    draftManifest,
    vectorsRawBytes.byteLength ? new Uint8Array(vectorsRawBytes) : undefined,
    packedModelObj,
    valQueries,
    Boolean(classifierHead)
  );
  const manifest: WebRagManifest = { ...draftManifest, calibration };
  const manifestStr = JSON.stringify(manifest);
  const manifestBytes = Buffer.from(manifestStr, 'utf8');
  await writeFile(path.join(outDir, 'manifest.json'), manifestBytes);

  // Write inspectable IR + SFT JSONL export for agent harnesses / future Tier 2b/3 training
  await writeFile(path.join(outDir, 'records.json'), JSON.stringify(allRecords, null, 2), 'utf8');
  await writeFile(path.join(outDir, 'dataset.jsonl'), exportSftJsonl(allRecords), 'utf8');

  // Evaluate val + held-out test across all three retrieval modes
  const evalClient = new WebRagClient({
    manifest,
    vectorBytes: vectorsRawBytes.byteLength ? new Uint8Array(vectorsRawBytes) : undefined,
    embedder: packedModelObj
  });
  const evalVal = {
    bm25: evaluateClient(evalClient, valQueries, 'bm25'),
    dense: packedModelObj ? evaluateClient(evalClient, valQueries, 'dense') : null,
    hybrid: packedModelObj ? evaluateClient(evalClient, valQueries, 'hybrid') : null
  };
  const evalTest = {
    bm25: evaluateClient(evalClient, testQueries, 'bm25'),
    dense: packedModelObj ? evaluateClient(evalClient, testQueries, 'dense') : null,
    hybrid: packedModelObj ? evaluateClient(evalClient, testQueries, 'hybrid') : null
  };

  // Size breakdown (raw, gzip, brotli)
  const manifestGzip = gzipSync(manifestBytes).byteLength;
  const modelGzip = modelRawBytes.byteLength ? gzipSync(modelRawBytes).byteLength : 0;
  const modelBrotli = modelRawBytes.byteLength ? brotliCompressSync(modelRawBytes).byteLength : 0;
  const vectorsGzip = vectorsRawBytes.byteLength ? gzipSync(vectorsRawBytes).byteLength : 0;
  const totalRaw = manifestBytes.byteLength + modelRawBytes.byteLength + vectorsRawBytes.byteLength;
  const totalGzip = manifestGzip + modelGzip + vectorsGzip;
  const totalBrotli =
    brotliCompressSync(manifestBytes).byteLength +
    modelBrotli +
    (vectorsRawBytes.byteLength ? brotliCompressSync(vectorsRawBytes).byteLength : 0);

  // Quality gates
  const gatesCfg: QualityGates = { ...DEFAULT_GATES, ...(config.gates ?? {}) };
  const primaryTest = evalTest.hybrid ?? evalTest.bm25;
  const checks = [
    {
      name: 'Total raw size <= budget',
      passed: totalRaw <= gatesCfg.maxTotalBytes,
      actual: `${(totalRaw / (1024 * 1024)).toFixed(2)} MB`,
      target: `<= ${(gatesCfg.maxTotalBytes / (1024 * 1024)).toFixed(2)} MB`
    },
    {
      name: 'Recall@3 (held-out test)',
      passed: primaryTest.recallAt3 >= gatesCfg.minRecallAt3,
      actual: `${(primaryTest.recallAt3 * 100).toFixed(1)}%`,
      target: `>= ${(gatesCfg.minRecallAt3 * 100).toFixed(1)}%`
    },
    {
      name: 'Precision@threshold (held-out test)',
      passed: primaryTest.precisionAtThreshold >= gatesCfg.minPrecisionAtThreshold,
      actual: `${(primaryTest.precisionAtThreshold * 100).toFixed(1)}%`,
      target: `>= ${(gatesCfg.minPrecisionAtThreshold * 100).toFixed(1)}%`
    },
    {
      name: 'OOD False-Accept Rate (held-out test)',
      passed: primaryTest.oodFalseAcceptRate <= gatesCfg.maxOodFalseAcceptRate,
      actual: `${(primaryTest.oodFalseAcceptRate * 100).toFixed(1)}%`,
      target: `<= ${(gatesCfg.maxOodFalseAcceptRate * 100).toFixed(1)}%`
    }
  ];

  const limitations: string[] = [
    'Retrieval-only mode routes to grounded source chunks and never synthesizes free-form answers.',
    'Static embeddings (Model2Vec) excel at fast, compact topic matching but can miss complex negation or multi-hop synthesis.'
  ];
  if (evalWasHeuristic) {
    limitations.push('Eval set was auto-generated heuristically. Supply a human- or agent-curated held-out evalSetPath for production sign-off.');
  }
  if (splitReport.leakageIssues.length > 0) {
    limitations.push(`${splitReport.leakageIssues.length} eval queries overlap verbatim with indexed text — rephrase those queries to remove leakage.`);
  }
  if (cleanStats.piiFlagCount > 0) {
    limitations.push(`${cleanStats.piiFlagCount} block(s) triggered PII/secret scan flags — review before deploying publicly.`);
  }

  const report: ModelCardReport = {
    schemaVersion: 1,
    name: config.name,
    generatedAt: new Date().toISOString(),
    sources: rawDocs.map((d) => ({
      path: d.sourcePath,
      kind: d.kind,
      warnings: d.warnings,
      blockCount: d.blocks.length
    })),
    cleaning: cleanStats,
    classification: {
      totalRecords: allRecords.length,
      keptRecords: activeRecords.length,
      droppedBoilerplate: droppedCount,
      classCounts,
      avgQualityScore: activeRecords.length ? qualitySum / activeRecords.length : 0
    },
    splits: splitReport,
    sizes: {
      manifestRawBytes: manifestBytes.byteLength,
      manifestGzipBytes: manifestGzip,
      modelRawBytes: modelRawBytes.byteLength,
      modelGzipBytes: modelGzip,
      modelBrotliBytes: modelBrotli,
      vectorsRawBytes: vectorsRawBytes.byteLength,
      vectorsGzipBytes: vectorsGzip,
      totalRawBytes: totalRaw,
      totalGzipBytes: totalGzip,
      totalBrotliBytes: totalBrotli,
      withinBudget10MB: totalRaw <= 10 * 1024 * 1024
    },
    eval: { val: evalVal, test: evalTest },
    classifier: {
      trained: Boolean(classifierHead),
      classes: classifierHead?.classes ?? [],
      trainAccuracy: classifierHead?.trainAccuracy ?? 0,
      valAccuracy: classifierHead?.valAccuracy ?? 0
    },
    gates: {
      passed: checks.every((c) => c.passed),
      checks
    },
    limitations,
    calibration
  };

  await writeFile(path.join(outDir, 'webrag-report.json'), JSON.stringify(report, null, 2), 'utf8');
  await writeFile(path.join(outDir, 'webrag-report.md'), renderModelCardMarkdown(report), 'utf8');

  return { outDir, manifest, report, records: allRecords };
}
