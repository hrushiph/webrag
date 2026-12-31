import path from 'node:path';
import type { RawDocument, SourceConfig, SourceKind } from '@webrag/core';
import { ingestPdf } from './pdf.js';
import { ingestHtml } from './html.js';
import { ingestJsModule } from './js-module.js';
import { ingestMarkdown } from './markdown.js';
import { ingestJson } from './json.js';

export function detectSourceKind(filePath: string): SourceKind {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.pdf') return 'pdf';
  if (ext === '.html' || ext === '.htm') return 'html';
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') return 'js-module';
  if (ext === '.md' || ext === '.mdx' || ext === '.txt') return 'markdown';
  if (ext === '.json') return 'json';
  throw new Error(`Unsupported source file extension: ${ext} (${filePath})`);
}

export async function ingestSource(config: SourceConfig): Promise<RawDocument> {
  const kind = config.kind ?? detectSourceKind(config.path);
  switch (kind) {
    case 'pdf':
      return ingestPdf(config.path);
    case 'html':
      return ingestHtml(config.path, config.baseUrl);
    case 'js-module':
      return ingestJsModule(config.path, config.adapter);
    case 'markdown':
      return ingestMarkdown(config.path);
    case 'json':
      return ingestJson(config.path);
  }
}

export { ingestPdf, ingestHtml, ingestJsModule, ingestMarkdown, ingestJson };
