# webrag

Turn **PDFs, HTML, Markdown, JSON, and app data modules** into a verified, **≤ 10 MB**, zero-backend browser-local RAG assistant.

```bash
npx webrag init --out webrag.config.json
npx webrag inspect --config webrag.config.json
npx webrag build --config webrag.config.json
npx webrag agent-init --dest .webrag-agent
```

This umbrella package exposes the `webrag` CLI (`@webrag/cli`). See the full ecosystem:
- [`@webrag/core`](https://www.npmjs.com/package/@webrag/core) — zero-dep retrieval core
- [`@webrag/runtime-static`](https://www.npmjs.com/package/@webrag/runtime-static) — pure-TS Model2Vec runtime (0 WASM)
- [`@webrag/pipeline`](https://www.npmjs.com/package/@webrag/pipeline) — ML/RAG 101 build pipeline
- [`@webrag/agent-kit`](https://www.npmjs.com/package/@webrag/agent-kit) — portable `SKILL.md`, prompts & JSON Schemas
- [`@webrag/widget`](https://www.npmjs.com/package/@webrag/widget) — 46 KB Shadow DOM `<webrag-widget>` with Event-Horizon Eclipse icon

Docs & live playground: https://hrushiph.github.io/webrag | Repo: https://github.com/hrushiph/webrag | License: MIT
