# Changelog

All notable changes to `webrag` and `@webrag/*` are documented in this file.

## [0.1.0] - 2026-12-30

### Added
- **`@webrag/core`**: zero-dependency BM25+ lexical search with character 3-gram typo recovery, `.wri` binary vector pack/unpack (`fp32`/`fp16`/`int8`), Tier 2a pure-TS multinomial logistic intent classifier head, calibrated margin-gated hybrid fusion, resilient Cache API -> IndexedDB -> memory asset store (with payload-prefix HTML guard and SHA-256 verification), and progressive `WebRagClient`.
- **`@webrag/runtime-static`**: pure-TS WordPiece tokenizer, safetensors parser, Model2Vec (`potion-base-2M`, `potion-base-8M`) loader, vocab pruning, and per-row symmetric `int8` quantization (`0.999990` cosine parity vs `fp32`).
- **`@webrag/pipeline`**: full ML/RAG 101 pipeline — multi-source ingestion (PDF via `unpdf@1.4.0`, HTML + JSON-LD `FAQPage` via `node-html-parser`, JS data modules, Markdown, JSON), NFKC/de-hyphenation/dedup/English gate/PII scan, classification & quality scoring, overlap chunking + SFT JSONL export, split-leakage audit, `val`-only calibration sweep, Model Card report, and automated quality gates.
- **`@webrag/agent-kit`**: portable `SKILL.md`, `AGENTS.md`, JSON Schemas, and 5 task prompts for build-time agentic curation across any AI harness.
- **`@webrag/cli`** & **`webrag`**: `init`, `inspect`, `build`, `eval`, `query`, and `agent-init` commands with structured `--json` output.
- **`@webrag/widget`**: self-contained Shadow DOM `<webrag-widget>` Web Component (ESM + minified IIFE) featuring the animated **Event-Horizon Eclipse** SVG emblem, circular download progress ring, starter chips, WCAG AA light/dark theme sync, `data-lenis-prevent`, and idle/hover deferred manifest loading.
- Documentation & Interactive Playground: `docs/PAPER.md`, `docs/GUIDE.md`, and `docs/index.html`.
