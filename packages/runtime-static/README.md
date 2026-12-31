# `@webrag/runtime-static`

Zero-WASM, pure-TypeScript static embedding runtime for [`webrag`](https://github.com/hrushiph/webrag):
- `WordPieceTokenizer` (matches Hugging Face `BertNormalizer` + `BertPreTokenizer` + WordPiece)
- Pure-JS `.safetensors` parser (zero Python required)
- `StaticEmbeddingModel` supporting Model2Vec checkpoints (`potion-base-2M`, `potion-base-8M`)
- Corpus-aware vocabulary pruning and per-row symmetric `int8` quantization (`0.999990` cosine parity vs `fp32`)
- Compact `.wrm` binary pack/unpack (runs identically in Node & Browser)

Docs: https://hrushiph.github.io/webrag | License: MIT
