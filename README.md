# webrag

Turn **PDFs, HTML, Markdown, JSON, and app data modules** into a verified, **≤ 10 MB**, zero-backend browser-local retrieval package (`@webrag/*`) following standard ML/RAG 101 practices.

## Packages

| Package | Purpose | Runtime Deps |
|---|---|---:|
| `@webrag/core` | Universal BM25+ + char-3-gram typo recovery, `.wri` binary vector loader (`fp32`/`fp16`/`int8`), hybrid fusion, Tier 2a in-TS intent classifier head, Cache API / IndexedDB asset store, progressive client | 0 |
| `@webrag/runtime-static` | Pure TypeScript WordPiece tokenizer, safetensors parser, Model2Vec (`potion-base-2M` / `potion-base-8M`) int8 quantization + vocab pruning, `.wrm` pack/unpack (zero WASM!) | 0 |
| `@webrag/pipeline` | End-to-end 101 pipeline: ingest (PDF/HTML/JS/MD/JSON) → clean & PII scan → classify → chunk/transform → split-leakage audit → calibrate → Model Card report + SFT JSONL export | `cheerio`, `unpdf` |
| `@webrag/cli` | Buyer-friendly CLI (`init`, `inspect`, `build`, `eval`, `query`, `agent-init`) with `--json` mode | workspace |
| `@webrag/agent-kit` | Portable `SKILL.md`, `AGENTS.md`, task prompts, and JSON Schemas for any AI coding harness | 0 |
| `@webrag/widget` | Framework-agnostic Shadow DOM `<webrag-widget>` Web Component + minified IIFE `<script>` bundle | 0 |

## Standard 101 Pipeline

```
PDF / HTML / JS / MD / JSON
  → 1. Ingest (page refs, JSON-LD FAQPage, SPA shell & scanned-PDF warnings)
  → 2. Clean (NFKC, de-hyphenation, repeating PDF line drop, dedup, English gate, PII/secret scan)
  → 3. Classify (faq_qa, policy, procedure, definition, spec_table, bio_or_fact, event_talk, project, contact, boilerplate_drop)
  → 4. Transform (heading-aware chunking w/ overlap, paraphrases, SFT/distill JSONL export)
  → 5. Split Hygiene (index / val / test / OOD negatives + cross-split leakage detector)
  → 6. Model & Index (BM25+ + quantized Model2Vec static embeddings + Tier 2a linear classifier head)
  → 7. Compression & Parity (.wrm + .wri binary formats, optional vocab pruning, SHA-256)
  → 8. Calibration & Quality Gates (val-only threshold/margin sweep, ECE, Model Card report)
  → 9. Runtime Serving (instant BM25 → lazy Cache API / IndexedDB semantic upgrade)
```

## Measured Benchmarks (Held-Out `test` Splits, 0 Cross-Split Leakage)

Evaluated on `Portfolio/src/content.js` (31 records, 15 in-domain + 4 OOD negatives) and `SLM_FAQ_Plugin_Implementation_Plan.pdf` (23 records, 10 in-domain + 3 OOD negatives):

| Dataset & Variant | Raw | Gzip | Brotli | R@1 | R@3 | MRR | Prec@T | OOD-FA | Lat | Gate |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Portfolio — BM25-only | 0.06 MB | 0.01 MB | 0.01 MB | 86.7% | 100.0% | 0.933 | 86.7% | 25.0% | 0.37 ms | FAIL |
| Portfolio — `potion-2M` `int8+prune10k` | **0.83 MB** | **0.68 MB** | **0.67 MB** | **93.3%** | **100.0%** | **0.967** | **100.0%** | **0.0%** | **0.41 ms** | PASS |
| Portfolio — `potion-8M` `int8+prune12k` | 3.23 MB | 2.76 MB | 2.71 MB | 93.3% | 100.0% | 0.967 | 100.0% | 0.0% | 0.52 ms | PASS |
| PDF Plan — BM25-only | 0.05 MB | 0.01 MB | 0.01 MB | 80.0% | 80.0% | 0.800 | 88.9% | 0.0% | 0.63 ms | PASS |
| PDF Plan — `potion-2M` `int8+prune10k` | 0.80 MB | 0.67 MB | 0.66 MB | 80.0% | 90.0% | 0.833 | 80.0% | 0.0% | 0.67 ms | PASS |
| PDF Plan — `potion-8M` `int8+prune12k` | **3.19 MB** | **2.74 MB** | **2.69 MB** | **80.0%** | **90.0%** | **0.833** | **88.9%** | **0.0%** | **0.83 ms** | PASS |

`fp32` vs unpacked `int8` cosine parity: **0.999990**. Minified browser `<webrag-widget>` IIFE bundle (includes `@webrag/core` + `@webrag/runtime-static`): **29.84 KB raw**.

## Documentation & Paper

- **Interactive Webpage & Calculators:** [`docs/index.html`](docs/index.html) (9-stage explorer, budget calculator, benchmark charts, hybrid gating simulator, competitive matrix)
- **Full Technical Paper:** [`docs/PAPER.md`](docs/PAPER.md)
- **Complete Developer Guide:** [`docs/GUIDE.md`](docs/GUIDE.md)

## Quickstart

```bash
npm install
npm run build
npm test
npm run typecheck

# Inspect sources & PII/SPA warnings
node packages/cli/dist/cli.js inspect --config examples/portfolio-eval/webrag.config.json

# Run full build + calibration + Model Card
node packages/cli/dist/cli.js build --config examples/portfolio-eval/webrag.config.json

# Scaffold portable agent skills/prompts/schemas into any repo
node packages/cli/dist/cli.js agent-init --dest .webrag-agent
```

## License

MIT
