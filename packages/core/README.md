# `@webrag/core`

Zero-dependency universal (Node + Browser) retrieval engine for [`webrag`](https://github.com/hrushiph/webrag):
- BM25+ lexical search with character 3-gram typo recovery
- `.wri` binary vector pack/unpack (`fp32`, `fp16`, per-row `int8`)
- Pure-TS Tier 2a multinomial logistic intent classifier head
- Calibrated margin-gated hybrid fusion (`answered` / `ambiguous` / `fallback`)
- Resilient `Cache API` → `IndexedDB` → in-memory store with SHA-256 verification and payload-prefix HTML rewrite guard
- Progressive `WebRagClient` (instant BM25 → lazy semantic upgrade)

Docs: https://hrushiph.github.io/webrag | License: MIT
