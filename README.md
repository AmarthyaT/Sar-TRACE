# TRACE

Live preview: <https://sar-trace.vercel.app> (read-only snapshot while the corpus and review flow are being finished)

TRACE is a community-built repository of Indian public documents — laws, scheme guidelines, notifications, budget papers and reports. Documents are read with Sarvam AI so you can search them across languages and see exactly which page and passage a result comes from.

## What it does

- Upload a public PDF, scanned image or text file along with its source URL and licence.
- The pipeline reads the file with Sarvam Document AI (OCR + layout blocks), detects the language of each page, splits the text into chunks and indexes them with embeddings.
- Read any page next to an on-demand English translation. The extracted original is kept as-is.
- Search the corpus by meaning and open the exact document, page and passage.
- Extract claims, entities and relationships from each page with `sarvam-105b`. Every item keeps the page it came from and the quoted passage it was taken from. `sarvam-prism` scores how well that passage supports the claim.
- Browse everything extracted so far as a graph of entities and relationships, with each edge linked back to its document and page.
- Each processing step — and any failure — is recorded on the document's page.

## Status

Implemented: document ingestion, the Sarvam processing pipeline, document explorer, page translation, semantic search, knowledge extraction and the graph explorer.

In progress: the research agent with citations, and community corrections.

## Sarvam APIs

| API | Used for |
|---|---|
| Document AI Parse (`/doc-ai/v1`) | OCR and layout-aware text extraction from PDFs and images |
| `sarvam-105b` | Claim, entity and relationship extraction (research agent in progress) |
| `mayura:v1` + `/text-lid` | Per-page language identification and English translation |
| `embeddinggemma-2` (`/v2/embeddings`) | Chunk and query embeddings |
| `sarvam-prism` (`/v2/systemone`) | Scoring whether a quoted passage supports an extracted claim |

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
    models.py        documents, pages, chunks, claims, entities, relationships, cache, events
    sarvam.py        Sarvam API client
    pipeline.py      extract -> language ID -> chunk -> embed -> index
    knowledge.py     claim / entity / relationship extraction and passage support scores
    main.py          FastAPI routes
  requirements.txt
scripts/             smoke_sarvam.py, verify_pipeline.py, export_preview_snapshot.py
samples/             sample public documents
```

## Running locally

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

### Preview build

Setting `NEXT_PUBLIC_PREVIEW_MODE=1` builds the frontend as a read-only preview. The home page shows the idea, the pipeline and a captured snapshot of one processed document (`frontend/src/data/preview-snapshot.json`); the app routes redirect to the home page and `/api/*` is not proxied.

```bash
# frontend/
NEXT_PUBLIC_PREVIEW_MODE=1 npm run build
```

Refresh the snapshot from a running backend:

```bash
python scripts/export_preview_snapshot.py --document <document-id>
```

To deploy the preview on Vercel, import the repository with **Root Directory** set to `frontend` and add `NEXT_PUBLIC_PREVIEW_MODE=1` to the project's environment variables. No backend or Sarvam key is needed for the preview. Remove the variable to deploy the full app.

### Checks

```bash
.venv\Scripts\python.exe scripts\smoke_sarvam.py                                    # Sarvam API calls
.venv\Scripts\python.exe scripts\verify_pipeline.py --translate-first-non-english   # running API
```

## Notes

- `POST /api/documents` accepts PDF, PNG, JPG and TXT up to 25 MB. Duplicate files are rejected by SHA-256.
- Original files, extracted page text and translations are stored separately; translations never overwrite the original.
- A document stays in `needs_review` until a person reviews it.
- Knowledge extraction runs on demand from a document's page (`POST /api/documents/{id}/extract`). Results are cached per page by content hash.
- A quoted passage is marked as verified only when it appears verbatim in the page text; Prism's support score is shown alongside it rather than treated as a verdict.
- Entities with the same name and type are grouped in the graph view for display only. Mentions are never merged in the database.
