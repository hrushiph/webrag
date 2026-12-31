import { describe, expect, it } from 'vitest';
import {
  buildBm25Index,
  cosine,
  dotAll,
  l2Normalize,
  packVectors,
  predictIntent,
  quantizeInt8Row,
  rankAndGate,
  scoreBm25,
  trainClassifierHead,
  unpackVectors
} from '@webrag/core';

describe('@webrag/core math & vector format', () => {
  it('L2 normalizes vectors and computes accurate cosine similarity', () => {
    const a = l2Normalize([3, 4, 0]);
    const b = l2Normalize([6, 8, 0]);
    expect(cosine(a, b)).toBeCloseTo(1, 5);
  });

  it('round-trips int8 and fp16 packed .wri vectors with high cosine fidelity', () => {
    const rows = [
      l2Normalize([0.2, -0.4, 0.8, 0.1, -0.7, 0.3, 0.5, -0.2]),
      l2Normalize([-0.5, 0.3, 0.1, 0.9, 0.2, -0.6, 0.4, 0.1])
    ];
    const q = l2Normalize([0.15, -0.35, 0.78, 0.12, -0.65, 0.28, 0.52, -0.18]);

    for (const quant of ['fp32', 'fp16', 'int8'] as const) {
      const packed = packVectors(rows, quant);
      const unpacked = unpackVectors(packed.bytes);
      const scores = dotAll(q, unpacked);
      expect(scores[0]).toBeCloseTo(cosine(q, rows[0]), quant === 'int8' ? 2 : 3);
      expect(scores[1]).toBeCloseTo(cosine(q, rows[1]), quant === 'int8' ? 2 : 3);
      expect(scores[0]).toBeGreaterThan(scores[1]);
    }
  });

  it('quantizeInt8Row reconstructs within tight tolerance', () => {
    const row = new Float32Array([0.5, -0.25, 0.1, 0.0, -0.8]);
    const q = new Int8Array(row.length);
    const scale = quantizeInt8Row(row, q);
    const recon = Array.from(q, (v) => v * scale);
    expect(cosine(row, recon)).toBeGreaterThan(0.999);
  });
});

describe('@webrag/core BM25+ & typo recovery', () => {
  it('matches exact entities and recovers from minor typos', () => {
    const idx = buildBm25Index([
      { id: 'github', text: 'Agentic SDLC orchestrator using Model Context Protocol.', boostText: 'GitHub Universe 2026 MCP' },
      { id: 'finops', text: 'Cloud unit economics and Kubernetes GKE cost guards.', boostText: 'FinOps X San Diego' }
    ]);

    const exact = scoreBm25(idx, 'GitHub Universe MCP');
    expect(exact.normalized[0]).toBeGreaterThan(exact.normalized[1]);

    const typo = scoreBm25(idx, 'kuberntes unit economcs');
    expect(typo.normalized[1]).toBeGreaterThan(typo.normalized[0]);
  });
});

describe('@webrag/core classifier head & hybrid gating', () => {
  it('trains a tiny in-TS multinomial softmax head', () => {
    const train = [
      { embedding: l2Normalize([1, 0.1, 0, 0]), label: 'project' as const },
      { embedding: l2Normalize([0.95, -0.05, 0.05, 0]), label: 'project' as const },
      { embedding: l2Normalize([0, 0, 1, 0.1]), label: 'contact' as const },
      { embedding: l2Normalize([0.05, 0, 0.95, -0.05]), label: 'contact' as const }
    ];
    const head = trainClassifierHead(train);
    expect(head).not.toBeNull();
    expect(head!.trainAccuracy).toBe(1);
    expect(predictIntent(head!, l2Normalize([0.9, 0.05, 0, 0])).label).toBe('project');
    expect(predictIntent(head!, l2Normalize([0, 0.05, 0.92, 0])).label).toBe('contact');
  });

  it('gates low-confidence queries to fallback and ties to ambiguous', () => {
    const records = [
      {
        id: 'a',
        recordClass: 'faq_qa' as const,
        topic: 'general',
        title: 'A',
        question: 'A?',
        answer: 'A answer',
        entities: [],
        sourceRef: { sourcePath: 'x', kind: 'markdown' as const }
      },
      {
        id: 'b',
        recordClass: 'faq_qa' as const,
        topic: 'general',
        title: 'B',
        question: 'B?',
        answer: 'B answer',
        entities: [],
        sourceRef: { sourcePath: 'x', kind: 'markdown' as const }
      }
    ];
    const cal = { mode: 'hybrid' as const, denseWeight: 0.5, bm25Weight: 0.5, intentWeight: 0, threshold: 0.5, margin: 0.06 };
    const low = rankAndGate({ records, denseScores: new Float32Array([0.1, 0.05]), bm25Normalized: new Float32Array([0, 0]), calibration: cal });
    expect(low.decision).toBe('fallback');

    const tie = rankAndGate({ records, denseScores: new Float32Array([0.7, 0.68]), bm25Normalized: new Float32Array([0.7, 0.68]), calibration: cal });
    expect(tie.decision).toBe('ambiguous');
  });
});
