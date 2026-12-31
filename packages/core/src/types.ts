export type DataOrigin = 'extracted' | 'heuristic' | 'synthetic_agent' | 'human_verified';

export type RecordClass =
  | 'faq_qa'
  | 'policy'
  | 'procedure'
  | 'definition'
  | 'spec_table'
  | 'bio_or_fact'
  | 'event_talk'
  | 'project'
  | 'contact'
  | 'boilerplate_drop';

export type SourceKind = 'pdf' | 'html' | 'js-module' | 'markdown' | 'json';

export interface SourceRef {
  sourcePath: string;
  kind: SourceKind;
  page?: number;
  section?: string;
  anchor?: string;
  url?: string;
  quote?: string;
}

export interface RawDocument {
  id: string;
  sourcePath: string;
  kind: SourceKind;
  title?: string;
  blocks: Array<{
    text: string;
    heading?: string;
    page?: number;
    anchor?: string;
    url?: string;
    isTable?: boolean;
    meta?: Record<string, string | number | boolean | string[]>;
  }>;
  warnings: string[];
}

export interface CleanedBlock {
  id: string;
  text: string;
  heading?: string;
  sourceRef: SourceRef;
  meta?: Record<string, string | number | boolean | string[]>;
  charCount: number;
  wordCount: number;
  languageHint: 'en' | 'non_en' | 'unknown';
  piiFlags: string[];
}

export interface ClassifiedRecord {
  id: string;
  recordClass: RecordClass;
  topic: string;
  title: string;
  question: string;
  answer: string;
  paraphrases: string[];
  entities: string[];
  keywords: string[];
  qualityScore: number; // 0..1
  origin: DataOrigin;
  sourceRef: SourceRef;
  links?: Array<{ label: string; url: string }>;
  dropped?: boolean;
  dropReason?: string;
}

export interface EvalQuery {
  id: string;
  query: string;
  expectedId: string | null; // null => out-of-domain negative (should abstain!)
  expectedClass?: RecordClass;
  split: 'val' | 'test';
  difficulty?: 'easy' | 'paraphrase' | 'typo' | 'exact_entity' | 'ood_negative' | 'ambiguous';
  origin: DataOrigin;
}

export interface SplitReport {
  indexCount: number;
  valCount: number;
  testCount: number;
  oodValCount: number;
  oodTestCount: number;
  leakageIssues: Array<{ queryId: string; matchedRecordId: string; reason: string }>;
}

export interface Bm25Index {
  avgDocLen: number;
  docCount: number;
  docLens: number[];
  recordIds: string[];
  idf: Record<string, number>;
  /** Inverted index: term -> flat [docIdx, tf, docIdx, tf, ...] */
  postings: Record<string, number[]>;
  /** Doc titles/keywords for fast char 3-gram typo fallback */
  fuzzyTerms: string[];
}

export interface ClassifierHead {
  classes: RecordClass[];
  dims: number;
  /** Row-major [classes.length * dims] */
  weights: number[];
  bias: number[];
  temperature: number;
  trainAccuracy: number;
  valAccuracy: number;
}

export type VectorQuant = 'fp32' | 'fp16' | 'int8';

export interface IndexEntryMeta {
  id: string;
  recordId: string;
  textKind: 'question' | 'paraphrase' | 'title_body';
}

export interface IndexManifestRecord {
  id: string;
  recordClass: RecordClass;
  topic: string;
  title: string;
  question: string;
  answer: string;
  entities: string[];
  links?: Array<{ label: string; url: string }>;
  sourceRef: SourceRef;
}

export interface WebRagCalibration {
  mode: 'bm25' | 'dense' | 'hybrid';
  denseWeight: number;
  bm25Weight: number;
  intentWeight: number;
  threshold: number;
  margin: number;
  minBm25ForFallback?: number;
}

export interface WebRagManifest {
  schemaVersion: 1;
  createdAt: string;
  name: string;
  model: {
    id: string;
    file: string;
    sha256: string;
    bytes: number;
    dims: number;
    vocabSize: number;
    quant: VectorQuant;
    pruned: boolean;
  } | null;
  index: {
    vectorsFile: string | null;
    vectorsSha256: string | null;
    vectorsBytes: number;
    dims: number;
    quant: VectorQuant;
    entryCount: number;
    recordCount: number;
    entries: IndexEntryMeta[];
  };
  bm25: Bm25Index;
  classifier: ClassifierHead | null;
  calibration: WebRagCalibration;
  records: IndexManifestRecord[];
  fallbackUrl?: string;
}

export interface QueryCandidate {
  record: IndexManifestRecord;
  score: number;
  denseScore: number;
  bm25Score: number;
  fuzzyScore: number;
  intentBoost: number;
  matchedKind: 'question' | 'paraphrase' | 'title_body' | 'bm25';
}

export type QueryDecision = 'answered' | 'ambiguous' | 'fallback';

export interface QueryResult {
  query: string;
  decision: QueryDecision;
  modeUsed: 'bm25' | 'hybrid' | 'dense';
  latencyMs: number;
  topScore: number;
  margin: number;
  predictedClass?: RecordClass;
  predictedClassProb?: number;
  answer: QueryCandidate | null;
  suggestions: QueryCandidate[];
  fallbackUrl?: string;
}

export interface RuntimeStats {
  semanticReady: boolean;
  loading: boolean;
  storageBackend: 'cache-api' | 'indexeddb' | 'memory' | 'none';
  cachedBytes: number;
  modelId: string | null;
  queriesServed: number;
  serverCalls: 0;
  lastLatencyMs: number;
}

export interface EmbeddingProvider {
  readonly modelId: string;
  readonly dims: number;
  embed(text: string): Float32Array;
}

export interface ModelSourceConfig {
  id: 'potion-base-2M' | 'potion-base-8M';
  quant: VectorQuant;
  pruneVocab?: boolean;
  minVocabExtra?: number;
}

export interface SourceConfig {
  path: string;
  kind?: SourceKind;
  /** Optional hint for js-module extraction (e.g. "portfolio") */
  adapter?: 'auto' | 'portfolio';
  /** Optional base URL prefix for extracted anchors/links */
  baseUrl?: string;
}

export interface QualityGates {
  maxTotalBytes: number;
  maxOodFalseAcceptRate: number;
  minRecallAt3: number;
  minPrecisionAtThreshold: number;
}

export interface WebRagConfig {
  name: string;
  outDir: string;
  sources: SourceConfig[];
  model?: ModelSourceConfig;
  evalSetPath?: string;
  overridesPath?: string;
  chunkMaxWords?: number;
  chunkOverlapWords?: number;
  trainClassifier?: boolean;
  fallbackUrl?: string;
  gates?: Partial<QualityGates>;
}

export interface EvalMetrics {
  mode: 'bm25' | 'dense' | 'hybrid';
  totalInDomain: number;
  totalOod: number;
  recallAt1: number;
  recallAt3: number;
  mrr: number;
  precisionAtThreshold: number;
  inDomainCoverage: number;
  oodFalseAcceptRate: number;
  ambiguousRate: number;
  ece: number;
  threshold: number;
  margin: number;
  failures: Array<{
    queryId: string;
    query: string;
    expectedId: string | null;
    gotId: string | null;
    decision: QueryDecision;
    topScore: number;
    margin: number;
    kind: 'wrong_match' | 'missed_abstain' | 'false_abstain';
  }>;
}

export interface ModelCardReport {
  schemaVersion: 1;
  name: string;
  generatedAt: string;
  sources: Array<{ path: string; kind: SourceKind; warnings: string[]; blockCount: number }>;
  cleaning: {
    rawBlocks: number;
    keptBlocks: number;
    droppedDuplicates: number;
    droppedEmpty: number;
    droppedNonEnglish: number;
    piiFlagCount: number;
    piiFlagsSample: Array<{ blockId: string; flags: string[] }>;
  };
  classification: {
    totalRecords: number;
    keptRecords: number;
    droppedBoilerplate: number;
    classCounts: Record<string, number>;
    avgQualityScore: number;
  };
  splits: SplitReport;
  sizes: {
    manifestRawBytes: number;
    manifestGzipBytes: number;
    modelRawBytes: number;
    modelGzipBytes: number;
    modelBrotliBytes: number;
    vectorsRawBytes: number;
    vectorsGzipBytes: number;
    totalRawBytes: number;
    totalGzipBytes: number;
    totalBrotliBytes: number;
    withinBudget10MB: boolean;
  };
  eval: {
    val: Record<'bm25' | 'dense' | 'hybrid', EvalMetrics | null>;
    test: Record<'bm25' | 'dense' | 'hybrid', EvalMetrics | null>;
  };
  classifier: {
    trained: boolean;
    classes: RecordClass[];
    trainAccuracy: number;
    valAccuracy: number;
  };
  gates: {
    passed: boolean;
    checks: Array<{ name: string; passed: boolean; actual: string; target: string }>;
  };
  limitations: string[];
  calibration: WebRagCalibration;
}
