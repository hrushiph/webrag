# Prompt: Curate Corpus (`overrides.json`)

Given `records.json` produced by `webrag inspect` or `webrag build`:
1. Drop remaining boilerplate, table headers, navigation fragments, or redundant chunks by setting `"dropped": true` and `"dropReason"`.
2. Rewrite raw PDF heading titles into clear, human-friendly questions.
3. Preserve factual fidelity: do not add facts absent from `answer` / `sourceRef.quote`.
4. Mark every edited entry `"origin": "synthetic_agent"`.
5. Output valid JSON matching `schemas/records.schema.json`.
