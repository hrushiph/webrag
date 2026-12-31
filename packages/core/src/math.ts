/** Compute L2 norm of a vector. */
export function l2Norm(v: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < v.length; i++) {
    const x = v[i];
    sum += x * x;
  }
  return Math.sqrt(sum);
}

/** Return a new L2-normalized Float32Array (zero vector stays zero). */
export function l2Normalize(v: ArrayLike<number>): Float32Array {
  const out = new Float32Array(v.length);
  const n = l2Norm(v);
  if (n === 0 || !Number.isFinite(n)) return out;
  const inv = 1 / n;
  for (let i = 0; i < v.length; i++) out[i] = v[i] * inv;
  return out;
}

/** Normalize in-place for zero-alloc hot loops. */
export function l2NormalizeInPlace(v: Float32Array): Float32Array {
  const n = l2Norm(v);
  if (n === 0 || !Number.isFinite(n)) return v;
  const inv = 1 / n;
  for (let i = 0; i < v.length; i++) v[i] *= inv;
  return v;
}

/** Dot product between two equal-length vectors. */
export function dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let sum = 0;
  const len = a.length;
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

/** Cosine similarity (safe on unnormalized vectors too). */
export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    ab += x * y;
    aa += x * x;
    bb += y * y;
  }
  if (aa === 0 || bb === 0) return 0;
  return ab / Math.sqrt(aa * bb);
}

/** Symmetric per-row int8 quantization: value ≈ q[i] * scale. */
export function quantizeInt8Row(row: ArrayLike<number>, out?: Int8Array, outOffset = 0): number {
  let maxAbs = 0;
  for (let i = 0; i < row.length; i++) {
    const a = Math.abs(row[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const scale = maxAbs === 0 ? 1 : maxAbs / 127;
  const invScale = maxAbs === 0 ? 0 : 127 / maxAbs;
  if (out) {
    for (let i = 0; i < row.length; i++) {
      let q = Math.round(row[i] * invScale);
      if (q > 127) q = 127;
      else if (q < -127) q = -127;
      out[outOffset + i] = q;
    }
  }
  return scale;
}

/** Fast dot product of a normalized Float32 query against a quantized Int8 row. */
export function dotFloat32Int8(
  query: Float32Array,
  qData: Int8Array,
  qOffset: number,
  scale: number
): number {
  let sum = 0;
  const len = query.length;
  for (let i = 0; i < len; i++) {
    sum += query[i] * qData[qOffset + i];
  }
  return sum * scale;
}

/** IEEE 754 float32 -> float16 bits (uint16). */
export function float32ToFloat16Bits(val: number): number {
  const f32 = new Float32Array(1);
  const u32 = new Uint32Array(f32.buffer);
  f32[0] = val;
  const x = u32[0];
  const sign = (x >> 16) & 0x8000;
  let exp = ((x >> 23) & 0xff) - 127 + 15;
  let mant = x & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x800000) >> (1 - exp);
    return sign | ((mant + 0x1000) >> 13);
  }
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | ((mant + 0x1000) >> 13);
}

/** IEEE 754 float16 bits (uint16) -> JS number. */
export function float16BitsToFloat32(h: number): number {
  const s = (h & 0x8000) >> 15;
  const e = (h & 0x7c00) >> 10;
  const f = h & 0x03ff;
  if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  if (e === 31) return f ? NaN : (s ? -1 : 1) * Infinity;
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}

/** Cross-platform SHA-256 hex digest using Web Crypto (Node 20+ & Browsers). */
export async function sha256Hex(bytes: Uint8Array | ArrayBuffer): Promise<string> {
  const view = bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', view as ArrayBuffer);
  const arr = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < arr.length; i++) {
    hex += arr[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/** Stable non-cryptographic FNV-1a 32-bit hash for fast cache/dedup keys. */
export function fnv1a32(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
