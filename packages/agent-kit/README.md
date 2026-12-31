# `@webrag/agent-kit`

Portable build-time agentic authoring kit for [`webrag`](https://github.com/hrushiph/webrag) — zero runtime dependencies.

Ships:
- `SKILL.md` — harness-agnostic workflow for Claude Code, Antigravity, Cursor, Codex, etc.
- `AGENTS.md` — drop-in repository instructions snippet
- `schemas/` — JSON Schema Draft-2020-12 definitions (`config`, `records`, `eval-set`)
- `prompts/` — 5 focused task prompts (`curate-corpus`, `classify-and-tag`, `generate-paraphrases`, `build-eval-and-negatives`, `audit-failures`)

Scaffold into any repo:
```bash
npx webrag agent-init --dest .webrag-agent
```

Docs: https://hrushiph.github.io/webrag | License: MIT
