# Contributing to webrag

Thank you for helping improve `webrag`!

## Local Setup

```bash
git clone https://github.com/hrushiph/webrag.git
cd webrag
npm install
npm run build
npm run typecheck
npm test
```

## Guidelines

1. Keep `@webrag/core`, `@webrag/runtime-static`, `@webrag/agent-kit`, and `@webrag/widget` **zero runtime dependencies**.
2. Keep browser runtime execution **100% deterministic** (agentic curation lives strictly at build time in `@webrag/agent-kit`).
3. Every retrieval/pipeline change should include unit tests (`npm test`) and report impact on raw/gzip/brotli size and held-out eval metrics (`npm run bench`).
4. Never commit `.wrm`/`.wri` model weights, `.cache/`, or private/PII datasets.
5. Open a focused PR targeting `main` describing the change, motivation, and verification output.
