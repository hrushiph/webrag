# Prompt: Build Golden Eval Set & Hard Negatives (`eval-set.json`)

Create a balanced, **leak-free** evaluation set matching `schemas/eval-set.schema.json`:
- **Never copy** any indexed `question` or `paraphrase` verbatim.
- Split 50/50 into `"split": "val"` (used for threshold calibration) and `"split": "test"` (held-out final reporting).
- Cover four in-domain buckets: `paraphrase`, `exact_entity`, `typo`, and `easy`.
- Include **at least 20% out-of-domain negatives** (`expectedId: null`, `difficulty: "ood_negative"`), mixing unrelated everyday queries AND tricky near-domain unanswerable questions (e.g., asking for pricing/features not present in the source doc!).
- Set `"origin": "synthetic_agent"`.
