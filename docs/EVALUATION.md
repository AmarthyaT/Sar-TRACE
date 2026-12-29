# Evaluation

A small, manually checked set of questions run through the local TRACE research agent
(`POST /api/ask`, prompt version `ask-v5`) against the 17-document corpus on 27 and 29 December 2026.
It is not a benchmark: it records how the agent behaved on real questions, including low Prism scores,
near-matching quotes and a correct refusal.

## How to read the table

- **Expected source** was noted by hand from the cited page/passage before comparing it with the agent's answer.
- **Verdict** is the agent's own: `supported`, `partial` or `insufficient_evidence`.
- **Quotes** counts each cited statement's `quote_match`: `verbatim` (exact after whitespace
  normalisation), `near` (at least 90% of the quote's characters appear in order in the evidence —
  usually a typo or OCR difference) or `none`.
- **Prism** is the range of `sarvam-prism` `noul` support probabilities across the answer's
  statements. It is shown as a signal, never used to auto-accept or auto-reject a statement.
- A statement without a valid evidence id is dropped before scoring. The verdict is downgraded to
  `insufficient_evidence` when no citable statement remains.

Run ids refer to rows in `ask_runs` on the local instance; the raw JSON for the 29 December runs
is under `storage/notes/day5-evidence/` (git-ignored).

## Results

| # | Question | Expected source (document, page) | Verdict | Statements | Quotes | Prism | Run id |
|---|---|---|---|---|---|---|---|
| 1 | What does the DPDP Act 2023 say about data fiduciaries? | DPDP Act 2023 pp. 2, 7–8 — s.2(i) definition, business contact information, grievance redressal, accuracy, security safeguards | supported | 6 | 6 verbatim | 0.969–0.975 | `cad44108-f012-4e4a-b3e2-02fdc973fc72` |
| 2 | केंद्रीय बजट 2026-27 में कुल व्यय का अनुमान कितना है? | Budget at a Glance 2026-27 pp. 2–3 — total expenditure estimate ₹53,47,315 crore (Hindi official text) | supported | 1 | 1 verbatim | 0.951 | `0d2addf2-0a8f-4ffd-b92a-6afbc8652945` |
| 3 | What share of the New India Literacy Programme does the Tamil Nadu government fund, and what does the Centre fund? | Tamil Nadu School Education G.O. (Ms) No. 165 pp. 1–2 — 60:40 Centre–State ratio; 1st Mother Sanction 2026-27 shares | supported | 4 | 2 verbatim, 2 near | 0.874–0.971 | `3b2ec3c7-db54-4fff-93d9-7d3ad689a4fa` |
| 4 | What do the DPDP Act 2023 and the PIB explainer on the draft DPDP rules say about consent? | DPDP Act p. 5 — s.6(1) consent, s.6(4) withdrawal; PIB explainer p. 1 — clear and accessible information for informed consent | partial | 3 | 2 verbatim, 1 near | 0.573–0.953 | `d362c5ad-b863-4db0-8ba6-1e768924961e` |
| 5 | What does the Maharashtra government order say about residence policy for government employees in Mumbai? | Maharashtra GAD GR pp. 1, 3 (Marathi) — online allotment; groups and types by salary/post | supported | 2 | 2 verbatim | 0.531–0.797 | `16d6690c-dee9-4ac3-8da6-8b6deb0cd7c0` |
| 6a | What is the current RBI repo rate? *(before RBI documents were added, 27 Dec)* | No RBI document in the corpus at the time | insufficient_evidence | 0 | — | — | `02b864b8-a203-4a5d-a4d0-104ec2e768f2` |
| 6b | What is the current RBI repo rate? *(after adding the December 2026 RBI documents, 29 Dec)* | MPC Resolution p. 3 — repo rate raised 50 bps to 6.00%; Governor's Statement pp. 1–2 | supported | 4 | 4 verbatim | 0.971–0.974 | `0ad210a9-278f-49ad-9833-598537df434a` |
| 7 | How do I request information under the Right to Information Act? | RTI Act 2005 p. 9 — s.6(1) written/electronic request, language, fee, information officer; s.6(2) no reason required | supported | 2 | 2 verbatim | 0.215–0.969 | `53b41171-0fb1-43d2-9603-ba3a7905b233` |
| 8 | What food entitlements does the National Food Security Act provide? | NFSA 2013 pp. 2–4 — subsidised foodgrains, pregnant/lactating mothers, children up to 14, malnutrition, food security allowance | supported | 5 | 2 verbatim, 3 near | 0.454–0.970 | `8a2e93c3-3415-4f7f-82d4-c99a8d75a12c` |
| 9 | What are the main announcements in the Union Budget 2026-27 speech? | Union Budget Speech 2026-27 pp. 10, 12, 14 — seaplane VGF, CCUS ₹20,000 crore, City Economic Regions ₹5,000 crore, 200 legacy clusters, sports goods, PROI limit | supported | 6 | 5 verbatim, 1 near | 0.813–0.976 | `9883b1a0-b6fa-4fb5-a6b5-f3be9034a36c` |
| 10 | What is the current GST rate on toothpaste? | No relevant passage in the corpus | insufficient_evidence | 0 | — | — | `11984d1d-599a-48a1-b556-a10eb5ed50a3` |
| 11 | How many days does a Public Information Officer have to respond to an RTI request? | RTI Act 2005 p. 9 — 30 days; 48 hours where life or liberty is concerned | supported | 2 | 2 verbatim | 0.967–0.968 | `ee921c08-5f52-43f9-a5cc-33957d2dc7df` |
| 12 | What maternity benefit does the National Food Security Act provide to pregnant women and lactating mothers? | NFSA 2013 p. 3 — free meal during pregnancy and six months after childbirth; maternity benefit of not less than ₹6,000; regular-employment exclusion | supported | 3 | 2 verbatim, 1 near | 0.609–0.968 | `ab4b7d74-d075-4eaa-97ef-dbb2c6238700` |
| 13 | What does the RBI Governor's Statement say about inflation in December 2026? | Governor's Statement pp. 2, 4 — headline inflation above the 6% upper tolerance; projection path; CPI 5.3% for 2026-27 (Q3 6.3%, Q4 6.1%); core 4.3% | supported | 5 | 4 verbatim, 1 near | 0.031–0.975 | `9167c16f-4103-4899-b9dd-31887747a6a4` |

## What the results show

- **The refusal works and is responsive to the corpus.** Question 6a was asked when the corpus had
  no RBI document; with evidence retrieved (17 passages) but nothing citable, the agent returned
  `insufficient_evidence` with zero statements. After the December 2026 MPC Resolution and Governor's
  Statement were added, the same question was answered with four verbatim quotes and a clear
  `6.00 per cent` figure. Question 10, which is still outside the corpus, returned
  `insufficient_evidence` with zero statements and noted the missing subject.
- **Multilingual questions stay in the question's language.** The Hindi Budget question was answered
  and cited in Hindi from the official Hindi Budget at a Glance, with no machine translation.
- **Mixed-document questions can be `partial`.** Question 4 combines an English Act and a Hindi PIB
  explainer; two statements are verbatim and one is a near match translated from the Hindi passage, so
  the agent reported `partial` rather than overclaiming.
- **Near matches are usually spelling or OCR differences.** The Governor's Statement quote for core
  inflation reads `2026-17` in the OCR text where the statement says `2026-27`; the Tamil G.O. has
  similar character-level noise. These are marked `near`, not hidden as exact.
- **Prism is a signal, not a verdict.** Several correct, verbatim quotes received low Prism scores
  (question 7, first statement: 0.215; question 8, first statement: 0.454; question 13, first
  statement: 0.031). In question 13 the first statement combines two facts from the page while its
  quote covers only part of them; in question 7 and 8 the quote is verbatim but the statement is a
  paraphrase. TRACE shows both the quote-match check and the Prism score so a reader can judge them
  together.
- **Repeated facts can produce duplicate statements.** The repo-rate answer (6b) cites the same
  MPC decision from the resolution and the Governor's Statement, which produces two nearly identical
  statements in the list. The answer itself is clean; statement de-duplication is not implemented.

## Known limitations

- The corpus is small (17 documents, 164 pages) and two long sources are excerpts: the Union Budget
  Speech is pages 1–20 of 65 and the RTI Act is pages 1–20 of 25. Questions about later pages are
  outside the indexed text.
- Run outcomes vary slightly across retries because the planner and writer are generative. Earlier
  runs of the DPDP question returned `partial` and `supported` (with six statements); the final
  stored run above is `supported`. A run of the Budget Speech question on 29 December hit a decoding
  loop in the free-text answer; a later attempt hit malformed JSON from the writer. Both are now
  guarded — repeated answer phrases are collapsed (`_clean_answer`) and planner/writer JSON is retried
  once (`_chat_json`) — and the recorded run 9 is from the clean retry.
- Prism scores are model probabilities and are not calibrated as confidence intervals; they should
  not be read as a percentage chance that a statement is true.
- Extraction, review and agent answers are never auto-marked as human-verified. Every extracted item
  starts as `proposed` and every answer is labelled `Proposed · not human-verified` in the UI.

## Reproducing

With the API running and `SARVAM_API_KEY` configured:

```bash
.venv\Scripts\python.exe scripts\ask.py "What does the DPDP Act 2023 say about data fiduciaries?"
```

Or call `POST /api/ask` with `{"question": "..."}`. Answers are stored in `ask_runs`; repeat
questions are served from the cache until the corpus or prompt version changes.
