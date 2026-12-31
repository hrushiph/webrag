import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { WebRagClient, cosine } from '@webrag/core';
import { runPipelineBuild } from '@webrag/pipeline';
import { StaticEmbeddingModel } from '@webrag/runtime-static';
import { readFile } from 'node:fs/promises';

interface BenchCase {
  label: string;
  model?: { id: 'potion-base-2M' | 'potion-base-8M'; quant: 'fp32' | 'fp16' | 'int8'; pruneVocab?: boolean; minVocabExtra?: number };
}

const CASES: BenchCase[] = [
  { label: 'BM25-only (zero model)' },
  { label: 'potion-2M fp32', model: { id: 'potion-base-2M', quant: 'fp32', pruneVocab: false } },
  { label: 'potion-2M int8', model: { id: 'potion-base-2M', quant: 'int8', pruneVocab: false } },
  { label: 'potion-2M int8+prune10k', model: { id: 'potion-base-2M', quant: 'int8', pruneVocab: true, minVocabExtra: 10000 } },
  { label: 'potion-8M int8', model: { id: 'potion-base-8M', quant: 'int8', pruneVocab: false } },
  { label: 'potion-8M int8+prune12k', model: { id: 'potion-base-8M', quant: 'int8', pruneVocab: true, minVocabExtra: 12000 } }
];

const DATASETS = [
  {
    name: 'portfolio',
    sources: [{ path: '/Users/hrushi/Documents/Projects/Portfolio/src/content.js', kind: 'js-module' as const, adapter: 'portfolio' as const }],
    evalSetPath: path.resolve('examples/portfolio-eval/eval-set.json')
  },
  {
    name: 'pdf-plan',
    sources: [{ path: '/Users/hrushi/Downloads/SLM_FAQ_Plugin_Implementation_Plan.pdf', kind: 'pdf' as const }],
    evalSetPath: path.resolve('examples/pdf-plan-eval/eval-set.json')
  }
];

function fmtMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

async function main() {
  for (const ds of DATASETS) {
    console.log(`\n==================== BENCHMARK: ${ds.name.toUpperCase()} ====================`);
    console.log(
      'Variant'.padEnd(25) +
      'Raw'.padStart(9) +
      'Gzip'.padStart(9) +
      'Brotli'.padStart(9) +
      '  Mode    R@1     R@3     MRR    Prec@T  Cov     OOD-FA  Lat(ms)  Gate'
    );
    console.log('-'.repeat(126));

    let fp32RefModel: StaticEmbeddingModel | null = null;
    for (const c of CASES) {
      const outDir = path.resolve(`bench/out/${ds.name}-${c.label.replace(/[^a-z0-9]+/gi, '-')}`);
      const res = await runPipelineBuild({
        name: `${ds.name}-${c.label}`,
        outDir,
        sources: ds.sources,
        model: c.model,
        evalSetPath: ds.evalSetPath,
        trainClassifier: true
      });

      const s = res.report.sizes;
      const m = res.report.eval.test.hybrid ?? res.report.eval.test.bm25!;

      // Measure warm average query latency over 50 iterations
      let embedder: StaticEmbeddingModel | undefined;
      let vectorBytes: Uint8Array | undefined;
      if (res.manifest.model) {
        const mb = new Uint8Array(await readFile(path.join(outDir, res.manifest.model.file)));
        embedder = StaticEmbeddingModel.unpack(mb);
        if (c.label === 'potion-2M fp32') fp32RefModel = embedder;
        if (c.label === 'potion-2M int8' && fp32RefModel) {
          const probe = 'how does webgpu local storage work for portfolio faq?';
          const sim = cosine(fp32RefModel.embed(probe), embedder.embed(probe));
          console.log(`  [parity check] potion-2M fp32 vs unpacked int8 cosine = ${sim.toFixed(6)}`);
        }
      }
      if (res.manifest.index.vectorsFile) {
        vectorBytes = new Uint8Array(await readFile(path.join(outDir, res.manifest.index.vectorsFile)));
      }
      const client = new WebRagClient({ manifest: res.manifest, embedder, vectorBytes });
      const sampleQs = ['what talks did hrushi give at github universe?', 'indexeddb storage budget 10 MB', 'angular signals patent'];
      const t0 = performance.now();
      for (let i = 0; i < 60; i++) client.query(sampleQs[i % sampleQs.length]);
      const avgMs = (performance.now() - t0) / 60;

      console.log(
        c.label.padEnd(25) +
        fmtMB(s.totalRawBytes).padStart(9) +
        fmtMB(s.totalGzipBytes).padStart(9) +
        fmtMB(s.totalBrotliBytes).padStart(9) +
        `  ${m.mode.padEnd(6)}` +
        pct(m.recallAt1).padStart(7) +
        pct(m.recallAt3).padStart(8) +
        m.mrr.toFixed(3).padStart(8) +
        pct(m.precisionAtThreshold).padStart(8) +
        pct(m.inDomainCoverage).padStart(8) +
        pct(m.oodFalseAcceptRate).padStart(8) +
        avgMs.toFixed(2).padStart(9) +
        `  ${res.report.gates.passed ? 'PASS' : 'FAIL'}`
      );
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
