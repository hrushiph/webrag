# webrag: Sub-10 MB Zero-Backend Retrieval-Augmented Question Answering via Quantized Static Embeddings, Calibrated Hybrid Gating, and Build-Time Agentic Curation

**Author:** Hrushikesh Pokala (`hrushiph`)  
**Version:** 0.1.0 | **Date:** December 30, 2026 | **License:** MIT  
**Repository:** https://github.com/hrushiph/webrag  
**Reference Deployment:** https://hrushiph.web.app

---

## Abstract

Embedding intelligent question answering into static websites, documentation portals, and developer portfolios typically forces an unacceptable tradeoff: either pay recurring server and LLM API costs while sending visitor queries off-device, or ship 33–2,000+ MB of neural weights and WebAssembly runtimes to the browser. We present **webrag**, an open-source, modular TypeScript npm ecosystem (`@webrag/*`) that reduces the entire runtime footprint to **0.80–3.23 MB raw (0.66–2.71 MB Brotli)** with a **40.98 KB minified standalone Shadow DOM widget**, zero WebAssembly, zero COOP/COEP headers, and zero per-query server calls.

Beyond runtime compression, **webrag** encodes standard machine-learning and retrieval engineering ("ML/RAG 101") practices directly into an automated build-time pipeline: multi-source ingestion (PDF, HTML with JSON-LD `FAQPage` and SPA-shell detection, JS data modules, Markdown, JSON), normalization and PII/secret scanning, block classification and quality scoring, overlap-controlled chunking, split-leakage auditing, vocab-pruned per-row symmetric `int8` quantization of Model2Vec static embeddings (`potion-base-2M` / `potion-base-8M`), BM25+ lexical scoring with character 3-gram typo recovery, an optional in-Node multinomial logistic intent classifier head, validation-only threshold and margin calibration, and automated Model Card quality gates. We further introduce `@webrag/agent-kit`, a portable set of harness-agnostic `SKILL.md`, `AGENTS.md`, task prompts, and JSON Schemas that keep authoring agentic at build time while preserving a strictly deterministic runtime.

On two real-world corpora—a structured developer portfolio (`Portfolio/src/content.js`, 31 records) and a 4-page technical PDF specification (`SLM_FAQ_Plugin_Implementation_Plan.pdf`, 23 records)—with zero cross-split leakage, **webrag** achieves **0.999990 cosine parity** between `fp32` and unpacked `int8` embeddings, **90.0–100.0% Recall@3**, **88.9–100.0% Precision@Threshold**, and **0.0% out-of-domain (OOD) false-accept rate**. On the portfolio benchmark, calibrated hybrid fusion reduces OOD false accepts from **25.0% (BM25-only) to 0.0%**; on the PDF specification, it reduces OOD false accepts from **33.3% (dense-only) to 0.0%**. In live Chrome verification on Firebase Hosting, cold load fetches only the 84 KB manifest; the 3.15 MB model and vector assets lazy-load only on widget open and answer queries in **1.6–6.4 ms**.

---

## 1. Introduction & Problem Formulation

Modern websites frequently need fast, grounded answering over small-to-medium curated corpora (20–1,000 entries): product FAQs, documentation sections, technical PDFs, policy handbooks, and personal portfolios. Existing approaches fail under at least one of four production constraints:

1. **Zero per-query cost & strict privacy:** Cloud RAG APIs bill per token/query, require secret-key proxying, introduce rate-limit exposure on public sites, and transmit visitor intent to third parties.
2. **Acceptable first-visit payload (≤ 10 MB total):** Full generative SLMs (even 0.5B–1.5B quantized) require **200–1,500+ MB**. Even compact neural sentence-transformers such as `all-MiniLM-L6-v2` (int8 ONNX, **~22–23 MB raw**, ~17–20 MB compressed) plus `onnxruntime-web` WASM (**~10–15 MB raw** CPU; **~18.6–20+ MB raw** WebGPU `.jsep.wasm`) reach **~33–43+ MB raw**, exceeding a 10 MB product budget by 3–4×.
3. **Zero host-header friction:** Multi-threaded ONNX WASM (`ort-wasm-simd-threaded.wasm`) depends on `SharedArrayBuffer`, which requires `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Static hosts and customer sites embedding third-party widgets rarely configure these headers because they break cross-origin analytics, embeds, and media.
4. **Correct browser storage selection:** Developers often conflate browser "local storage" with `window.localStorage`. In Chrome, `window.localStorage` is synchronous, main-thread blocking, and capped at **~5 MB per origin** in UTF-16 code units (~2.5M ASCII chars; base64-encoding binary weights cuts usable raw binary capacity to **~1.88 MB**). Chrome Extensions expose `chrome.storage.local` (10 MB default since Chrome 114, liftable via `unlimitedStorage`). For web pages, raw binary model assets belong in the unified **Cache API / IndexedDB / OPFS** pool (up to 60% of disk per origin in Chrome; ~5% in Incognito), keeping **10 MB** as a disciplined *product download budget* rather than a storage-API ceiling.

**Core Design Thesis.** For small curated corpora, *retrieval and grounded routing*—not free-form generation—is the correct problem formulation. Actual answers are verbatim or curated source text with explicit citations; the on-device model only routes queries and decides when to abstain. Combining Model2Vec static embeddings (pure lookup table + mean pooling in ~15 KB of TypeScript) with BM25+ lexical scoring, typo recovery, margin-gated calibration, and an automated ML/RAG 101 build pipeline satisfies all four constraints simultaneously.

---

## 2. Related Work & Competitive Landscape

We surveyed open-source libraries, browser AI runtimes, and hosted documentation assistants available in the JavaScript/Web ecosystem:

| Product / Library | License / Cost | Typical Payload | Semantic Vectors? | Zero Backend? | ML/RAG 101 Pipeline? | Agent-Kit / Harness? | Drop-in Widget? |
|---|---|---|---|---|---|---|---|
| **webrag** | MIT (Free) | **0.80–3.23 MB raw** (+41 KB widget) | Yes (Model2Vec TS, 0 WASM) | **Yes** | **Yes** (PDF/HTML/JS/MD/JSON, PII, eval, gates, Model Card) | **Yes** (`SKILL.md`, schemas, prompts) | **Yes** (Shadow DOM bot icon) |
| **mini-semantic-search** (`model2vec-js`) | MIT (Free) | ~2.2 MB bundled | Yes (Model2Vec TS, 0 WASM) | Yes | No (runtime search library) | No | No |
| **Pagefind** | MIT (Free) | ~30–100 KB chunked JS | No (keyword only) | Yes | Partial (HTML post-build) | No | Search bar UI |
| **MiniSearch** | MIT (Free) | ~3–5 KB gzip | No (keyword + fuzzy) | Yes | No | No | No |
| **Orama** (`@orama/orama`) | Apache-2.0 (Cloud paid) | ~23.8 KB gzip core (+plugin) | Yes (via plugin / BYO) | Core yes | No | No | Cloud / separate |
| **Voy** (`voy-search`) | MIT (Free) | ~75 KB gzip WASM | Index only (BYO embedder) | Yes | No | No | No |
| **`@huggingface/transformers`** | Apache-2.0 (Free) | ~33–43+ MB raw (MiniLM+ORT) | Yes (neural ONNX) | Yes | No (runtime primitive) | No | No |
| **`@mlc-ai/web-llm` / `wllama`** | Apache-2.0 / MIT (Free) | 200 MB–2+ GB | Full generative LLM | Yes (WebGPU heavy) | No | No | No |
| **DocsGPT** | MIT (Cloud/Ent paid) | Server + Docker/DB | Yes (LLM backend) | No | Partial (doc ingestion) | No | Yes |
| **Inkeep** | Fair-code / Ent paid | Server / SaaS | Yes (managed RAG) | No | Managed SaaS | No | Yes |
| **kapa.ai** | Proprietary (OSS grant ≤10k q/mo) | SaaS | Yes (managed RAG) | No | Managed SaaS | No | Yes |
| **Algolia DocSearch** | Proprietary (free for OSS) | Tiny client + SaaS | Keyword / paid AI | No | Crawler SaaS | No | Yes |

### Key Differentiation

The closest runtime sibling is **`mini-semantic-search`** (`ShakirasHips/model2vec-js`), which likewise compiles Model2Vec static embeddings to pure TypeScript (~2.2 MB, MIT). **webrag** validates the same runtime hypothesis while targeting a broader, end-to-end **product-buyer** problem:

1. **Multi-source ingestion + data hygiene** (PDF page tracking, HTML JSON-LD `FAQPage`, SPA-shell warnings, JS module adapters, de-hyphenation, repeating PDF line removal, Jaccard dedup, PII/secret scanning).
2. **Evaluation-driven safety gates** (leak-free `val`/`test`/OOD splits, Expected Calibration Error, margin-gated abstention, CI-blocking Model Card).
3. **Configurable footprint scaling** (0.80 MB `potion-2M` pruned through 3.23 MB `potion-8M` pruned, plus optional Tier 2a intent classifier head).
4. **Portable agentic authoring (`@webrag/agent-kit`)** separating build-time AI curation from deterministic runtime execution.
5. **Drop-in companion widget (`<webrag-widget>`)** with Shadow DOM isolation, animated assistant icon, progress ring, starter chips, and dark/light sync.

---

## 3. System Architecture

```mermaid
flowchart LR
    A["Sources: PDF, HTML, JS, MD, JSON"] --> B["1. Ingest (page refs, JSON-LD, SPA check)"]
    B --> C["2. Clean (NFKC, de-hyphenate, dedup, PII scan)"]
    C --> D["3. Classify & Score (class, topic, entities)"]
    D --> E["4. Transform (chunk w/ overlap, paraphrases, SFT JSONL)"]
    E --> F["5. Split Hygiene (val/test/OOD + leakage audit)"]
    F --> G["6. Index & Train (BM25+, Model2Vec, Tier 2a head)"]
    G --> H["7. Prune & Quantize (.wrm + .wri, SHA-256)"]
    H --> I["8. Calibrate & Gate (Model Card + CI pass/fail)"]
    I --> J["9. Browser Runtime (BM25 instant -> lazy Cache API)"]
    K["@webrag/agent-kit (SKILL.md, prompts, schemas)"] -. "Build-time curation only" .-> E
    K -. "Leak-free eval & OOD authoring" .-> F
```

### Binary Artifact Formats

To avoid JSON float-array bloat and enable zero-copy typed-array reads, **webrag** defines two compact little-endian binary formats:

- **`.wrm` (WebRag Model):** `[magic 'WRGM' u32][version u16][quant u16][vocabSize u32][dims u32][headerLen u32][UTF-8 compact vocab JSON][0..3 pad bytes][embedding payload]`. For `int8`, the payload stores `vocabSize × float32` per-row scale factors followed by `vocabSize × dims` signed `int8` values. Stripping Hugging Face `tokenizer.json` metadata shrinks the vocabulary header from ~684 KB to compact token arrays.
- **`.wri` (WebRag Index):** `[magic 'WRGI' u32][version u16][quant u16][entryCount u32][dims u32][vector payload]`. Each active record stores multiple L2-normalized entries (`question`, `title_body`, and each `paraphrase`) for **max-similarity pooling** per record ID at query time.

---

## 4. Methodology: Standard ML/RAG 101 Procedures

### 4.1 Multi-Source Ingestion
Every source normalizes into a canonical `RawDocument`:
- **PDF (`unpdf` 1.4.0, Node 20+):** Page-by-page extraction preserving 1-indexed `page` citations; detects scanned/image-only PDFs via text-density warning (< 40 chars/page); strict numbered heading heuristic (`1. ...`, `M1 — ...`) prevents mid-sentence PDF line wraps from splitting headings erroneously.
- **HTML (`cheerio`):** Extracts structured `<script type="application/ld+json">` `FAQPage` entities and `<meta name="description">`, strips boilerplate (`script`, `style`, `svg`, `nav`, `footer`, `aria-hidden`), tracks `section[id]` anchors, and emits an **SPA-shell warning** when extracted text is < 400 characters (guiding buyers to add their app's data module or pre-rendered DOM).
- **JS Data Modules / Markdown / JSON:** Directly imports structured app data (e.g., `Portfolio/src/content.js` via `adapter: "portfolio"` or generic object/array extraction), heading-aware Markdown, or FAQ JSON schemas.

### 4.2 Cleaning, Hygiene & PII Scanning
1. Unicode **NFKC** normalization and soft-hyphen removal (`\u00ad`).
2. Cross-line **de-hyphenation** (`embed-\nding` → `embedding`).
3. **Repeating PDF line removal** (lines appearing across ≥ 3 blocks of the same PDF).
4. Exact **FNV-1a** deduplication and **near-duplicate** removal via 3-word shingle Jaccard similarity ≥ 0.88.
5. Lightweight **English language gate** (drops non-English blocks for the English-scoped v1 model).
6. **PII / secret scanner** flagging OpenAI/API keys (`sk-...`), GitHub tokens (`ghp_...`), Google API keys (`AIza...`), AWS keys (`AKIA...`), SSNs, email addresses, and phone numbers prior to publishing public browser bundles.

### 4.3 Classification, Quality Scoring & Transformation
Each cleaned block is classified into one of 10 structural/semantic classes (`faq_qa`, `policy`, `procedure`, `definition`, `spec_table`, `bio_or_fact`, `event_talk`, `project`, `contact`, `boilerplate_drop`), assigned a `topic`, extracted `entities` (word-boundary matched to avoid substring errors such as `mb` inside `member`), and scored on `[0, 1]` using length, entity density, heading structure, punctuation, and alphanumeric ratio. Blocks below `0.35` or matching boilerplate patterns are dropped. Surviving text is chunked with configurable window/overlap (default 130 words, 24-word overlap), mapped to canonical `ClassifiedRecord` entries with provenance (`origin`, `sourceRef`), and additionally exported to `dataset.jsonl` for future SFT/distillation workflows.

### 4.4 Split Hygiene & Leakage Detection
Evaluations separate the indexed corpus from **validation** (`val`, used exclusively for calibration) and held-out **test** (`test`, used exclusively for reporting). Out-of-domain negative queries carry `expectedId: null`. An automated **leakage auditor** normalizes every in-domain eval query and flags verbatim matches against any indexed `question` or `paraphrase`.

### 4.5 Model2Vec Static Embeddings, Vocab Pruning & `int8` Quantization
We load MIT-licensed Model2Vec checkpoints (`minishlab/potion-base-2M`: 29,528 × 64 `F32`, 7.56 MB; `minishlab/potion-base-8M`: 29,528 × 256 `F32`, 30.24 MB) directly from `.safetensors` in pure TypeScript—zero Python required. A pure-TS `WordPieceTokenizer` implements `BertNormalizer` (lowercase, NFD accent stripping, control-char cleanup), `BertPreTokenizer`, and greedy longest-match WordPiece with `##` subwords. For input token IDs $T$ (excluding special tokens and `[UNK]`):

$$e(x) = \frac{\sum_{t \in T} W_t}{\left\| \sum_{t \in T} W_t \right\|_2}$$

**Vocabulary pruning** retains special tokens, short tokens (length ≤ 2), high-frequency base tokens up to budget $K$ (e.g., 10,000 or 12,000), plus **100% of tokens appearing in the target corpus**.

**Per-row symmetric `int8` quantization** maps each embedding row $w \in \mathbb{R}^d$ to:

$$s = \frac{\max_i |w_i|}{127}, \qquad q_i = \operatorname{clip}\!\left(\operatorname{round}\!\left(\frac{w_i}{s}\right), -127, 127\right), \qquad \hat{w}_i = q_i \cdot s$$

This reduces weights by **~4×** (minus 4 bytes/row scale overhead) while preserving > 0.9999 cosine fidelity.

### 4.6 BM25+ Lexical Retrieval & Typo Recovery
Dense static embeddings can miss exact product codes, proper nouns, and acronyms; conversely, lexical matching misses synonyms. We pair dense scoring with **BM25+** ($k_1 = 1.4, b = 0.65, \delta = 0.5$) with 2× boost weights on `title`, `question`, `paraphrases`, and `entities`. Out-of-vocabulary query tokens of length ≥ 4 trigger character 3-gram Jaccard fuzzy recovery against corpus vocabulary (threshold ≥ 0.45, penalty ×0.75). Raw scores are normalized by a query-length theoretical ceiling onto `[0, 1]` so thresholds stay comparable across query lengths.

### 4.7 Tier 2a Intent Classifier Head
When ≥ 2 record classes each contain ≥ 2 training entries, **webrag** trains a regularized multinomial logistic regression head in pure TypeScript over frozen embeddings using full-batch gradient descent (120 epochs, L2 decay $\lambda = 0.015$, decaying learning rate):

$$P(c \mid x) = \frac{\exp\!\left((w_c^\top e(x) + b_c)/\tau\right)}{\sum_{c'} \exp\!\left((w_{c'}^\top e(x) + b_{c'})/\tau\right)}$$

Adding only a few kilobytes to `manifest.json`, the head executes in < 0.1 ms in the browser and optionally contributes a small `intentWeight` boost during fusion.

### 4.8 Hybrid Fusion, Margin Gating & `val`-Only Calibration
For each record $r$, max-similarity pooling selects $d_r = \max_{j \in E(r)} \langle e(q), \hat{v}_j \rangle$. Hybrid fusion combines normalized scores with a small agreement synergy bonus when both dense and lexical signals agree:

$$S(q, r) = \min\!\left(1,\ \frac{w_d \max(0, d_r) + w_b b_r + w_i p_r}{w_d + w_b + w_i} + \mathbf{1}[d_r \ge 0.45 \wedge b_r \ge 0.35]\cdot 0.04 \min(d_r, b_r)\right)$$

Let $S_{(1)}, S_{(2)}$ be the top two scores and $m = S_{(1)} - S_{(2)}$. Decision gating emits:
- **`answered`** if $S_{(1)} \ge \theta$ and either $S_{(2)} < 0.92\theta$ or $m \ge \Delta$;
- **`ambiguous`** if tied near threshold (prompts *"Did you mean…?"* chips);
- **`fallback`** otherwise (honest abstention).

Parameters $(w_d, w_b, w_i, \theta, \Delta)$ are selected strictly on `val` via grid search maximizing:

$$J = 1.1 \cdot \text{Precision@}\theta + 0.9 \cdot \text{Coverage} - 2.5 \cdot \text{OOD-FAR} - 0.05 \cdot \text{AmbiguousRate}$$

Expected Calibration Error (ECE) is computed over 10 equal-width confidence bins. Builds fail CI if any quality gate (total raw size ≤ 10 MB, Recall@3, Precision@Threshold, or OOD False-Accept Rate) is violated.

### 4.9 Build-Time Agentic Curation (`@webrag/agent-kit`)
Pure deterministic heuristics provide a zero-API-key baseline, but AI coding harnesses already used by buyers can dramatically enrich paraphrase coverage, taxonomy, and adversarial OOD eval sets. `@webrag/agent-kit` packages portable `SKILL.md`, `AGENTS.md`, JSON Schema Draft-2020-12 validators, and 5 focused prompts (`curate-corpus`, `classify-and-tag`, `generate-paraphrases`, `build-eval-and-negatives`, `audit-failures`). Every agent edit is tagged `origin: "synthetic_agent"`, grounded in `sourceRef.quote`, and verified deterministically by `webrag build --json`. **The runtime remains 100% non-agentic and deterministic.**

---

## 5. Browser Runtime & Widget Design

- **Progressive zero-wait loading:** `manifest.json` (~62–84 KB raw, ~16–19 KB gzip) loads on mount so instant BM25+ answers work immediately. Binary `.wrm` and `.wri` assets lazy-load only when the user opens or focuses the widget.
- **Resilient storage stack:** `Cache API` (primary, zero base64 overhead, streaming progress events) → `IndexedDB` (fallback) → in-memory `Map` (graceful `QuotaExceededError` / Incognito degradation). Requests `navigator.storage.persist()` opportunistically, validates **SHA-256** integrity digests, and rejects `content-type: text/html` responses to prevent silent corruption behind SPA rewrites (e.g., Firebase Hosting `"**" → "/index.html"`).
- **Shadow DOM Web Component (`<webrag-widget>`):** Zero global CSS bleed, automatic light/dark `data-theme` sync (WCAG AA darkened coral `#c2410c` in light mode), animated SVG companion launcher (`bot` / `orb` / `spark` / `avatar-url`) with circular download progress ring, `data-lenis-prevent` for smooth-scroll hosts, `id`/`name`/`aria-label` accessibility, safe DOM-only rendering (no untrusted `innerHTML`), URL-scheme validation (`https:`, `http:`, `/`, `#` only), and `webrag:navigate` custom events for smooth anchor scrolling (auto-closing the drawer on jump).

---

## 6. Experimental Evaluation

### 6.1 Datasets & Setup
- **Portfolio (`Portfolio/src/content.js`):** 31 active records (`bio_or_fact`: 12, `event_talk`: 12, `project`: 6, `contact`: 1); `val`: 17 queries (4 OOD); held-out `test`: 19 queries (15 in-domain, 4 OOD); **0 leakage issues**, **0 PII flags**.
- **PDF Plan (`SLM_FAQ_Plugin_Implementation_Plan.pdf`):** 23 active records (`procedure`: 10, `policy`: 6, `bio_or_fact`: 5, `spec_table`: 2); `val`: 12 queries (3 OOD); held-out `test`: 13 queries (10 in-domain, 3 OOD); **0 leakage issues**, **0 PII flags**.
- Environment: Node `v20.20.2`, macOS, pure TypeScript (no native add-ons, no WASM). Default gates: raw total ≤ 10.00 MB, Recall@3 ≥ 75%, Precision@Threshold ≥ 75%, OOD False-Accept Rate ≤ 15%.

### 6.2 Held-Out `test` Split Benchmarks

| Dataset & Variant | Raw | Gzip | Brotli | Mode | R@1 | R@3 | MRR | Prec@T | Cov | OOD-FA | Node Lat. | Gate |
|---|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|
| Portfolio — BM25-only | 0.06 MB | 0.01 MB | 0.01 MB | bm25 | 86.7% | 100.0% | 0.933 | 86.7% | 86.7% | 25.0% | 0.37 ms | **FAIL** |
| Portfolio — `potion-2M` `fp32` | 7.58 MB | 6.85 MB | 6.76 MB | hybrid | 93.3% | 100.0% | 0.967 | 100.0% | 80.0% | 0.0% | 0.77 ms | PASS |
| Portfolio — `potion-2M` `int8` | 2.27 MB | 1.94 MB | 1.91 MB | hybrid | 93.3% | 100.0% | 0.967 | 100.0% | 80.0% | 0.0% | 0.58 ms | PASS |
| Portfolio — `potion-2M` `int8+prune10k` | **0.83 MB** | **0.68 MB** | **0.67 MB** | hybrid | **93.3%** | **100.0%** | **0.967** | **100.0%** | **80.0%** | **0.0%** | **0.41 ms** | PASS |
| Portfolio — `potion-8M` `int8` | 7.70 MB | 6.62 MB | 6.51 MB | hybrid | 93.3% | 100.0% | 0.967 | 100.0% | 73.3% | 0.0% | 0.62 ms | PASS |
| Portfolio — `potion-8M` `int8+prune12k` | 3.23 MB | 2.76 MB | 2.71 MB | hybrid | 93.3% | 100.0% | 0.967 | 100.0% | 73.3% | 0.0% | 0.52 ms | PASS |
| PDF Plan — BM25-only | 0.05 MB | 0.01 MB | 0.01 MB | bm25 | 80.0% | 80.0% | 0.800 | 88.9% | 80.0% | 0.0% | 0.63 ms | PASS |
| PDF Plan — `potion-2M` `fp32` | 7.55 MB | 6.83 MB | 6.75 MB | hybrid | 80.0% | 90.0% | 0.833 | 80.0% | 80.0% | 0.0% | 0.70 ms | PASS |
| PDF Plan — `potion-2M` `int8` | 2.24 MB | 1.93 MB | 1.91 MB | hybrid | 80.0% | 90.0% | 0.833 | 80.0% | 80.0% | 0.0% | 0.66 ms | PASS |
| PDF Plan — `potion-2M` `int8+prune10k` | **0.80 MB** | **0.67 MB** | **0.66 MB** | hybrid | 80.0% | **90.0%** | **0.833** | 80.0% | 80.0% | 0.0% | 0.67 ms | PASS |
| PDF Plan — `potion-8M` `int8` | 7.67 MB | 6.60 MB | 6.50 MB | hybrid | 80.0% | 90.0% | 0.833 | 88.9% | 80.0% | 0.0% | 0.88 ms | PASS |
| PDF Plan — `potion-8M` `int8+prune12k` | **3.19 MB** | **2.74 MB** | **2.69 MB** | hybrid | 80.0% | **90.0%** | **0.833** | **88.9%** | **80.0%** | **0.0%** | 0.83 ms | PASS |

### 6.3 Ablation & Parity Findings
- **Quantization fidelity:** `fp32` vs unpacked `int8` embedding cosine similarity measured **0.999990** on `potion-base-2M` while cutting raw size from **7.58 MB → 2.27 MB** (and **0.83 MB** with 10k vocab pruning—an **89% reduction** with identical held-out metrics!).
- **Single-mode vs Hybrid ablation (PDF Plan `potion-8M int8+prune12k`):**
  - *BM25-only:* R@1 80.0%, R@3 80.0%, MRR 0.800, Prec@T 88.9%, OOD-FA 0.0%, ECE 0.198.
  - *Dense-only:* R@1 70.0%, R@3 90.0%, MRR 0.783, Prec@T 77.8%, **OOD-FA 33.3%**, ECE 0.169.
  - *Calibrated Hybrid:* R@1 **80.0%**, R@3 **90.0%**, MRR **0.833**, Prec@T **88.9%**, OOD-FA **0.0%**, ECE **0.177**.
- **Tier 2a classifier head:** Trained in pure TypeScript across 4 classes: Portfolio `train=93.0%, val=76.9%`; PDF Plan `train=76.5%, val=55.6%`.
- **Live Browser Validation (Chrome + Firebase Hosting):** Deployed `potion-base-8M int8+prune12k` on `https://hrushiph.web.app`. Initial host JS bundle grew by only **+48 KB raw (~16 KB gzip)** (`293.56 KB` total). Cold load fetched only `/webrag/manifest.json` (`HTTP/2 200`, 86,394 B, `max-age=300`); opening the bot icon fetched `.wrm` (`3,269,880 B`, `immutable`) and `.wri` (`35,636 B`, `immutable`) totaling **3.15 MB** in Cache API. Live queries completed in **1.6 ms** (`GitHub Universe`, score 0.82), **3.3 ms** (`patent`, score 0.67), and **6.4 ms** (OOD abstention), with **0 page JS errors**.

---

## 7. Threats to Validity, Limitations & Future Work

- **Small evaluation sets:** With 12–19 queries per split, grid search can over-tighten or loosen thresholds (`0.60` on Portfolio vs `0.28` on PDF Plan). Production deployments should expand `val`/`test` splits to ≥ 50–100 diverse queries including near-domain unanswerable negatives.
- **No free-form synthesis or negation reasoning:** Static embeddings cannot synthesize across multiple chunks or reliably model complex negation (*"not refundable"*).
- **English-only v1:** Non-English blocks are filtered at Stage 2. Future work supports per-locale model and index packs loaded by `<html lang>`.
- **Tier 2b & Tier 3 roadmap:** Exporting `dataset.jsonl` enables optional Python-based domain distillation (Model2Vec contrastive tuning, keeping artifacts ≤ 8 MB) and opt-in WebGPU generative SLMs (`@webrag/runtime-transformers` / `@mlc-ai/web-llm`) for buyers willing to exceed 10 MB.
- **Operational follow-ups:** Move inference into a Web Worker for corpora > 5,000 entries; upgrade `unpdf` beyond `1.4.0` when Node ≥ 22 becomes the baseline; resolve transitive dev/pipeline `npm audit` findings before public npm publication.

---

## 8. Reproducibility & References

```bash
git clone https://github.com/hrushiph/webrag.git && cd webrag
git checkout feat/initial-webrag
npm install && npm run build && npm test && npm run typecheck
npm run bench
```

- MinishLab, *Model2Vec / Potion Static Embeddings (`potion-base-2M`, `potion-base-8M`)* — MIT License, Hugging Face.
- Robertson & Zaragoza, *The Probabilistic Relevance Framework: BM25 and Beyond*, Foundations and Trends in Information Retrieval (2009).
- Lv & Zhai, *Lower-Bounding Term Frequency Normalization (BM25+)*, CIKM (2011).
- Hugging Face, *Transformers.js (`@huggingface/transformers`)* & Microsoft, *ONNX Runtime Web*.
- `mini-semantic-search` (`ShakirasHips/model2vec-js`), MIT License, npm.
- Orama (`@orama/orama`), Pagefind, MiniSearch, Voy (`voy-search`), WebLLM (`@mlc-ai/web-llm`), DocsGPT, Inkeep, kapa.ai, Algolia DocSearch.
