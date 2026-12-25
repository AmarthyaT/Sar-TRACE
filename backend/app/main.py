"""TRACE API.

Run locally from backend/:  uvicorn app.main:app --reload --port 8000
"""

from __future__ import annotations

import hashlib
import math
import re
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from fastapi import BackgroundTasks, Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import (
    ALLOWED_UPLOAD_SUFFIXES,
    CORS_ORIGINS,
    MAX_UPLOAD_BYTES,
    UPLOAD_DIR,
)
from .db import get_db, init_db
from .models import Chunk, Document, ProcessingEvent
from .pipeline import cache_get, cache_put, process_document, sha256_text, translate_page
from .sarvam import SarvamClient, SarvamError

SCHEMA_VERSION = "0.1.0"


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="TRACE API",
    description=(
        "Document contributions, Sarvam Document AI extraction, language identification, "
        "cached page translation and semantic search."
    ),
    version=SCHEMA_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Serialisers
# ---------------------------------------------------------------------------


def iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


def document_summary(doc: Document) -> dict[str, Any]:
    return {
        "id": doc.id,
        "title": doc.title,
        "original_filename": doc.original_filename,
        "mime_type": doc.mime_type,
        "byte_size": doc.byte_size,
        "source_url": doc.original_url,
        "license": doc.license,
        "contributor_name": doc.contributor_name,
        "description": doc.description,
        "status": doc.status,
        "error": doc.error,
        "language_code": doc.language_code,
        "script_code": doc.script_code,
        "page_count": doc.page_count,
        "extracted_chars": doc.extracted_chars,
        "chunk_count": doc.chunk_count,
        "created_at": iso(doc.created_at),
        "updated_at": iso(doc.updated_at),
    }


def page_view(page) -> dict[str, Any]:
    return {
        "page_num": page.page_num,
        "text": page.text,
        "chars": len(page.text or ""),
        "confidence": page.confidence,
        "block_count": len(page.blocks or []),
        "language_code": page.language_code,
        "script_code": page.script_code,
        "translation_text": page.translation_text,
        "translation_language": page.translation_language,
        "translated_at": iso(page.translated_at),
    }


def document_detail(db: Session, doc: Document) -> dict[str, Any]:
    payload = document_summary(doc)
    payload["pages"] = [page_view(page) for page in doc.pages]
    payload["events"] = [
        {
            "step": event.step,
            "status": event.status,
            "detail": event.detail,
            "duration_ms": event.duration_ms,
            "created_at": iso(event.created_at),
        }
        for event in doc.events
    ]
    payload["file_url"] = f"/api/documents/{doc.id}/file"
    return payload


# ---------------------------------------------------------------------------
# Health + stats
# ---------------------------------------------------------------------------


@app.get("/api/health")
def health(db: Session = Depends(get_db)) -> dict[str, Any]:
    docs = db.scalar(select(func.count()).select_from(Document)) or 0
    return {
        "status": "ok",
        "service": "trace-api",
        "version": SCHEMA_VERSION,
        "documents": docs,
        "sarvam_key_configured": bool(__import__("os").environ.get("SARVAM_API_KEY")),
    }


@app.get("/api/stats")
def stats(db: Session = Depends(get_db)) -> dict[str, Any]:
    by_status = dict(
        db.execute(select(Document.status, func.count()).group_by(Document.status)).all()
    )
    return {
        "documents": db.scalar(select(func.count()).select_from(Document)) or 0,
        "pages": db.scalar(select(func.sum(Document.page_count))) or 0,
        "chunks": db.scalar(select(func.count()).select_from(Chunk)) or 0,
        "by_status": by_status,
    }


# ---------------------------------------------------------------------------
# Contributions + documents
# ---------------------------------------------------------------------------


@app.post("/api/documents", status_code=202)
async def contribute_document(
    background: BackgroundTasks,
    file: UploadFile = File(...),
    title: str | None = Form(None),
    source_url: str | None = Form(None),
    license: str | None = Form(None),
    contributor_name: str | None = Form(None),
    description: str | None = Form(None),
    language_hint: str | None = Form(None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Accept a document and queue it for processing in the background."""
    original_filename = Path(file.filename or "upload").name
    suffix = Path(original_filename).suffix.lower()
    if suffix not in ALLOWED_UPLOAD_SUFFIXES:
        raise HTTPException(
            status_code=415,
            detail=(
                f"Unsupported file type '{suffix or 'unknown'}'. "
                f"Allowed: {', '.join(sorted(ALLOWED_UPLOAD_SUFFIXES))}."
            ),
        )

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File is larger than the {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit.",
        )

    source = (source_url or "").strip() or None
    if source and not re.match(r"^https?://", source, flags=re.IGNORECASE):
        raise HTTPException(status_code=422, detail="Source URL must start with http:// or https://.")

    digest = hashlib.sha256(data).hexdigest()
    existing = db.scalar(select(Document).where(Document.sha256 == digest))
    if existing is not None:
        raise HTTPException(
            status_code=409,
            detail={
                "message": "This exact file has already been contributed (duplicate detected by SHA-256).",
                "document_id": existing.id,
                "status": existing.status,
            },
        )

    doc_id = str(uuid.uuid4())
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    file_path = UPLOAD_DIR / f"{doc_id}{suffix}"
    file_path.write_bytes(data)

    mime = file.content_type or "application/octet-stream"
    if suffix == ".pdf":
        mime = "application/pdf"
    elif suffix == ".txt":
        mime = "text/plain"

    clean_hint = (language_hint or "").strip() or None
    doc = Document(
        id=doc_id,
        title=(title or "").strip()[:500] or Path(original_filename).stem.replace("_", " ").replace("-", " "),
        original_filename=original_filename,
        file_path=str(file_path),
        mime_type=mime,
        byte_size=len(data),
        sha256=digest,
        original_url=source,
        license=(license or "").strip()[:300] or None,
        contributor_name=(contributor_name or "").strip()[:200] or None,
        description=(description or "").strip() or None,
        language_hint=clean_hint,
        status="submitted",
    )
    db.add(doc)
    db.add(
        ProcessingEvent(
            document_id=doc_id,
            step="contribution",
            status="ok",
            detail=(
                f"Submitted by {doc.contributor_name or 'anonymous contributor'}"
                + (f" · source {doc.original_url}" if doc.original_url else " · no source URL supplied")
                + (f" · licence {doc.license}" if doc.license else " · licence not supplied")
            ),
        )
    )
    db.commit()
    background.add_task(process_document, doc_id)
    db.refresh(doc)
    return {"document": document_summary(doc), "message": "Contribution accepted and queued for processing."}


@app.get("/api/documents")
def list_documents(
    status: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    stmt = select(Document).order_by(Document.created_at.desc()).limit(limit)
    if status:
        stmt = stmt.where(Document.status == status)
    docs = db.scalars(stmt).all()
    return {"documents": [document_summary(doc) for doc in docs], "count": len(docs)}


@app.get("/api/documents/{document_id}")
def get_document(document_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    doc = db.get(Document, document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    return document_detail(db, doc)


@app.get("/api/documents/{document_id}/file")
def get_document_file(document_id: str, db: Session = Depends(get_db)) -> FileResponse:
    doc = db.get(Document, document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    path = Path(doc.file_path)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Original file is missing from storage.")
    if doc.mime_type == "text/plain":
        return FileResponse(path, media_type="text/plain; charset=utf-8", filename=doc.original_filename)
    return FileResponse(
        path,
        media_type=doc.mime_type,
        filename=doc.original_filename,
        content_disposition_type="inline",
    )


@app.post("/api/documents/{document_id}/pages/{page_num}/translate")
def translate_document_page(
    document_id: str, page_num: int, db: Session = Depends(get_db)
) -> dict[str, Any]:
    """Translate a page to English with Mayura. The extracted original is kept."""
    doc = db.get(Document, document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    page = next((p for p in doc.pages if p.page_num == page_num), None)
    if page is None:
        raise HTTPException(status_code=404, detail="Page not found.")
    if not page.text.strip():
        raise HTTPException(status_code=400, detail="This page has no extracted text to translate.")
    source_language = page.language_code or doc.language_code
    if source_language == "en-IN":
        raise HTTPException(status_code=400, detail="This page is already in English.")
    if source_language is None:
        raise HTTPException(status_code=400, detail="Language is unknown; translation is unavailable.")
    if not page.translation_text:
        try:
            translate_page(db, page, doc)
        except SarvamError as exc:
            status = 402 if exc.status_code == 402 else 502
            raise HTTPException(status_code=status, detail=str(exc)) from exc
    return {
        "page_num": page.page_num,
        "original_language": source_language,
        "translation_language": page.translation_language,
        "original_text": page.text,
        "translation_text": page.translation_text,
        "translated_at": iso(page.translated_at),
        "note": "Machine translation by Mayura. Original extracted text is kept unchanged.",
    }


# ---------------------------------------------------------------------------
# Semantic search
# ---------------------------------------------------------------------------


def embed_query(db: Session, query: str) -> list[float]:
    """Embed a search query with the EmbeddingGemma query prefix."""
    cache_key = "embed-query:" + sha256_text(query.strip().lower())[:48]
    cached = cache_get(db, cache_key)
    if cached is not None:
        return cached
    with SarvamClient() as client:
        response = client.embed([f"task: search result | query: {query}"])
    vector = response["data"][0]["embedding"]
    cache_put(db, cache_key, "embedding_query", vector)
    return vector


@app.get("/api/search")
def search(
    q: str = Query(..., min_length=2, max_length=500),
    limit: int = Query(8, ge=1, le=30),
    document_id: str | None = Query(None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Semantic search across chunks extracted from processed documents."""
    query = q.strip()
    stmt = select(Chunk).where(Chunk.embedding.is_not(None))
    if document_id:
        stmt = stmt.where(Chunk.document_id == document_id)
    chunks = db.scalars(stmt).all()
    if not chunks:
        return {"query": query, "hits": [], "total_searched": 0, "note": "No indexed chunks yet."}

    try:
        query_vector = np.asarray(embed_query(db, query), dtype=np.float32)
    except SarvamError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    matrix = np.asarray([chunk.embedding for chunk in chunks], dtype=np.float32)
    norms = np.linalg.norm(matrix, axis=1) * (np.linalg.norm(query_vector) or 1.0)
    scores = (matrix @ query_vector) / np.where(norms == 0, 1.0, norms)
    order = np.argsort(-scores)[:limit]

    docs = {
        doc.id: doc
        for doc in db.scalars(
            select(Document).where(Document.id.in_({chunks[i].document_id for i in order}))
        ).all()
    }
    hits = []
    for i in order:
        chunk = chunks[int(i)]
        doc = docs.get(chunk.document_id)
        if doc is None:
            continue
        hits.append(
            {
                "document_id": doc.id,
                "title": doc.title,
                "source_url": doc.original_url,
                "license": doc.license,
                "status": doc.status,
                "language_code": doc.language_code,
                "page_num": chunk.page_num,
                "chunk_index": chunk.chunk_index,
                "score": round(float(scores[int(i)]), 4),
                "text": chunk.text,
                "char_start": chunk.char_start,
                "char_end": chunk.char_end,
            }
        )
    return {
        "query": query,
        "model": "embeddinggemma-2",
        "total_searched": len(chunks),
        "hits": hits,
    }
