import type { ClassifierHead, RecordClass } from './types.js';

export interface ClassifierExample {
  embedding: Float32Array;
  label: RecordClass;
}

export interface TrainClassifierOptions {
  epochs?: number;
  lr?: number;
  l2?: number;
}

function softmax(logits: Float64Array): Float64Array {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) if (logits[i] > max) max = logits[i];
  const out = new Float64Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i] - max);
    out[i] = e;
    sum += e;
  }
  const inv = sum > 0 ? 1 / sum : 1 / logits.length;
  for (let i = 0; i < logits.length; i++) out[i] *= inv;
  return out;
}

/**
 * Tier 2a: Train a tiny regularized multinomial logistic regression head
 * over frozen embeddings right in pure TypeScript (adds only a few KB).
 */
export function trainClassifierHead(
  train: ClassifierExample[],
  val: ClassifierExample[] = [],
  options: TrainClassifierOptions = {}
): ClassifierHead | null {
  if (train.length < 4) return null;
  const dims = train[0].embedding.length;
  const classCounts = new Map<RecordClass, number>();
  for (const ex of train) classCounts.set(ex.label, (classCounts.get(ex.label) ?? 0) + 1);
  // Only keep classes with at least 2 examples
  const classes = Array.from(classCounts.entries())
    .filter(([, c]) => c >= 2)
    .map(([k]) => k)
    .sort();
  if (classes.length < 2) return null;

  const classToIdx = new Map<RecordClass, number>();
  classes.forEach((c, i) => classToIdx.set(c, i));

  const filteredTrain = train.filter((ex) => classToIdx.has(ex.label));
  const C = classes.length;
  const weights = new Float64Array(C * dims);
  const bias = new Float64Array(C);

  const epochs = options.epochs ?? 120;
  const lr = options.lr ?? 1.2;
  const l2 = options.l2 ?? 0.015;
  const invN = 1 / filteredTrain.length;
  const logits = new Float64Array(C);
  const gradW = new Float64Array(C * dims);
  const gradB = new Float64Array(C);

  for (let ep = 0; ep < epochs; ep++) {
    gradW.fill(0);
    gradB.fill(0);
    const stepLr = lr / (1 + ep * 0.01);

    for (const ex of filteredTrain) {
      const target = classToIdx.get(ex.label)!;
      const x = ex.embedding;
      for (let c = 0; c < C; c++) {
        let z = bias[c];
        const rowOff = c * dims;
        for (let d = 0; d < dims; d++) z += weights[rowOff + d] * x[d];
        logits[c] = z;
      }
      const probs = softmax(logits);
      for (let c = 0; c < C; c++) {
        const diff = probs[c] - (c === target ? 1 : 0);
        gradB[c] += diff * invN;
        const rowOff = c * dims;
        for (let d = 0; d < dims; d++) gradW[rowOff + d] += diff * x[d] * invN;
      }
    }

    for (let c = 0; c < C; c++) {
      bias[c] -= stepLr * gradB[c];
      const rowOff = c * dims;
      for (let d = 0; d < dims; d++) {
        const w = weights[rowOff + d];
        weights[rowOff + d] = w - stepLr * (gradW[rowOff + d] + l2 * w);
      }
    }
  }

  const head: ClassifierHead = {
    classes,
    dims,
    weights: Array.from(weights, (w) => Math.round(w * 10000) / 10000),
    bias: Array.from(bias, (b) => Math.round(b * 10000) / 10000),
    temperature: 1,
    trainAccuracy: 0,
    valAccuracy: 0
  };

  head.trainAccuracy = evaluateClassifierAccuracy(head, filteredTrain);
  const filteredVal = val.filter((ex) => classToIdx.has(ex.label));
  head.valAccuracy = filteredVal.length > 0 ? evaluateClassifierAccuracy(head, filteredVal) : head.trainAccuracy;
  return head;
}

export function predictIntent(
  head: ClassifierHead,
  embedding: ArrayLike<number>
): { label: RecordClass; prob: number; probs: Record<string, number> } {
  const C = head.classes.length;
  const dims = head.dims;
  const logits = new Float64Array(C);
  const temp = head.temperature > 0 ? head.temperature : 1;

  for (let c = 0; c < C; c++) {
    let z = head.bias[c];
    const rowOff = c * dims;
    for (let d = 0; d < dims; d++) z += head.weights[rowOff + d] * embedding[d];
    logits[c] = z / temp;
  }

  const p = softmax(logits);
  let bestIdx = 0;
  const probs: Record<string, number> = {};
  for (let c = 0; c < C; c++) {
    probs[head.classes[c]] = p[c];
    if (p[c] > p[bestIdx]) bestIdx = c;
  }
  return {
    label: head.classes[bestIdx],
    prob: p[bestIdx],
    probs
  };
}

function evaluateClassifierAccuracy(head: ClassifierHead, examples: ClassifierExample[]): number {
  if (examples.length === 0) return 0;
  let correct = 0;
  for (const ex of examples) {
    if (predictIntent(head, ex.embedding).label === ex.label) correct++;
  }
  return correct / examples.length;
}
