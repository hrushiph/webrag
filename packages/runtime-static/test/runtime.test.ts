import { describe, expect, it } from 'vitest';
import { cosine, l2Normalize } from '@webrag/core';
import { StaticEmbeddingModel, WordPieceTokenizer, parseSafetensors } from '@webrag/runtime-static';

function buildFakeSafetensors(vocabSize: number, dims: number): Uint8Array {
  const mat = new Float32Array(vocabSize * dims);
  for (let i = 0; i < vocabSize; i++) {
    for (let d = 0; d < dims; d++) {
      mat[i * dims + d] = Math.sin((i + 1) * (d + 1) * 0.37);
    }
  }
  const header = JSON.stringify({
    embeddings: { dtype: 'F32', shape: [vocabSize, dims], data_offsets: [0, mat.byteLength] }
  });
  const headerBytes = new TextEncoder().encode(header);
  const buf = new ArrayBuffer(8 + headerBytes.byteLength + mat.byteLength);
  new DataView(buf).setBigUint64(0, BigInt(headerBytes.byteLength), true);
  new Uint8Array(buf, 8, headerBytes.byteLength).set(headerBytes);
  new Uint8Array(buf, 8 + headerBytes.byteLength, mat.byteLength).set(new Uint8Array(mat.buffer));
  return new Uint8Array(buf);
}

describe('@webrag/runtime-static', () => {
  const vocab = ['[PAD]', '[UNK]', '[CLS]', '[SEP]', '[MASK]', 'hello', 'world', 'play', '##ing', 'web', '##gpu', 'faq', '.'];
  const tokConfig = {
    model: {
      vocab: Object.fromEntries(vocab.map((t, i) => [t, i])),
      unk_token: '[UNK]',
      continuing_subword_prefix: '##'
    },
    normalizer: { lowercase: true, strip_accents: true }
  };

  it('normalizes and WordPiece-tokenizes with subword splitting', () => {
    const tok = WordPieceTokenizer.fromHuggingFaceJson(tokConfig);
    const ids = tok.encodeIds('Héllo, playing WebGPU!');
    expect(ids.map((id) => tok.tokens[id])).toEqual(['hello', 'play', '##ing', 'web', '##gpu']);
  });

  it('parses safetensors, packs int8 .wrm, and preserves embedding parity', () => {
    const st = buildFakeSafetensors(vocab.length, 8);
    const parsed = parseSafetensors(st);
    expect(parsed.getFloat32Tensor('embeddings').shape).toEqual([vocab.length, 8]);

    const model = StaticEmbeddingModel.fromHuggingFace('tiny-test', st, tokConfig);
    const packed = model.pack('int8', false);
    const unpacked = StaticEmbeddingModel.unpack(packed.bytes);

    const a = model.embed('hello playing webgpu');
    const b = unpacked.embed('hello playing webgpu');
    expect(cosine(a, b)).toBeGreaterThan(0.999);
    expect(cosine(a, l2Normalize(a))).toBeCloseTo(1, 5);
  });

  it('prunes vocab while keeping 100% of corpus tokens', () => {
    const st = buildFakeSafetensors(vocab.length, 8);
    const model = StaticEmbeddingModel.fromHuggingFace('tiny-test', st, tokConfig);
    const pruned = model.pruneVocab(['webgpu faq'], 6);
    expect(pruned.vocabSize).toBeLessThanOrEqual(vocab.length);
    const ids = pruned.tokenizer.encodeIds('webgpu faq');
    expect(ids.length).toBeGreaterThanOrEqual(3); // web, ##gpu, faq
  });
});
