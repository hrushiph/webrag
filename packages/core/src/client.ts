import { scoreBm25 } from './bm25.js';
import { predictIntent } from './classifier.js';
import { dotAll, unpackVectors, type UnpackedVectors } from './format.js';
import { rankAndGate } from './hybrid.js';
import { AssetStore } from './storage.js';
import type {
  EmbeddingProvider,
  QueryResult,
  RuntimeStats,
  WebRagManifest
} from './types.js';

export interface WebRagClientOptions {
  /** Base URL where manifest.json, .wri vectors, and .wrm model live (e.g. "/webrag") */
  baseUrl?: string;
  /** Pre-loaded manifest (e.g. in Node or SSR) */
  manifest?: WebRagManifest;
  /** Pre-loaded embedding provider (e.g. in Node tests or direct usage) */
  embedder?: EmbeddingProvider;
  /** Pre-loaded vectors bytes */
  vectorBytes?: Uint8Array;
  /** Factory that turns raw model bytes into an EmbeddingProvider */
  loadModel?: (bytes: Uint8Array, manifest: WebRagManifest) => EmbeddingProvider | Promise<EmbeddingProvider>;
  /** Lazy-load semantic model on first query (default: true when baseUrl provided) */
  lazyLoadSemantic?: boolean;
  onProgress?: (stage: 'manifest' | 'vectors' | 'model', loaded: number, total: number) => void;
  onStatusChange?: (stats: RuntimeStats) => void;
}

export class WebRagClient {
  private readonly store = new AssetStore();
  private readonly options: WebRagClientOptions;
  private manifest: WebRagManifest | null = null;
  private vectors: UnpackedVectors | null = null;
  private embedder: EmbeddingProvider | null = null;
  private semanticPromise: Promise<void> | null = null;
  private loading = false;
  private queriesServed = 0;
  private lastLatencyMs = 0;
  private destroyed = false;

  constructor(options: WebRagClientOptions) {
    this.options = options;
    if (options.manifest) this.manifest = options.manifest;
    if (options.embedder) this.embedder = options.embedder;
    if (options.vectorBytes) this.vectors = unpackVectors(options.vectorBytes);
  }

  /** Load manifest so instant BM25 queries work immediately (< 100 KB). */
  async init(): Promise<WebRagClient> {
    if (!this.manifest) {
      if (!this.options.baseUrl) {
        throw new Error('WebRagClient requires either `manifest` or `baseUrl`.');
      }
      const url = `${this.options.baseUrl.replace(/\/$/, '')}/manifest.json`;
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`Failed to fetch manifest at ${url}: HTTP ${resp.status}`);
      const contentType = resp.headers.get('content-type') ?? '';
      if (contentType.includes('text/html')) {
        throw new Error(`Expected JSON manifest at ${url}, but received text/html.`);
      }
      this.manifest = (await resp.json()) as WebRagManifest;
      if (this.manifest.schemaVersion !== 1) {
        throw new Error(`Unsupported webrag manifest schemaVersion: ${this.manifest.schemaVersion}`);
      }
    }
    this.emitStatus();
    if (this.options.lazyLoadSemantic === false) {
      await this.preloadSemantic();
    }
    return this;
  }

  /** Stream & cache semantic model + binary index vectors (strictly lazy / idempotent). */
  async preloadSemantic(signal?: AbortSignal): Promise<void> {
    if (this.destroyed || this.isSemanticReady()) return;
    if (this.semanticPromise) return this.semanticPromise;
    if (!this.manifest) await this.init();
    const manifest = this.manifest!;
    if (!manifest.model || !manifest.index.vectorsFile || !this.options.baseUrl || !this.options.loadModel) {
      return;
    }

    this.loading = true;
    this.emitStatus();

    const base = this.options.baseUrl.replace(/\/$/, '');
    this.semanticPromise = (async () => {
      try {
        const [vecAsset, modelAsset] = await Promise.all([
          this.vectors
            ? Promise.resolve(null)
            : this.store.fetchBinary(`${base}/${manifest.index.vectorsFile}`, {
                expectedSha256: manifest.index.vectorsSha256 ?? undefined,
                onProgress: (l, t) => this.options.onProgress?.('vectors', l, t),
                signal
              }),
          this.embedder
            ? Promise.resolve(null)
            : this.store.fetchBinary(`${base}/${manifest.model!.file}`, {
                expectedSha256: manifest.model!.sha256,
                onProgress: (l, t) => this.options.onProgress?.('model', l, t),
                signal
              })
        ]);
        if (vecAsset) this.vectors = unpackVectors(vecAsset.bytes);
        if (modelAsset) this.embedder = await this.options.loadModel!(modelAsset.bytes, manifest);
      } finally {
        this.loading = false;
        this.emitStatus();
      }
    })();

    try {
      await this.semanticPromise;
    } catch (err) {
      // Allow retry later while keeping BM25 working cleanly!
      this.semanticPromise = null;
      throw err;
    }
  }

  isSemanticReady(): boolean {
    return Boolean(this.embedder && this.vectors);
  }

  /** Run a local zero-server-call query (progressive: BM25 instantly, hybrid once semantic ready). */
  query(text: string, options: { topK?: number; mode?: 'auto' | 'bm25' | 'dense' | 'hybrid' } = {}): QueryResult {
    if (!this.manifest) throw new Error('WebRagClient not initialized. Call init() first.');
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const manifest = this.manifest;
    const trimmed = text.trim();

    const bm25Scores = scoreBm25(manifest.bm25, trimmed);
    const requestedMode = options.mode ?? 'auto';
    const useDense =
      requestedMode !== 'bm25' &&
      this.isSemanticReady() &&
      manifest.index.entryCount > 0 &&
      trimmed.length > 0;

    let densePerRecord: Float32Array | undefined;
    let matchedKind: Array<'question' | 'paraphrase' | 'title_body'> | undefined;
    let intentProbs: Record<string, number> | undefined;
    let predictedClass: QueryResult['predictedClass'];
    let predictedClassProb: number | undefined;

    if (useDense) {
      const qEmb = this.embedder!.embed(trimmed);
      const entryScores = dotAll(qEmb, this.vectors!);
      densePerRecord = new Float32Array(manifest.records.length);
      matchedKind = new Array(manifest.records.length).fill('question');
      const recIndex = new Map<string, number>();
      manifest.records.forEach((r, idx) => recIndex.set(r.id, idx));

      // Max-sim pooling per FAQ/record ID across canonical question + paraphrases + title/body
      for (let e = 0; e < manifest.index.entries.length; e++) {
        const entry = manifest.index.entries[e];
        const rIdx = recIndex.get(entry.recordId);
        if (rIdx === undefined) continue;
        if (entryScores[e] > densePerRecord[rIdx]) {
          densePerRecord[rIdx] = entryScores[e];
          matchedKind[rIdx] = entry.textKind;
        }
      }

      if (manifest.classifier) {
        const pred = predictIntent(manifest.classifier, qEmb);
        predictedClass = pred.label;
        predictedClassProb = pred.prob;
        intentProbs = pred.probs;
      }
    }

    const modeUsed: 'bm25' | 'hybrid' | 'dense' = !useDense
      ? 'bm25'
      : requestedMode === 'dense'
        ? 'dense'
        : 'hybrid';

    const cal =
      modeUsed === 'dense'
        ? { ...manifest.calibration, denseWeight: 1, bm25Weight: 0, intentWeight: 0 }
        : modeUsed === 'bm25'
          ? {
              ...manifest.calibration,
              denseWeight: 0,
              bm25Weight: 1,
              intentWeight: 0,
              threshold: Math.min(manifest.calibration.threshold, 0.42),
              margin: 0.04
            }
          : manifest.calibration;

    const ranked = rankAndGate({
      records: manifest.records,
      denseScores: densePerRecord,
      denseMatchedKind: matchedKind,
      bm25Normalized: bm25Scores.normalized,
      bm25Raw: bm25Scores.bm25,
      fuzzyRaw: bm25Scores.fuzzy,
      intentProbs,
      calibration: cal,
      topK: options.topK ?? 5
    });

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.queriesServed++;
    this.lastLatencyMs = Math.round((t1 - t0) * 100) / 100;
    this.emitStatus();

    return {
      query: trimmed,
      decision: ranked.decision,
      modeUsed,
      latencyMs: this.lastLatencyMs,
      topScore: ranked.topScore,
      margin: ranked.margin,
      predictedClass,
      predictedClassProb,
      answer: ranked.answer,
      suggestions: ranked.suggestions,
      fallbackUrl: manifest.fallbackUrl
    };
  }

  stats(): RuntimeStats {
    return {
      semanticReady: this.isSemanticReady(),
      loading: this.loading,
      storageBackend: this.store.backend,
      cachedBytes: this.store.cachedBytes,
      modelId: this.manifest?.model?.id ?? null,
      queriesServed: this.queriesServed,
      serverCalls: 0,
      lastLatencyMs: this.lastLatencyMs
    };
  }

  async clearCache(): Promise<void> {
    await this.store.clear();
    this.emitStatus();
  }

  destroy(): void {
    this.destroyed = true;
    this.embedder = null;
    this.vectors = null;
  }

  private emitStatus(): void {
    this.options.onStatusChange?.(this.stats());
  }
}

export async function createWebRagClient(options: WebRagClientOptions): Promise<WebRagClient> {
  const client = new WebRagClient(options);
  return client.init();
}
