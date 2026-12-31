# webrag Documentation

> Turn **PDFs, HTML, Markdown, JSON, and JS data modules** into a verified, **≤ 10 MB**, zero-backend browser-local RAG assistant.

---

## 1. Installation & Quickstart

```bash
# In this monorepo
npm install
npm run build
npm test
npm run typecheck

# Initialize a config in any project
node packages/cli/dist/cli.js init --out webrag.config.json

# Inspect sources (SPA shells, scanned PDFs, PII flags, class counts, leakage)
node packages/cli/dist/cli.js inspect --config webrag.config.json

# Build + calibrate + emit Model Card + enforce quality gates
node packages/cli/dist/cli.js build --config webrag.config.json

# Query locally from CLI
node packages/cli/dist/cli.js query --out ./public/webrag "how big is the model?"
```

### Drop-in Browser Embed

```html
<script src="/webrag/widget.global.js"></script>
<webrag-widget
  base-url="/webrag"
  title="Ask our docs"
  greeting="Ask anything — runs 100% locally in your browser with zero API calls."
  avatar="bot"
  launcher="icon"
  suggestions='["How do I get started?","What is the storage limit?"]'>
</webrag-widget>
```

Or via npm / Vite / bundlers:

```js
import '@webrag/widget';

document.addEventListener('webrag:navigate', (e) => {
  const { anchor } = e.detail; // smooth-scroll to section
  document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth' });
});
```

---

## 2. Packages

| Package | Role | Deps |
|---|---|---:|
| `@webrag/core` | Universal BM25+ + typo recovery, `.wri` vector pack/unpack, hybrid ranker, Tier 2a intent classifier head, Cache API / IndexedDB / memory store, `WebRagClient` | 0 |
| `@webrag/runtime-static` | Pure-TS `WordPieceTokenizer`, `safetensors` parser, `StaticEmbeddingModel`, vocab pruning, `int8`/`fp16`/`fp32` `.wrm` pack/unpack | 0 |
| `@webrag/pipeline` | Multi-source ingestion (`pdf`, `html`, `js-module`, `markdown`, `json`), cleaning & PII scan, classification, chunking, SFT export, split audit, calibration, Model Card | `cheerio`, `unpdf` |
| `@webrag/cli` | `init`, `inspect`, `build`, `eval`, `query`, `agent-init` with `--json` output | workspace |
| `@webrag/agent-kit` | Portable `SKILL.md`, `AGENTS.md`, JSON Schemas, and 5 task prompts | 0 |
| `@webrag/widget` | Self-contained Shadow DOM `<webrag-widget>` Web Component (ESM + minified IIFE) | 0 runtime |

---

## 3. `webrag.config.json` Reference

```json
{
  "name": "my-docs-assistant",
  "outDir": "./public/webrag",
  "sources": [
    { "path": "./docs/handbook.pdf", "kind": "pdf" },
    { "path": "./index.html", "kind": "html", "baseUrl": "https://example.com" },
    { "path": "./src/content.js", "kind": "js-module", "adapter": "portfolio" },
    { "path": "./docs/faq.md", "kind": "markdown" },
    { "path": "./data/faqs.json", "kind": "json" }
  ],
  "model": {
    "id": "potion-base-8M",
    "quant": "int8",
    "pruneVocab": true,
    "minVocabExtra": 12000
  },
  "overridesPath": "./overrides.json",
  "evalSetPath": "./eval-set.json",
  "chunkMaxWords": 130,
  "chunkOverlapWords": 24,
  "trainClassifier": true,
  "fallbackUrl": "https://example.com/contact",
  "gates": {
    "maxTotalBytes": 10485760,
    "maxOodFalseAcceptRate": 0.15,
    "minRecallAt3": 0.8,
    "minPrecisionAtThreshold": 0.8
  }
}
```

### Choosing a Model Profile

| Config | Approx. Raw Size | Approx. Brotli | Best For |
|---|---:|---:|---|
| Omit `model` (BM25-only) | ~50 KB | ~10 KB | Exact-keyword docs, ultra-tiny budgets |
| `potion-base-2M`, `int8`, `pruneVocab: true` (10k) | **~0.80 MB** | **~0.66 MB** | Ultra-fast mobile sites, FAQs < 150 items |
| `potion-base-2M`, `int8` (unpruned) | **~2.25 MB** | **~1.91 MB** | Broad out-of-vocabulary coverage |
| `potion-base-8M`, `int8`, `pruneVocab: true` (12k) | **~3.20 MB** | **~2.70 MB** | Recommended sweet spot (256-dim, portfolios & docs) |
| `potion-base-8M`, `int8` (unpruned) | **~7.70 MB** | **~6.50 MB** | Max general English vocabulary under 10 MB |

---

## 4. CLI Reference

| Command | Flags | Purpose |
|---|---|---|
| `webrag init` | `--out <path>` | Generate starter `webrag.config.json` |
| `webrag inspect` | `--config <path> [--json]` | Run Stages 1–5 with zero model download (audit warnings, PII, splits) |
| `webrag build` | `--config <path> [--json] [--allow-fail]` | Run full Stages 1–8; exits non-zero if quality gates fail |
| `webrag eval` | `--out <dir> --eval <path> [--mode hybrid\|dense\|bm25]` | Re-score a built artifact on a new held-out eval set |
| `webrag query` | `--out <dir> "<text>" [--mode auto\|hybrid\|dense\|bm25] [--json]` | Run a local test query and inspect decision/score/margin |
| `webrag agent-init` | `--dest <.webrag-agent> [--json]` | Copy portable `SKILL.md`, `AGENTS.md`, `prompts/`, and `schemas/` into any repo |

### Build Outputs

| File | Deploy to Public Host? | Purpose |
|---|---|---|
| `manifest.json` | **Yes** (`max-age=300`) | Records, BM25 index, classifier head, calibration params, hashes |
| `model-*.wrm` | **Yes** (`immutable`) | Compact quantized static embedding model |
| `vectors-*.wri` | **Yes** (`immutable`) | Compact L2-normalized multi-paraphrase index vectors |
| `webrag-report.md` / `.json` | Optional (CI artifact) | Human- & machine-readable Model Card + gate audit |
| `records.json` | No (build/agent artifact) | Inspectable IR for curating `overrides.json` |
| `dataset.jsonl` | No (training export) | Instruction-tuned JSONL for future Tier 2b/3 distillation/LoRA |

---

## 5. `<webrag-widget>` API Reference

### Attributes
| Attribute | Default | Values / Notes |
|---|---|---|
| `base-url` | `"/webrag"` | Directory serving `manifest.json`, `.wrm`, `.wri` |
| `title` | `"Ask locally"` | Header title and hover tooltip |
| `placeholder` | `"Ask a question…"` | Input placeholder and `aria-label` |
| `greeting` | built-in | Welcome message shown on reset/open |
| `avatar` | `"bot"` | `"bot"`, `"orb"`, `"spark"` |
| `avatar-url` | unset | Custom `https://` or relative image URL |
| `launcher` | `"icon"` | `"icon"` (tooltip on hover) or `"pill"` (always visible label) |
| `suggestions` | `[]` | JSON array of starter prompt chip strings |
| `theme` | auto | Force `"dark"` or `"light"`; otherwise tracks `<html data-theme>` and OS preference |

### CSS Custom Properties
```css
webrag-widget {
  --wr-accent: #4f46e5;
  --wr-accent2: #ff7a59;
  --wr-card: #1c1915;
  --wr-ink: #f5f1ea;
  --wr-muted: #a39c90;
  --wr-line: #2a2620;
  --wr-font: 'Inter', system-ui, sans-serif;
}
```
*(In light mode, the widget automatically darkens `--wr-accent2` to `#c2410c` for WCAG AA contrast.)*

### Events & Methods
- **`webrag:navigate`** (`CustomEvent<{ anchor: string; recordId: string }>`, bubbles + composed) — emitted when a user clicks `Jump to #<anchor>`; drawer auto-closes while preserving chat history.
- **`el.toggle(force?: boolean)`**, **`el.setSuggestions(items: string[])`**, **`el.getProgress(): number`**.

---

## 6. Hosting, Caching & Storage FAQ

### Firebase Hosting (`firebase.json`)
```json
{
  "hosting": {
    "public": "dist",
    "rewrites": [{ "source": "**", "destination": "/index.html" }],
    "headers": [
      {
        "source": "/webrag/*.@(wrm|wri)",
        "headers": [
          { "key": "Content-Type", "value": "application/octet-stream" },
          { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
        ]
      },
      {
        "source": "/webrag/manifest.json",
        "headers": [{ "key": "Cache-Control", "value": "public, max-age=300" }]
      }
    ]
  }
}
```
No `COOP`/`COEP` headers are required because `@webrag/runtime-static` uses zero WASM threads.

### Why Cache API / IndexedDB instead of `window.localStorage`?
- `window.localStorage` is capped at **~5 MB per origin** (UTF-16 strings — only ~1.88 MB raw binary after base64), synchronous, and shared with host site keys.
- `Cache API` / `IndexedDB` store raw binary buffers asynchronously with up to **60% of disk per origin** in Chrome (~5% in Incognito). `webrag` still enforces a **≤ 10 MB total product budget** so first-visit downloads stay fast and mobile-safe.

---

## 7. Using `@webrag/agent-kit` with AI Harnesses

Scaffold the portable skill kit into your repo:

```bash
npx webrag agent-init --dest .webrag-agent
```

Any harness (Claude Code, Antigravity, Cursor, Codex, etc.) can read `.webrag-agent/SKILL.md` and drive:
1. `webrag inspect --config webrag.config.json --json`
2. Curate `overrides.json` (validated by `schemas/records.schema.json`)
3. Author leak-free `eval-set.json` with ≥ 20% OOD negatives (validated by `schemas/eval-set.schema.json`)
4. Run `webrag build --config webrag.config.json --json` and iterate on `eval.test.hybrid.failures` until `gates.passed === true`.

---

## 8. Troubleshooting Playbook

| Symptom | Fix |
|---|---|
| `SPA shell` warning on `index.html` | Add your app's JS/JSON data module (e.g., `src/content.js`) or pre-rendered HTML snapshot as a source. |
| Scanned PDF warning (`< 40 chars/page`) | Run OCR on the PDF before passing to `webrag build`. |
| `Expected binary asset... received text/html` | Hosting SPA rewrite intercepted `/webrag/*`; verify files exist in `public/webrag/` / `dist/webrag/`. |
| Cross-split leakage warnings | Rephrase eval queries so they don't copy indexed `question`/`paraphrase` text verbatim. |
| High OOD false accepts | Add harder near-domain unanswerable queries (`expectedId: null`) to the `val` split and rebuild so calibration tightens `threshold`. |
| `piiFlagCount > 0` | Review flagged block IDs in `webrag-report.md` and redact keys/SSNs/private emails via `overrides.json` before deploying publicly. |
| Node 20 `unpdf` error | Keep `unpdf` pinned to `1.4.0` (1.9.x requires Node ≥ 22). |
