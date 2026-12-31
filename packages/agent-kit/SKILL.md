---
name: webrag-builder
description: Curate source PDFs, HTML, Markdown, and app data modules into a verified, <= 10 MB, zero-server-cost webrag retrieval package with strict split hygiene, grounded citations, and automated quality gates.
---

# webrag Builder Skill

Use this workflow whenever a user wants to build, enrich, audit, or ship a `webrag` browser-local FAQ/RAG assistant.

## Golden Rules

1. **Runtime stays 100% deterministic.** Your job is build-time curation and quality assurance — never add runtime LLM calls or bypass quality gates.
2. **Never invent facts.** Every `answer` must come directly from an extracted source block and keep its `sourceRef` (`page`, `section`, `anchor`, or `quote`).
3. **Label provenance honestly.** Mark records and eval items with `origin`: `"extracted"`, `"heuristic"`, `"synthetic_agent"`, or `"human_verified"`.
4. **Prevent data leakage.** Never copy an indexed `question` or `paraphrase` verbatim into the `val` or `test` eval splits.
5. **Always include out-of-domain (OOD) negatives.** At least 15–25% of eval queries should have `expectedId: null` so the threshold calibrator learns when to abstain.
6. **Check PII flags.** Review every block flagged by `webrag inspect --json` before deploying publicly in a browser bundle.

## Standard Workflow

1. **Inspect raw sources**
   ```bash
   npx webrag inspect --config webrag.config.json --json
   ```
   Check for:
   - Scanned/image-only PDF warnings
   - SPA HTML shells with too little extracted text (add the app's data module or pre-rendered HTML snapshot)
   - PII/secret flags (`openai_or_api_key`, `email_address`, `phone_number`, `ssn_pattern`)
   - Duplicate/boilerplate drops

2. **Curate records (`overrides.json`)**
   Follow `prompts/curate-corpus.md`, `prompts/classify-and-tag.md`, and `prompts/generate-paraphrases.md`. Validate against `schemas/records.schema.json`.
   - Fix unclear PDF headings into natural questions.
   - Add 3–6 diverse user paraphrases per record (casual, recruiter/buyer phrasing, abbreviations).
   - Keep `recordClass` accurate (`faq_qa`, `policy`, `procedure`, `definition`, `spec_table`, `bio_or_fact`, `event_talk`, `project`, `contact`).

3. **Author leak-free eval & negative set (`eval-set.json`)**
   Follow `prompts/build-eval-and-negatives.md`. Validate against `schemas/eval-set.schema.json`.
   - Split cleanly between `val` (calibration only) and `test` (final held-out reporting).
   - Include `paraphrase`, `typo`, `exact_entity`, `ambiguous`, and `ood_negative` (`expectedId: null`) queries.

4. **Build & verify gates**
   ```bash
   npx webrag build --config webrag.config.json --json
   ```
   Confirm `gates.passed === true` (raw total size <= 10 MB, Recall@3, Precision@threshold, OOD False-Accept Rate).

5. **Audit failures (if any gate fails)**
   Follow `prompts/audit-failures.md` using `webrag-report.json`. Re-run `webrag build --json` until clean.
