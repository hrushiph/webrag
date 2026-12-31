import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { RawDocument } from '@webrag/core';
import { extractText, getDocumentProxy } from 'unpdf';

const HEADING_RE = /^(?:\d+(?:\.\d+)*\s*[.)—–-]\s+[A-Z]|M\d+\s*[—–-]\s+)/;

export async function ingestPdf(filePath: string): Promise<RawDocument> {
  const bytes = new Uint8Array(await readFile(filePath));
  const pdf = await getDocumentProxy(bytes);
  const { totalPages, text: pages } = await extractText(pdf, { mergePages: false });
  const pageList = Array.isArray(pages) ? pages : [String(pages)];

  const warnings: string[] = [];
  const totalChars = pageList.reduce((sum, p) => sum + p.trim().length, 0);
  const avgChars = totalPages > 0 ? totalChars / totalPages : 0;
  if (avgChars < 40) {
    warnings.push(
      `Low text density (${Math.round(avgChars)} chars/page across ${totalPages} pages) — PDF may be scanned/image-only and require OCR before indexing.`
    );
  }

  const blocks: RawDocument['blocks'] = [];
  let currentHeading = path.basename(filePath, path.extname(filePath));

  // Track lines that repeat identically across pages (headers/footers) at clean stage,
  // but preserve page numbers here so every citation points to the exact PDF page!
  for (let pi = 0; pi < pageList.length; pi++) {
    const pageNum = pi + 1;
    const rawPage = pageList[pi];
    const lines = rawPage.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let buffer: string[] = [];

    const flush = () => {
      const joined = buffer.join('\n').trim();
      buffer = [];
      if (!joined) return;
      blocks.push({
        text: joined,
        heading: currentHeading,
        page: pageNum,
        meta: { page: pageNum, totalPages }
      });
    };

    for (const line of lines) {
      // Detect obvious running page header/footer patterns (also reinforced in clean.ts)
      if (/^page\s+\d+(\s+of\s+\d+)?$/i.test(line)) continue;
      if (/\bpage\s+\d+\s*$/i.test(line) && line.length < 100 && pi >= 0) {
        // Still push line as its own block so repeating-line detector can spot or drop it cleanly
        continue;
      }

      const looksLikeHeading =
        HEADING_RE.test(line) &&
        line.length <= 85 &&
        !/[.!?]$/.test(line) &&
        line.split(/\s+/).length <= 12 &&
        !/^\d+[.)]\s+[A-Z].{45,}$/.test(line);

      if (looksLikeHeading) {
        flush();
        currentHeading = line.replace(/\s+/g, ' ').trim();
      } else {
        buffer.push(line);
        // Split very long paragraphs softly on bullet/numbered transitions or ~120 words
        const wordCount = buffer.join(' ').split(/\s+/).length;
        if (wordCount >= 110 && /[.!?]$/.test(line)) {
          flush();
        }
      }
    }
    flush();
  }

  return {
    id: `pdf:${path.basename(filePath)}`,
    sourcePath: filePath,
    kind: 'pdf',
    title: path.basename(filePath, path.extname(filePath)),
    blocks,
    warnings
  };
}
