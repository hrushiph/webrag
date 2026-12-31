import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { copyAgentKitTo } from '@webrag/agent-kit';
import { WebRagClient, type EvalQuery, type WebRagConfig, type WebRagManifest } from '@webrag/core';
import {
  auditSplits,
  cleanDocuments,
  evaluateClient,
  generateStarterEvalSet,
  ingestSource,
  runPipelineBuild,
  transformBlocks
} from '@webrag/pipeline';
import { StaticEmbeddingModel } from '@webrag/runtime-static';

function printUsage(): void {
  console.log(`webrag CLI — turn PDFs, HTML, Markdown, and app data into <= 10 MB browser-local RAG

Usage:
  webrag init [--out webrag.config.json]
  webrag inspect --config <webrag.config.json> [--json]
  webrag build --config <webrag.config.json> [--json] [--allow-fail]
  webrag eval --out <artifactDir> --eval <eval-set.json> [--mode hybrid|dense|bm25] [--json]
  webrag query --out <artifactDir> "<question>" [--mode auto|hybrid|dense|bm25] [--json]
  webrag agent-init [--dest .webrag-agent] [--json]
`);
}

async function loadManifestAndRuntime(outDir: string) {
  const absOut = path.resolve(outDir);
  const manifest = JSON.parse(await readFile(path.join(absOut, 'manifest.json'), 'utf8')) as WebRagManifest;
  let vectorBytes: Uint8Array | undefined;
  let embedder: StaticEmbeddingModel | undefined;
  if (manifest.index.vectorsFile) {
    vectorBytes = new Uint8Array(await readFile(path.join(absOut, manifest.index.vectorsFile)));
  }
  if (manifest.model) {
    const modelBytes = new Uint8Array(await readFile(path.join(absOut, manifest.model.file)));
    embedder = StaticEmbeddingModel.unpack(modelBytes);
  }
  return new WebRagClient({ manifest, vectorBytes, embedder });
}

async function loadConfig(configPath: string): Promise<WebRagConfig> {
  const abs = path.resolve(configPath);
  const cfg = JSON.parse(await readFile(abs, 'utf8')) as WebRagConfig;
  const base = path.dirname(abs);
  return {
    ...cfg,
    outDir: path.resolve(base, cfg.outDir),
    evalSetPath: cfg.evalSetPath ? path.resolve(base, cfg.evalSetPath) : undefined,
    overridesPath: cfg.overridesPath ? path.resolve(base, cfg.overridesPath) : undefined,
    sources: cfg.sources.map((s) => ({ ...s, path: path.resolve(base, s.path) }))
  };
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === '--help' || command === '-h') {
    printUsage();
    return;
  }

  const { values, positionals } = parseArgs({
    args: rest,
    options: {
      config: { type: 'string', short: 'c' },
      out: { type: 'string', short: 'o' },
      eval: { type: 'string', short: 'e' },
      mode: { type: 'string', short: 'm' },
      dest: { type: 'string', short: 'd' },
      json: { type: 'boolean', default: false },
      'allow-fail': { type: 'boolean', default: false }
    },
    allowPositionals: true
  });

  if (command === 'init') {
    const outPath = path.resolve(values.out ?? 'webrag.config.json');
    const starter: WebRagConfig = {
      name: 'my-webrag-assistant',
      outDir: './public/webrag',
      sources: [{ path: './docs/faq.pdf' }],
      model: { id: 'potion-base-2M', quant: 'int8', pruneVocab: false },
      trainClassifier: true,
      gates: {
        maxTotalBytes: 10 * 1024 * 1024,
        maxOodFalseAcceptRate: 0.15,
        minRecallAt3: 0.75,
        minPrecisionAtThreshold: 0.75
      }
    };
    await writeFile(outPath, JSON.stringify(starter, null, 2) + '\n', 'utf8');
    console.log(`Created starter config at ${outPath}`);
    return;
  }

  if (command === 'agent-init') {
    const dest = values.dest ?? '.webrag-agent';
    const copied = await copyAgentKitTo(dest);
    if (values.json) console.log(JSON.stringify({ dest: path.resolve(dest), copied }, null, 2));
    else console.log(`Scaffolded portable webrag agent-kit into ${path.resolve(dest)}:\n` + copied.map((c) => `  - ${c}`).join('\n'));
    return;
  }

  if (command === 'inspect') {
    if (!values.config) throw new Error('--config <path> is required');
    const cfg = await loadConfig(values.config);
    const docs = [];
    for (const s of cfg.sources) docs.push(await ingestSource(s));
    const { blocks, stats } = cleanDocuments(docs);
    const records = transformBlocks(blocks, {
      chunkMaxWords: cfg.chunkMaxWords,
      chunkOverlapWords: cfg.chunkOverlapWords
    });
    const evalSet =
      cfg.evalSetPath && existsSync(cfg.evalSetPath)
        ? (JSON.parse(await readFile(cfg.evalSetPath, 'utf8')) as EvalQuery[])
        : generateStarterEvalSet(records);
    const splits = auditSplits(records, evalSet);
    const summary = {
      sources: docs.map((d) => ({ path: d.sourcePath, kind: d.kind, blocks: d.blocks.length, warnings: d.warnings })),
      cleaning: stats,
      records: {
        total: records.length,
        kept: records.filter((r) => !r.dropped).length,
        dropped: records.filter((r) => r.dropped).length
      },
      splits
    };
    if (values.json) console.log(JSON.stringify(summary, null, 2));
    else {
      console.log(`Inspected ${docs.length} source(s) -> ${summary.records.kept} active records (${summary.records.dropped} dropped boilerplate)`);
      console.log(`Cleaning: raw=${stats.rawBlocks} kept=${stats.keptBlocks} dups=${stats.droppedDuplicates} empty=${stats.droppedEmpty} piiFlags=${stats.piiFlagCount}`);
      for (const s of summary.sources) {
        for (const w of s.warnings) console.warn(`  [WARN] ${s.path}: ${w}`);
      }
      if (splits.leakageIssues.length) {
        console.warn(`  [WARN] ${splits.leakageIssues.length} split leakage issue(s) found.`);
      }
    }
    return;
  }

  if (command === 'build') {
    if (!values.config) throw new Error('--config <path> is required');
    const cfg = await loadConfig(values.config);
    const result = await runPipelineBuild(cfg);
    if (values.json) {
      console.log(JSON.stringify(result.report, null, 2));
    } else {
      const s = result.report.sizes;
      const t = result.report.eval.test.hybrid ?? result.report.eval.test.bm25;
      console.log(`\nwebrag build complete -> ${result.outDir}`);
      console.log(`  Size: ${(s.totalRawBytes / (1024 * 1024)).toFixed(2)} MB raw | ${(s.totalGzipBytes / (1024 * 1024)).toFixed(2)} MB gzip | ${(s.totalBrotliBytes / (1024 * 1024)).toFixed(2)} MB brotli`);
      console.log(`  Records: ${result.report.classification.keptRecords} active (${result.report.classification.droppedBoilerplate} dropped)`);
      if (t) {
        console.log(`  Test (${t.mode}): R@1=${(t.recallAt1 * 100).toFixed(1)}% R@3=${(t.recallAt3 * 100).toFixed(1)}% MRR=${t.mrr.toFixed(3)} Prec@Thr=${(t.precisionAtThreshold * 100).toFixed(1)}% OOD-FA=${(t.oodFalseAcceptRate * 100).toFixed(1)}%`);
      }
      console.log(`  Gates: ${result.report.gates.passed ? 'PASSED' : 'FAILED'}`);
      console.log(`  Model Card: ${path.join(result.outDir, 'webrag-report.md')}`);
    }
    if (!result.report.gates.passed && !values['allow-fail']) {
      process.exitCode = 1;
    }
    return;
  }

  if (command === 'eval') {
    if (!values.out || !values.eval) throw new Error('--out and --eval are required');
    const client = await loadManifestAndRuntime(values.out);
    const evalSet = JSON.parse(await readFile(path.resolve(values.eval), 'utf8')) as EvalQuery[];
    const mode = (values.mode ?? 'hybrid') as 'bm25' | 'dense' | 'hybrid';
    const metrics = evaluateClient(client, evalSet, mode);
    console.log(JSON.stringify(metrics, null, 2));
    return;
  }

  if (command === 'query') {
    if (!values.out || positionals.length === 0) throw new Error('--out and "<question>" are required');
    const client = await loadManifestAndRuntime(values.out);
    const mode = (values.mode ?? 'auto') as 'auto' | 'bm25' | 'dense' | 'hybrid';
    const res = client.query(positionals.join(' '), { mode });
    if (values.json) console.log(JSON.stringify(res, null, 2));
    else {
      console.log(`[${res.decision} | ${res.modeUsed} | ${res.latencyMs} ms | score=${res.topScore.toFixed(3)} | margin=${res.margin.toFixed(3)}]`);
      if (res.answer) {
        console.log(`\n${res.answer.record.title}\n${res.answer.record.answer}`);
        if (res.answer.record.sourceRef.page) console.log(`(Source: page ${res.answer.record.sourceRef.page})`);
      } else {
        console.log('\nLow confidence — closest matches:');
        for (const s of res.suggestions) console.log(`  - ${s.record.title} (${s.score.toFixed(3)})`);
      }
    }
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
