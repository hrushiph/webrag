import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { RawDocument } from '@webrag/core';

export async function ingestMarkdown(filePath: string): Promise<RawDocument> {
  const md = await readFile(filePath, 'utf8');
  const lines = md.split(/\r?\n/);
  const blocks: RawDocument['blocks'] = [];
  let heading = path.basename(filePath, path.extname(filePath));
  let buf: string[] = [];

  const flush = () => {
    const text = buf.join('\n').trim();
    buf = [];
    if (text) blocks.push({ heading, text });
  };

  for (const line of lines) {
    const h = line.match(/^(#{1,4})\s+(.+)$/);
    if (h) {
      flush();
      heading = h[2].trim();
    } else if (line.trim() === '') {
      if (buf.join(' ').split(/\s+/).length >= 60) flush();
      else buf.push('');
    } else {
      buf.push(line);
    }
  }
  flush();

  return {
    id: `markdown:${path.basename(filePath)}`,
    sourcePath: filePath,
    kind: 'markdown',
    title: path.basename(filePath, path.extname(filePath)),
    blocks,
    warnings: []
  };
}
