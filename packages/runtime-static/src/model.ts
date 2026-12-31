import {
  float16BitsToFloat32,
  float32ToFloat16Bits,
  l2NormalizeInPlace,
  quantizeInt8Row,
  type EmbeddingProvider,
  type VectorQuant
} from '@webrag/core';
import { parseSafetensors } from './safetensors.js';
import { WordPieceTokenizer, type CompactVocab } from './tokenizer.js';

const MODEL_MAGIC = 0x4d475257; // 'WRGM' little-endian
const MODEL_VERSION = 1;

export interface PackedModelMeta {
  modelId: string;
  quant: VectorQuant;
  vocabSize: number;
  dims: number;
  pruned: boolean;
  bytes: Uint8Array;
}

/**
 * Pure TypeScript static embedding model (Model2Vec compatible).
 * Zero WASM, zero WebGPU shader compile overhead, works identically in Node & Browser.
 */
export class StaticEmbeddingModel implements EmbeddingProvider {
  public readonly modelId: string;
  public readonly dims: number;
  public readonly vocabSize: number;
  public readonly quant: VectorQuant;
  public readonly tokenizer: WordPieceTokenizer;
  private readonly fp32?: Float32Array;
  private readonly int8?: Int8Array;
  private readonly scales?: Float32Array;

  constructor(params: {
    modelId: string;
    tokenizer: WordPieceTokenizer;
    dims: number;
    vocabSize: number;
    quant: VectorQuant;
    fp32?: Float32Array;
    int8?: Int8Array;
    scales?: Float32Array;
  }) {
    this.modelId = params.modelId;
    this.tokenizer = params.tokenizer;
    this.dims = params.dims;
    this.vocabSize = params.vocabSize;
    this.quant = params.quant;
    this.fp32 = params.fp32;
    this.int8 = params.int8;
    this.scales = params.scales;
  }

  /** Construct directly from Hugging Face Model2Vec files (`model.safetensors` + `tokenizer.json`). */
  static fromHuggingFace(
    modelId: string,
    safetensorsBytes: Uint8Array,
    tokenizerJson: Record<string, unknown>
  ): StaticEmbeddingModel {
    const parsed = parseSafetensors(safetensorsBytes);
    const { shape, data } = parsed.getFloat32Tensor('embeddings');
    const [vocabSize, dims] = shape;
    const tokenizer = WordPieceTokenizer.fromHuggingFaceJson(tokenizerJson);
    return new StaticEmbeddingModel({
      modelId,
      tokenizer,
      dims,
      vocabSize,
      quant: 'fp32',
      fp32: data
    });
  }

  /** Get full Float32 embedding table (dequantizing if needed). */
  toFloat32Rows(): Float32Array {
    if (this.fp32) return this.fp32;
    const out = new Float32Array(this.vocabSize * this.dims);
    if (this.int8 && this.scales) {
      for (let i = 0; i < this.vocabSize; i++) {
        const s = this.scales[i];
        const off = i * this.dims;
        for (let d = 0; d < this.dims; d++) out[off + d] = this.int8[off + d] * s;
      }
    }
    return out;
  }

  /** Mean-pool content token embeddings and L2-normalize (matching Model2Vec StaticModel). */
  embed(text: string): Float32Array {
    const ids = this.tokenizer.encodeIds(text, { skipUnknown: true });
    const out = new Float32Array(this.dims);
    if (ids.length === 0) return out;

    let count = 0;
    if (this.fp32) {
      const mat = this.fp32;
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        if (id >= this.vocabSize) continue;
        const off = id * this.dims;
        for (let d = 0; d < this.dims; d++) out[d] += mat[off + d];
        count++;
      }
    } else if (this.int8 && this.scales) {
      const mat = this.int8;
      const sc = this.scales;
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        if (id >= this.vocabSize) continue;
        const off = id * this.dims;
        const s = sc[id];
        for (let d = 0; d < this.dims; d++) out[d] += mat[off + d] * s;
        count++;
      }
    }

    if (count > 0) {
      const inv = 1 / count;
      for (let d = 0; d < this.dims; d++) out[d] *= inv;
      l2NormalizeInPlace(out);
    }
    return out;
  }

  /**
   * Prune vocab to domain corpus tokens + high-frequency base tokens + subword pieces
   * so OOV user queries still generalize while shrinking download size dramatically.
   */
  pruneVocab(corpusTexts: string[], maxBaseTokens = 10000): StaticEmbeddingModel {
    const keepIds = new Set<number>();
    // Always preserve special tokens
    for (let i = 0; i < 5 && i < this.vocabSize; i++) keepIds.add(i);

    // Keep all single-char & short punctuation/number tokens + all tokens appearing in corpus
    for (let i = 0; i < this.vocabSize; i++) {
      const tok = this.tokenizer.tokens[i];
      if (tok.length <= 2 || tok.startsWith('##')) {
        if (tok.length <= 2 || keepIds.size < maxBaseTokens) keepIds.add(i);
      }
    }
    // Keep top base tokens up to maxBaseTokens (BERT/BGE vocab has frequent words earlier)
    for (let i = 0; i < this.vocabSize && keepIds.size < maxBaseTokens; i++) {
      keepIds.add(i);
    }
    // Guarantee 100% coverage of every token appearing in the site/PDF corpus
    for (const text of corpusTexts) {
      for (const id of this.tokenizer.encodeIds(text, { skipUnknown: true })) {
        keepIds.add(id);
      }
    }

    const sortedIds = Array.from(keepIds).sort((a, b) => a - b);
    const src = this.toFloat32Rows();
    const newVocabSize = sortedIds.length;
    const newTokens: string[] = new Array(newVocabSize);
    const newMat = new Float32Array(newVocabSize * this.dims);
    let newUnkId = 0;

    for (let ni = 0; ni < newVocabSize; ni++) {
      const oldId = sortedIds[ni];
      newTokens[ni] = this.tokenizer.tokens[oldId];
      if (oldId === this.tokenizer.unkId) newUnkId = ni;
      newMat.set(src.subarray(oldId * this.dims, (oldId + 1) * this.dims), ni * this.dims);
    }

    const newTokenizer = new WordPieceTokenizer({
      tokens: newTokens,
      unkId: newUnkId,
      prefix: this.tokenizer.prefix,
      lowercase: this.tokenizer.lowercase,
      stripAccents: this.tokenizer.stripAccents
    });

    return new StaticEmbeddingModel({
      modelId: this.modelId,
      tokenizer: newTokenizer,
      dims: this.dims,
      vocabSize: newVocabSize,
      quant: 'fp32',
      fp32: newMat
    });
  }

  /**
   * Pack model into compact `.wrm` binary format:
   *   [0..4]   magic 'WRGM' (u32 LE)
   *   [4..6]   version=1 (u16 LE)
   *   [6..8]   quant (0=fp32, 1=fp16, 2=int8) (u16 LE)
   *   [8..12]  vocabSize (u32 LE)
   *   [12..16] dims (u32 LE)
   *   [16..20] vocabJsonLen (u32 LE)
   *   [20..]   UTF-8 JSON vocab header + 0..3 pad bytes to 4-byte align + quantized embeddings
   */
  pack(quant: VectorQuant = 'int8', pruned = false): PackedModelMeta {
    const src = this.toFloat32Rows();
    const headerPayload = JSON.stringify({
      modelId: this.modelId,
      ...this.tokenizer.toCompact()
    });
    const headerBytes = new TextEncoder().encode(headerPayload);
    const afterHeader = 20 + headerBytes.byteLength;
    const pad = (4 - (afterHeader % 4)) % 4;
    const dataStart = afterHeader + pad;

    const payloadBytes =
      quant === 'fp32'
        ? this.vocabSize * this.dims * 4
        : quant === 'fp16'
          ? this.vocabSize * this.dims * 2
          : this.vocabSize * 4 + this.vocabSize * this.dims;

    const buffer = new ArrayBuffer(dataStart + payloadBytes);
    const view = new DataView(buffer);
    view.setUint32(0, MODEL_MAGIC, true);
    view.setUint16(4, MODEL_VERSION, true);
    view.setUint16(6, quant === 'fp32' ? 0 : quant === 'fp16' ? 1 : 2, true);
    view.setUint32(8, this.vocabSize, true);
    view.setUint32(12, this.dims, true);
    view.setUint32(16, headerBytes.byteLength, true);
    new Uint8Array(buffer, 20, headerBytes.byteLength).set(headerBytes);

    if (quant === 'fp32') {
      new Float32Array(buffer, dataStart, this.vocabSize * this.dims).set(src);
    } else if (quant === 'fp16') {
      const out = new Uint16Array(buffer, dataStart, this.vocabSize * this.dims);
      for (let i = 0; i < src.length; i++) out[i] = float32ToFloat16Bits(src[i]);
    } else {
      const scales = new Float32Array(buffer, dataStart, this.vocabSize);
      const qOut = new Int8Array(buffer, dataStart + this.vocabSize * 4, this.vocabSize * this.dims);
      for (let i = 0; i < this.vocabSize; i++) {
        scales[i] = quantizeInt8Row(src.subarray(i * this.dims, (i + 1) * this.dims), qOut, i * this.dims);
      }
    }

    return {
      modelId: this.modelId,
      quant,
      vocabSize: this.vocabSize,
      dims: this.dims,
      pruned,
      bytes: new Uint8Array(buffer)
    };
  }

  /** Unpack a `.wrm` binary buffer in Node or browser (zero allocations on int8/fp32). */
  static unpack(bytes: Uint8Array): StaticEmbeddingModel {
    if (bytes.byteLength < 20) throw new Error('Invalid .wrm model file: too short');
    const aligned = bytes.byteOffset % 4 === 0 ? bytes : bytes.slice();
    const view = new DataView(aligned.buffer, aligned.byteOffset, aligned.byteLength);
    if (view.getUint32(0, true) !== MODEL_MAGIC) {
      throw new Error('Invalid .wrm model file: bad magic header');
    }
    const version = view.getUint16(4, true);
    if (version !== MODEL_VERSION) throw new Error(`Unsupported .wrm version: ${version}`);
    const qCode = view.getUint16(6, true);
    const quant: VectorQuant = qCode === 0 ? 'fp32' : qCode === 1 ? 'fp16' : 'int8';
    const vocabSize = view.getUint32(8, true);
    const dims = view.getUint32(12, true);
    const vocabJsonLen = view.getUint32(16, true);
    const afterHeader = 20 + vocabJsonLen;
    const pad = (4 - (afterHeader % 4)) % 4;
    const dataStart = afterHeader + pad;

    const headerStr = new TextDecoder().decode(aligned.subarray(20, afterHeader));
    const parsedHeader = JSON.parse(headerStr) as CompactVocab & { modelId: string };
    const tokenizer = new WordPieceTokenizer(parsedHeader);

    if (quant === 'fp32') {
      return new StaticEmbeddingModel({
        modelId: parsedHeader.modelId,
        tokenizer,
        dims,
        vocabSize,
        quant,
        fp32: new Float32Array(aligned.buffer, aligned.byteOffset + dataStart, vocabSize * dims)
      });
    }
    if (quant === 'fp16') {
      const u16 = new Uint16Array(aligned.buffer, aligned.byteOffset + dataStart, vocabSize * dims);
      const fp32 = new Float32Array(vocabSize * dims);
      for (let i = 0; i < u16.length; i++) fp32[i] = float16BitsToFloat32(u16[i]);
      return new StaticEmbeddingModel({
        modelId: parsedHeader.modelId,
        tokenizer,
        dims,
        vocabSize,
        quant,
        fp32
      });
    }
    const scales = new Float32Array(aligned.buffer, aligned.byteOffset + dataStart, vocabSize);
    const int8 = new Int8Array(aligned.buffer, aligned.byteOffset + dataStart + vocabSize * 4, vocabSize * dims);
    return new StaticEmbeddingModel({
      modelId: parsedHeader.modelId,
      tokenizer,
      dims,
      vocabSize,
      quant,
      scales,
      int8
    });
  }
}
