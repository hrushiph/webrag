import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse, type HTMLElement } from 'node-html-parser';
import type { RawDocument } from '@webrag/core';

export async function ingestHtml(filePath: string, baseUrl = ''): Promise<RawDocument> {
  const html = await readFile(filePath, 'utf8');
  const doc = parse(html, { comment: false });
  const warnings: string[] = [];
  const blocks: RawDocument['blocks'] = [];
  const title = doc.querySelector('title')?.text.trim() || path.basename(filePath);

  // 1. Extract structured JSON-LD FAQPage schema if present (gold-standard FAQ source!)
  for (const scriptEl of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const parsed = JSON.parse(scriptEl.text) as Record<string, unknown> | Array<Record<string, unknown>>;
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (item['@type'] === 'FAQPage' && Array.isArray(item.mainEntity)) {
          for (const q of item.mainEntity as Array<Record<string, unknown>>) {
            const name = String(q.name ?? '').trim();
            const ans = q.acceptedAnswer as Record<string, unknown> | undefined;
            const ansText = String(ans?.text ?? '').trim();
            if (name && ansText) {
              blocks.push({
                text: `Q: ${name}\nA: ${ansText}`,
                heading: name,
                url: baseUrl || undefined,
                meta: { jsonLdFaq: true }
              });
            }
          }
        }
      }
    } catch {
      warnings.push('Failed to parse a JSON-LD <script> block.');
    }
  }

  // 2. Meta description
  const metaDesc = doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim();
  if (metaDesc && metaDesc.length >= 25) {
    blocks.push({
      text: metaDesc,
      heading: title,
      url: baseUrl || undefined,
      meta: { fromMeta: true }
    });
  }

  // 3. Remove non-content elements
  for (const el of doc.querySelectorAll('script, style, noscript, svg, template, iframe, nav, footer, .cookie-banner, [aria-hidden="true"]')) {
    el.remove();
  }

  const root: HTMLElement | null =
    doc.querySelector('main') ?? doc.querySelector('article') ?? doc.querySelector('body') ?? doc;

  let currentHeading = title;
  let currentAnchor = '';
  let sectionLines: string[] = [];

  const flush = () => {
    const joined = sectionLines.join('\n').trim();
    sectionLines = [];
    if (!joined) return;
    blocks.push({
      text: joined,
      heading: currentHeading,
      anchor: currentAnchor || undefined,
      url: currentAnchor ? `${baseUrl}#${currentAnchor}` : baseUrl || undefined
    });
  };

  for (const el of root.querySelectorAll('section, h1, h2, h3, h4, p, li, dt, dd, tr')) {
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'section') {
      const id = el.getAttribute('id');
      if (id) {
        flush();
        currentAnchor = id;
      }
      continue;
    }
    const text = el.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
      flush();
      currentHeading = text;
      const id = el.getAttribute('id') || el.closest('section[id]')?.getAttribute('id');
      if (id) currentAnchor = id;
    } else if (tag === 'tr') {
      const cells = el
        .querySelectorAll('th, td')
        .map((c) => c.text.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      if (cells.length >= 2) {
        blocks.push({
          text: cells.join(' | '),
          heading: currentHeading,
          anchor: currentAnchor || undefined,
          url: currentAnchor ? `${baseUrl}#${currentAnchor}` : baseUrl || undefined,
          isTable: true
        });
      }
    } else if (tag === 'p' || tag === 'li' || tag === 'dt' || tag === 'dd') {
      if (tag === 'p' && el.querySelector('li')) continue;
      sectionLines.push(tag === 'li' ? `- ${text}` : text);
    }
  }
  flush();

  const totalTextLen = blocks.reduce((s, b) => s + b.text.length, 0);
  if (totalTextLen < 400) {
    warnings.push(
      `HTML appears to be a client-rendered SPA shell (only ${totalTextLen} chars extracted). Add the app's data module (e.g., src/content.js) or pre-rendered HTML snapshot as a source.`
    );
  }

  return {
    id: `html:${path.basename(filePath)}`,
    sourcePath: filePath,
    kind: 'html',
    title,
    blocks,
    warnings
  };
}
