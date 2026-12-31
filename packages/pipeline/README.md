# `@webrag/pipeline`

ML/RAG 101 build pipeline for [`webrag`](https://github.com/hrushiph/webrag):
- Multi-source ingestion: **PDF** (`unpdf@1.4.0`), **HTML** (`node-html-parser`, JSON-LD `FAQPage`, SPA-shell detection), **JS data modules**, **Markdown**, and **JSON**
- Cleaning & hygiene: NFKC, de-hyphenation, repeating PDF line drop, exact/near-dedup, English gate, and PII/secret scanning
- Classification, quality scoring, overlap chunking, and `dataset.jsonl` SFT export
- Split-leakage audit, `val`-only threshold/margin calibration, Expected Calibration Error (ECE), Model Card (`webrag-report.md`/`.json`), and CI quality gates

Docs: https://hrushiph.github.io/webrag | License: MIT
