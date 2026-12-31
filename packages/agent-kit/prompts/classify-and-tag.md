# Prompt: Classify & Tag Records

Review each active record in `records.json` and assign:
- `recordClass`: one of `faq_qa`, `policy`, `procedure`, `definition`, `spec_table`, `bio_or_fact`, `event_talk`, `project`, `contact`, `boilerplate_drop`.
- `topic`: a concise domain cluster label (keep to 5–10 total topics so the Tier 2a intent classifier head has strong class balance).
- `entities`: exact product names, acronyms, technologies, venues, and metrics that users are likely to type verbatim.
- `qualityScore`: `0.0–1.0` based on completeness and self-containedness.
