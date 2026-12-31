import {
  float16BitsToFloat32,
  float32ToFloat16Bits,
  quantizeInt8Row
} from './math.js';
import type { VectorQuant } from './types.js';

const VEC_MAGIC = 0x49475257; // 'WRGI' little-endian
const VEC_VERSION = 1;

export interface PackedVectors {
  quant: VectorQuant;
  count: number;
  dims: number;
  bytes: Uint8Array;
}

export interface UnpackedVectors {
  quant: VectorQuant;
  count: number;
  dims: number;
  fp32?: Float32Array;
  int8?: Int8Array;
  scales?: Float32Array;
}

/**
 * Pack L2-normalized row vectors into compact binary `.wri` format:
 *   [0..4]  magic 'WRGI' (u32 LE)
 *   [4..6]  version (u16 LE)
 *   [6..8]  quant code: 0=fp32, 1=fp16, 2=int8 (u16 LE)
 *   [8..12] count (u32 LE)
 *   [12..16] dims (u32 LE)
 *   [16..]  payload:
 *             fp32 -> count * dims * float32
 *             fp16 -> count * dims * uint16
 *             int8 -> count * float32 scales + count * dims * int8
 */
export function packVectors(rows: Float32Array[], quant: VectorQuant): PackedVectors {
  const count = rows.length;
  const dims = count > 0 ? rows[0].length : 0;
  const qCode = quant === 'fp32' ? 0 : quant === 'fp16' ? 1 : 2;
  const payloadBytes =
    quant === 'fp32'
      ? count * dims * 4
      : quant === 'fp16'
        ? count * dims * 2
        : count * 4 + count * dims;

  const buffer = new ArrayBuffer(16 + payloadBytes);
  const view = new DataView(buffer);
  view.setUint32(0, VEC_MAGIC, true);
  view.setUint16(4, VEC_VERSION, true);
  view.setUint16(6, qCode, true);
  view.setUint32(8, count, true);
  view.setUint32(12, dims, true);

  if (quant === 'fp32') {
    const out = new Float32Array(buffer, 16, count * dims);
    for (let i = 0; i < count; i++) out.set(rows[i], i * dims);
  } else if (quant === 'fp16') {
    const out = new Uint16Array(buffer, 16, count * dims);
    for (let i = 0; i < count; i++) {
      const r = rows[i];
      const off = i * dims;
      for (let d = 0; d < dims; d++) out[off + d] = float32ToFloat16Bits(r[d]);
    }
  } else {
    const scales = new Float32Array(buffer, 16, count);
    const qOut = new Int8Array(buffer, 16 + count * 4, count * dims);
    for (let i = 0; i < count; i++) {
      scales[i] = quantizeInt8Row(rows[i], qOut, i * dims);
    }
  }

  return { quant, count, dims, bytes: new Uint8Array(buffer) };
}

/** Unpack a `.wri` binary buffer without allocating unnecessary copies. */
export function unpackVectors(bytes: Uint8Array): UnpackedVectors {
  if (bytes.byteLength < 16) throw new Error('Invalid .wri vector file: too short');
  const copy = bytes.byteOffset % 4 === 0 ? bytes : bytes.slice();
  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== VEC_MAGIC) throw new Error('Invalid .wri vector file: bad magic header');
  const version = view.getUint16(4, true);
  if (version !== VEC_VERSION) throw new Error(`Unsupported .wri version: ${version}`);
  const qCode = view.getUint16(6, true);
  const quant: VectorQuant = qCode === 0 ? 'fp32' : qCode === 1 ? 'fp16' : 'int8';
  const count = view.getUint32(8, true);
  const dims = view.getUint32(12, true);

  if (quant === 'fp32') {
    return {
      quant,
      count,
      dims,
      fp32: new Float32Array(copy.buffer, copy.byteOffset + 16, count * dims)
    };
  }
  if (quant === 'fp16') {
    const u16 = new Uint16Array(copy.buffer, copy.byteOffset + 16, count * dims);
    const fp32 = new Float32Array(count * dims);
    for (let i = 0; i < u16.length; i++) fp32[i] = float16BitsToFloat32(u16[i]);
    return { quant, count, dims, fp32 };
  }
  const scales = new Float32Array(copy.buffer, copy.byteOffset + 16, count);
  const int8 = new Int8Array(copy.buffer, copy.byteOffset + 16 + count * 4, count * dims);
  return { quant, count, dims, scales, int8 };
}

/** Score a normalized query vector against all rows in an UnpackedVectors buffer. */
export function dotAll(query: Float32Array, vectors: UnpackedVectors): Float32Array {
  const { count, dims, fp32, int8, scales } = vectors;
  const out = new Float32Array(count);
  if (fp32) {
    for (let i = 0; i < count; i++) {
      const off = i * dims;
      let sum = 0;
      for (let d = 0; d < dims; d++) sum += query[d] * fp32[off + d];
      out[i] = sum;
    }
  } else if (int8 && scales) {
    for (let i = 0; i < count; i++) {
      const off = i * dims;
      let sum = 0;
      for (let d = 0; d < dims; d++) sum += query[d] * int8[off + d];
      out[i] = sum * scales[i];
    }
  }
  return out;
}
