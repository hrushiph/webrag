import { describe, expect, it } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { auditSplits, cleanDocuments, ingestHtml, transformBlocks } from '@webrag/pipeline';

describe('@webrag/pipeline hygiene & HTML ingestion', () => {
  it('cleans de-hyphenated text, deduplicates, and flags PII secrets', () => {
    const { blocks, stats } = cleanDocuments([
      {
        id: 'doc',
        sourcePath: 'test.pdf',
        kind: 'pdf',
        warnings: [],
        blocks: [
          { text: 'Our browser embed-\nding engine runs locally with zero server calls.' },
          { text: 'Our browser embedding engine runs locally with zero server calls.' },
          { text: 'Contact ops@example.com or use sk-1234567890abcdefghijklmnop for testing.' }
        ]
      }
    ]);
    expect(blocks.length).toBe(2);
    expect(blocks[0].text).toContain('embedding');
    expect(stats.droppedDuplicates).toBe(1);
    expect(stats.piiFlagCount).toBe(1);
    expect(blocks[1].piiFlags).toContain('email_address');
    expect(blocks[1].piiFlags).toContain('openai_or_api_key');
  });

  it('extracts JSON-LD FAQPage and flags SPA HTML shells', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'webrag-test-'));
    const spaFile = path.join(tmp, 'spa.html');
    await writeFile(spaFile, '<!doctype html><html><head><title>SPA</title></head><body><div id="root"></div></body></html>');
    const spaDoc = await ingestHtml(spaFile);
    expect(spaDoc.warnings.some((w) => w.includes('SPA shell'))).toBe(true);

    const faqFile = path.join(tmp, 'faq.html');
    await writeFile(
      faqFile,
      `<!doctype html><html><head><title>FAQ</title>
      <script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: 'How large is webrag?',
            acceptedAnswer: { '@type': 'Answer', text: 'webrag stays strictly under 10 MB total download size.' }
          }
        ]
      })}</script></head><body><main></main></body></html>`
    );
    const faqDoc = await ingestHtml(faqFile);
    const { blocks } = cleanDocuments([faqDoc]);
    const records = transformBlocks(blocks);
    expect(records.some((r) => r.recordClass === 'faq_qa' && r.answer.includes('10 MB'))).toBe(true);

    // Detect verbatim leakage
    const splitReport = auditSplits(records, [
      { id: 'q1', query: 'How large is webrag?', expectedId: records[0].id, split: 'test', origin: 'heuristic' }
    ]);
    expect(splitReport.leakageIssues.length).toBe(1);
  });
});
