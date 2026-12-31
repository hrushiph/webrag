# webrag Repository Instructions

This project uses `webrag` to turn source documents (PDF, HTML, Markdown, JSON, JS data modules) into a verified, <= 10 MB, zero-backend browser retrieval index.

- Run `npx webrag inspect --config webrag.config.json --json` before editing curated datasets.
- Run `npx webrag build --config webrag.config.json --json` after changing sources, `overrides.json`, or `eval-set.json`.
- Do not modify `webrag-report.md` or `manifest.json` by hand — regenerate them with `webrag build`.
- Every agent-authored record or eval query must set `"origin": "synthetic_agent"` and preserve grounded `sourceRef` quotes.
- Never deploy if `gates.passed` is `false` or PII/secret flags remain unreviewed.
