export interface SafeTensorInfo {
  dtype: string;
  shape: number[];
  data_offsets: [number, number];
}

export interface ParsedSafeTensors {
  header: Record<string, SafeTensorInfo | Record<string, string>>;
  dataOffset: number;
  getFloat32Tensor(name: string): { shape: number[]; data: Float32Array };
}

/**
 * Pure JS/TS parser for Hugging Face `.safetensors` binary files.
 * Layout: [u64 LE headerLen][UTF-8 JSON header][contiguous raw tensor bytes].
 */
export function parseSafetensors(bytes: Uint8Array): ParsedSafeTensors {
  if (bytes.byteLength < 8) {
    throw new Error('Invalid safetensors file: shorter than 8-byte header length');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLenBig = view.getBigUint64(0, true);
  const headerLen = Number(headerLenBig);
  if (headerLen <= 0 || 8 + headerLen > bytes.byteLength) {
    throw new Error(`Invalid safetensors header length: ${headerLen}`);
  }
  const headerBytes = bytes.subarray(8, 8 + headerLen);
  const headerJson = new TextDecoder().decode(headerBytes);
  const header = JSON.parse(headerJson) as Record<string, SafeTensorInfo | Record<string, string>>;
  const dataOffset = 8 + headerLen;

  return {
    header,
    dataOffset,
    getFloat32Tensor(name: string) {
      const info = header[name] as SafeTensorInfo | undefined;
      if (!info || !('dtype' in info)) {
        throw new Error(`Tensor "${name}" not found in safetensors file`);
      }
      if (info.dtype !== 'F32') {
        throw new Error(`Unsupported dtype "${info.dtype}" for tensor "${name}" (expected F32)`);
      }
      const [start, end] = info.data_offsets;
      const absStart = dataOffset + start;
      const absEnd = dataOffset + end;
      if (absEnd > bytes.byteLength) {
        throw new Error(`Tensor "${name}" exceeds file length`);
      }
      // Copy slice if unaligned for Float32Array
      const rawSlice = bytes.subarray(absStart, absEnd);
      const aligned =
        rawSlice.byteOffset % 4 === 0
          ? new Float32Array(rawSlice.buffer, rawSlice.byteOffset, rawSlice.byteLength / 4)
          : new Float32Array(rawSlice.slice().buffer);
      return { shape: info.shape, data: aligned };
    }
  };
}
