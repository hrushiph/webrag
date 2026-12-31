import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as cheerio from 'cheerio';
import type { RawDocument } from '@webrag/core';

export async function ingestHtml(filePath: string, baseUrl = ''): Promise<RawDocument> {
  const html = await readFile(filePath, 'utf8');
  const $ = cheerio.load(html);
  const warnings: string[] = [];
  const blocks: RawDocument['blocks'] = [];
  const title = $('title').first().text().trim() || path.basename(filePath);

  // 1. Extract structured JSON-LD FAQPage schema if present (gold-standard FAQ source!)
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).text()) as Record<string, unknown> | Array<Record<string, unknown>>;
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
  });

  // 2. Meta description
  const metaDesc = $('meta[name="description"]').attr('content')?.trim();
  if (metaDesc && metaDesc.length >= 25) {
    blocks.push({
      text: metaDesc,
      heading: title,
      url: baseUrl || undefined,
      meta: { fromMeta: true }
    });
  }

  // 3. Remove non-content elements
  $('script, style, noscript, svg, template, iframe, nav, footer, .cookie-banner, [aria-hidden="true"]').remove();

  const root = $('main').first().length ? $('main').first() : $('article').first().length ? $('article').first() : $('body');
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

  root.find('section, h1, h2, h3, h4, p, li, dt, dd, tr').each((_, el) => {
    const tag = (el as { tagName?: string }).tagName?.toLowerCase() ?? '';
    const $el = $(el);
    if (tag === 'section') {
      const id = $el.attr('id');
      if (id) {
        flush();
        currentAnchor = id;
      }
      return;
    }
    const text = $el.text().replace(/\s+/g, ' ').trim();
    if (!text) return;
    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
      flush();
      currentHeading = text;
      const id = $el.attr('id') || $el.closest('section[id]').attr('id');
      if (id) currentAnchor = id;
    } else if (tag === 'tr') {
      const cells = $el
        .find('th, td')
        .map((__, c) => $(c).text().replace(/\s+/g, ' ').trim())
        .get()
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
      // Skip nested li/p inside already-captured elements? cheerio visits both so only take leaf text
      if (tag === 'p' && $el.find('li').length > 0) return;
      sectionLines.push(tag === 'li' ? `- ${text}` : text);
    }
  });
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
