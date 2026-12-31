# Prompt: Audit Failures & Close Quality Gates

Given `webrag-report.json` (`eval.test.hybrid.failures`):
- **`wrong_match`**: Add distinguishing entities/paraphrases to the expected record, or split overly broad chunks.
- **`false_abstain`**: Add natural paraphrases matching how users actually ask for that topic (do not just copy the failing eval query!).
- **`missed_abstain`**: If OOD negatives are scoring too high, check for overly generic high-IDF words in `answer`, raise quality gate strictness, or add harder `ood_negative` items to `val` so calibration tightens the threshold.
- Re-run `npx webrag build --config webrag.config.json --json` and verify `gates.passed === true`.
