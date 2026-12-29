# TRACE

Live preview: <https://sar-trace.vercel.app> (read-only snapshot while public contributions and accounts are being finished)

TRACE is a community-built repository of Indian public documents — laws, scheme guidelines, notifications, budget papers and reports. Documents are read with Sarvam AI so you can search them across languages and see exactly which page and passage a result comes from.

See [docs/EVALUATION.md](docs/EVALUATION.md) for a small manually checked evaluation set of research-agent questions with expected sources and observed results.

![TRACE preview home page](docs/screenshots/home.png)

## What it does

- Upload a public PDF, scanned image or text file along with its source URL and licence.
- The pipeline reads the file with Sarvam Document AI (OCR + layout blocks), detects the language of each page, splits the text into chunks and indexes them with embeddings.
- Read any page next to its original. Official bilingual texts are never machine-translated; regional-language pages with no official English edition can be translated on demand with Mayura, next to the extracted original.
- Search the corpus by meaning and open the exact document, page and passage.
- Extract claims, entities and relationships from each page with `sarvam-105b`. Every item keeps the page it came from and the quoted passage it was taken from. `sarvam-prism` scores how well that passage supports the claim.
- Review every extracted item on the document page. A person can **approve** a claim, entity or relationship, **flag** it with a note, or **edit** a claim's text; each action records the reviewer name and time, edits keep the previous text, and a document moves to community verified only when every extracted item is approved. Extraction itself only ever proposes items.
- Browse everything extracted so far as a graph of entities and relationships, with each edge linked back to its document and page. A cross-document view surfaces entities mentioned in more than one document.
- Ask a question in your own words on the **Ask** page. A bounded research agent plans searches and page reads with `sarvam-105b`, answers only from the evidence it collected, cites the document, page and quoted passage for every statement, has `sarvam-prism` score each quote against its statement, and reports **insufficient evidence** when the corpus cannot support an answer. Every tool call is listed in a trace.
- Each processing step — and any failure — is recorded on the document's page.

## Screenshots

| | |
|---|---|
| ![Claims with review controls](docs/screenshots/claims-review.png) | ![Tamil page with on-demand Mayura translation](docs/screenshots/translation.png) |
| Claims start as proposed; approve, flag and edit controls sit on every item. | A Tamil scan with OCR text beside its labelled Mayura translation. |
| ![Cross-document entity graph](docs/screenshots/graph.png) | ![Research agent answer with cited statements](docs/screenshots/ask.png) |
| Cross-document view of shared entity names (display grouping only). | A research agent answer with per-statement quotes, Prism scores and sources. |

## Translation policy

Machine translation is used only where an official English text does not exist.

- **Official bilingual documents** (for example the Union Budget papers, published in Hindi and English by the Ministry of Finance) are read in their official text. TRACE does not machine-translate them; the document page links to the official English edition instead.
- **Regional-language documents with no official English edition** (state government orders and circulars in Marathi, Odia, Tamil, …) can be translated to English on demand with Mayura. The translation is stored next to the extracted original, never overwrites it, and is labelled **Machine translation — review against original**.
- Machine translation can change figures and names. The label stays on every translated page so a reader knows to check the original.

## Corpus

`corpus/manifest.json` lists the 17-document corpus: real, official public documents with their source URL, issuing body, licence note, language, SHA-256 and page range. It contains 164 pages in Hindi, Marathi, Tamil and English:

- **Union Budget 2026-27:** Budget at a Glance (official Hindi text, pages 1–5), Key Features (pages 1–16 of 23) and the Finance Minister's Budget Speech (pages 1–20 of 65).
- **Monetary policy:** RBI Monetary Policy Committee Resolution (2–4 December 2026) and the Governor's Statement (4 December 2026).
- **Law and rights:** Digital Personal Data Protection Act 2023, Right to Information Act 2005 (amended English, pages 1–20 of 25), National Food Security Act 2013 and the PIB explainer on the draft DPDP rules (Hindi).
- **Schemes and state orders:** PM-KISAN operational guidelines, two Maharashtra government resolutions in Marathi, two Odisha Finance Department memoranda in English and two Tamil Nadu G.O.s (including one image-only Tamil scan).
- **International:** G20 New Delhi Leaders' Declaration (2023).

Long sources are trimmed to the 20-page Document AI Parse limit, and the manifest records the original page count and the excerpt range. Current totals: 164 pages, 513 chunks, 542 extracted claims (521 with a verbatim passage match), 492 entity mentions and 377 relationships; 32 entity names appear in more than one document and are grouped in the graph view for display only.

```bash
python scripts/ingest_corpus.py --download-only          # fetch, verify SHA-256, trim page ranges
python scripts/ingest_corpus.py --only pmkisan-guidelines-2020-en --translate-pages 1
python scripts/ingest_corpus.py --cluster state --extract
```

The script downloads each document from its official portal, checks the `%PDF-` header and SHA-256, trims it to `page_range` when the source is longer than the 20-page Document AI limit, sends browser-like headers where a portal requires them (RBI, NFSA), uploads the file to a running API, waits for processing, and optionally runs knowledge extraction and on-demand translation. Downloaded files and ingest state stay under `storage/` (git-ignored). No bulk machine translation is run.

## Status

Implemented: document ingestion, the Sarvam processing pipeline, document explorer, page translation with the official-text policy, semantic search, knowledge extraction, the human review flow (approve, flag, edit with revision history), the graph explorer with a cross-document view, the research agent with cited answers and a tool trace, the 17-document corpus and paid-endpoint guardrails.

In progress: reviewer accounts and a shared review queue.

## Sarvam APIs

| API | Used for |
|---|---|
| Document AI Parse (`/doc-ai/v1`) | OCR and layout-aware text extraction from PDFs and images |
| `sarvam-105b` | Claim, entity and relationship extraction; research-agent planning and answer writing |
| `mayura:v1` + `/text-lid` | Per-page language identification and English translation |
| `embeddinggemma-2` (`/v2/embeddings`) | Chunk and query embeddings |
| `sarvam-prism` (`/v2/systemone`) | Scoring whether a quoted passage supports an extracted claim or an agent statement |

Responses from paid calls are stored in the database by content hash, so re-processing a document or re-opening a translation does not call the API again.

## Stack

- **Backend:** Python, FastAPI, SQLAlchemy (SQLite by default)
- **Frontend:** Next.js 16, React, TypeScript, Tailwind CSS
- **AI:** Sarvam AI APIs

## Layout

```
frontend/            Next.js app (App Router)
backend/
  app/
    config.py        settings from environment
    db.py            engine and session helpers
    models.py        documents, pages, chunks, claims, entities, relationships, ask runs, cache, events
    sarvam.py        Sarvam API client
    pipeline.py      extract -> language ID -> chunk -> embed -> index
    retrieval.py     query embedding and semantic search over stored chunks
    knowledge.py     claim / entity / relationship extraction and passage support scores
    agent.py         research agent: planning loop, evidence store, answer writing, verification
    limits.py        per-visitor and global caps on paid endpoints
    main.py          FastAPI routes
  requirements.txt
corpus/
  manifest.json      corpus: official URLs, SHA-256, language, page ranges
docs/
  EVALUATION.md      research-agent evaluation questions, expected sources and observed results
scripts/             smoke_sarvam.py, verify_pipeline.py, ingest_corpus.py, export_preview_snapshot.py, ask.py
samples/             sample public documents
```

## Running locally

You need Python 3.11+ and Node.js 20+.

### Backend

```bash
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r backend\requirements.txt   # Windows
cp .env.example .env                                                  # add SARVAM_API_KEY
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

API docs: <http://127.0.0.1:8000/docs>

### Frontend

```bash
cd frontend
npm install
npm run dev          # http://127.0.0.1:3000
```

Requests to `/api/*` are rewritten to `BACKEND_URL` (default `http://127.0.0.1:8000`).

### Configuration

`.env.example` lists the settings. The only required variable is `SARVAM_API_KEY`. Backend overrides: `TRACE_DATABASE_URL` (any SQLAlchemy URL; SQLite by default), `TRACE_DATA_DIR`, `TRACE_CORS_ORIGINS`, `TRACE_MAX_UPLOAD_MB`, `TRACE_RATE_LIMITS`, the per-visitor and global fixed-window caps (`TRACE_IP_DAILY_UPLOADS`, `TRACE_DAILY_UPLOADS`, `TRACE_IP_DAILY_RETRIES`, `TRACE_DAILY_RETRIES`, `TRACE_IP_DAILY_EXTRACTIONS`, `TRACE_DAILY_EXTRACTIONS`, `TRACE_IP_DAILY_TRANSLATIONS`, `TRACE_DAILY_TRANSLATIONS`, `TRACE_IP_HOURLY_SEARCHES`, `TRACE_HOURLY_SEARCHES`, `TRACE_IP_HOURLY_ASKS`, `TRACE_HOURLY_ASKS`), `TRACE_STALE_PROCESSING_SECONDS`; frontend: `BACKEND_URL`, `NEXT_PUBLIC_PREVIEW_MODE`, `NEXT_PUBLIC_SITE_URL` (public origin used for Open Graph metadata and the preview image).

### Preview build

Setting `NEXT_PUBLIC_PREVIEW_MODE=1` builds the frontend as a read-only preview. The home page shows the idea, the pipeline and a captured snapshot of one processed document (`frontend/src/data/preview-snapshot.json`); the app routes redirect to the home page and `/api/*` is not proxied.

```bash
# frontend/
NEXT_PUBLIC_PREVIEW_MODE=1 npm run build
```

Refresh the snapshot from a running backend (pass `--ask <run-id>` for each stored agent answer to include; ids come from `/api/ask/recent`):

```bash
python scripts/export_preview_snapshot.py --document <document-id> --ask <run-id>
```

To deploy the preview on Vercel, import the repository with **Root Directory** set to `frontend` and add `NEXT_PUBLIC_PREVIEW_MODE=1` to the project's environment variables. No backend or Sarvam key is needed for the preview. Remove the variable to deploy the full app.

### Checks

```bash
.venv\Scripts\python.exe scripts\smoke_sarvam.py                                    # Sarvam API calls
.venv\Scripts\python.exe scripts\verify_pipeline.py --translate-first-non-english   # running API
```

## Notes

- `POST /api/documents` accepts PDF, PNG, JPG and TXT up to 25 MB. Duplicate files are rejected by SHA-256. PDFs are checked for a `%PDF-` header and refused if they have more than 20 pages (the Document AI Parse limit) before any paid call is made.
- Original files, extracted page text and translations are stored separately; translations never overwrite the original.
- A document stays in `needs_review` until a person reviews it. `POST /api/documents/{id}/reviews` records a human action on an item: `approve` sets it to `verified`, `flag` sets it to `flagged` (a note is required) and `edit` replaces a claim's text and sets it to `corrected`, keeping the previous text on the review action. Editing or flagging a verified item does not carry its approval over. A document rolls up to `community_verified` only when every extracted claim, entity and relationship has been approved, and drops back to `needs_review` if any of them is flagged or edited. Re-running extraction replaces the extracted items and clears their review actions.
- Knowledge extraction runs on demand from a document's page (`POST /api/documents/{id}/extract`). Results are cached per page by content hash; a page whose JSON response is malformed or truncated is retried and then re-requested with a shorter slice of its text, and only valid JSON is cached.
- A quoted passage is marked as verified only when it appears verbatim in the page text; Prism's support score is shown alongside it rather than treated as a verdict.
- Entities with the same name and type are grouped in the graph view for display only. Mentions are never merged in the database.
- `POST /api/ask` runs the research agent. It always starts with a semantic search and a local graph lookup, then lets the planner (`sarvam-105b`) request up to two more tool calls per round for at most three rounds, and finally has the writer produce a verdict (`supported`, `partial` or `insufficient_evidence`), a short answer in the question's language, and up to six statements with evidence ids and a quoted passage. A statement without a valid evidence id is dropped and counted; the verdict is downgraded to `insufficient_evidence` if no citable statement remains.
- Agent quotes are checked against the collected evidence text: `quote_match` is `verbatim` (exact after whitespace normalisation), `near` (at least 90% of the quote's characters appear in order in the cited passage — usually a spelling or OCR difference) or `none`. `sarvam-prism` then scores how well each quote supports its statement. Both are shown, never used to auto-accept or auto-reject.
- Answers are stored in `ask_runs` and cached by question and prompt version, so asking the same question again is instant and free (the agent caches are cleared when the corpus changes materially). Repeated comma-separated phrases from a writer decoding loop are collapsed before the answer is stored, and malformed planner/writer JSON is retried once. `GET /api/ask/recent` lists recent distinct questions and `GET /api/ask/runs/{id}` returns a stored answer. Try it from the terminal with `python scripts/ask.py "your question"`.
- Paid endpoints (upload, retry, extraction, translation, search, ask) have per-visitor and global fixed-window caps, configurable through `TRACE_*` environment variables (see `.env.example`). Direct loopback calls without proxy headers are treated as local admin work and are not capped.
- `POST /api/documents/{id}/retry` re-queues a failed or stuck document. Partial rows from the interrupted run are removed first; cached Sarvam responses are reused.
- Language identification is corrected for two common cases: Latin-script pages are treated as English, and pages that share the document's dominant script follow the document language.

## License

MIT — see [LICENSE](LICENSE). The public documents in the corpus remain under the terms noted in `corpus/manifest.json`.
