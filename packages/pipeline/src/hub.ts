import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { StaticEmbeddingModel } from '@webrag/runtime-static';

const HF_MODEL_REPOS: Record<'potion-base-2M' | 'potion-base-8M', string> = {
  'potion-base-2M': 'minishlab/potion-base-2M',
  'potion-base-8M': 'minishlab/potion-base-8M'
};

export async function downloadAndLoadModel(
  modelId: 'potion-base-2M' | 'potion-base-8M',
  cacheRoot = path.resolve(process.cwd(), '.cache/webrag/models')
): Promise<StaticEmbeddingModel> {
  const repo = HF_MODEL_REPOS[modelId];
  const dir = path.join(cacheRoot, modelId);
  await mkdir(dir, { recursive: true });

  const weightsPath = path.join(dir, 'model.safetensors');
  const tokenizerPath = path.join(dir, 'tokenizer.json');

  if (!existsSync(weightsPath)) {
    const url = `https://huggingface.co/${repo}/resolve/main/model.safetensors`;
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Failed downloading ${url}: HTTP ${resp.status}`);
    const buf = new Uint8Array(await resp.arrayBuffer());
    await writeFile(weightsPath, buf);
  }
  if (!existsSync(tokenizerPath)) {
    const url = `https://huggingface.co/${repo}/resolve/main/tokenizer.json`;
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Failed downloading ${url}: HTTP ${resp.status}`);
    const text = await resp.text();
    await writeFile(tokenizerPath, text, 'utf8');
  }

  const [safetensorsBytes, tokenizerText] = await Promise.all([
    readFile(weightsPath),
    readFile(tokenizerPath, 'utf8')
  ]);
  const tokenizerJson = JSON.parse(tokenizerText) as Record<string, unknown>;
  return StaticEmbeddingModel.fromHuggingFace(modelId, new Uint8Array(safetensorsBytes), tokenizerJson);
}
