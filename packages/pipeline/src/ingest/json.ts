import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { RawDocument } from '@webrag/core';

export async function ingestJson(filePath: string): Promise<RawDocument> {
  const raw = JSON.parse(await readFile(filePath, 'utf8')) as unknown;
  const blocks: RawDocument['blocks'] = [];
  const items = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).faqs)
      ? ((raw as Record<string, unknown>).faqs as unknown[])
      : [raw];

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.question === 'string' && typeof obj.answer === 'string') {
      blocks.push({
        heading: obj.question.trim(),
        text: `Q: ${obj.question.trim()}\nA: ${obj.answer.trim()}`,
        url: typeof obj.url === 'string' ? obj.url : undefined,
        meta: {
          faqId: typeof obj.id === 'string' ? obj.id : '',
          paraphrasesJson: Array.isArray(obj.paraphrases) ? JSON.stringify(obj.paraphrases) : ''
        }
      });
    } else {
      const heading = typeof obj.title === 'string' ? obj.title : path.basename(filePath);
      blocks.push({ heading, text: JSON.stringify(obj) });
    }
  }

  return {
    id: `json:${path.basename(filePath)}`,
    sourcePath: filePath,
    kind: 'json',
    title: path.basename(filePath, path.extname(filePath)),
    blocks,
    warnings: []
  };
}
