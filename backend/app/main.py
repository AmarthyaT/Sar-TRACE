"""TRACE API.

Run locally from backend/:  uvicorn app.main:app --reload --port 8000
"""

from __future__ import annotations

import hashlib
import io
import math
import re
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import BackgroundTasks, Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import (
    ALLOWED_UPLOAD_SUFFIXES,
    CORS_ORIGINS,
    MAX_PAGES_PER_PARSE_JOB,
    MAX_UPLOAD_BYTES,
    RATE_LIMITS_ENABLED,
    STALE_PROCESSING_SECONDS,
    UPLOAD_DIR,
)
from . import agent
from .db import get_db, init_db
from .knowledge import extract_knowledge
from .limits import rate_limit
from .models import Chunk, Claim, Document, Entity, ProcessingEvent, Relationship, ReviewAction
from .pipeline import process_document, translate_page
from .retrieval import semantic_search
from .sarvam import SarvamError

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
        "has_official_en": bool(doc.has_official_en),
        "official_en_url": doc.official_en_url,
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


def page_view(page, *, machine_translation_allowed: bool = True) -> dict[str, Any]:
    # Machine translations are never surfaced for documents that already have an
    # official English edition, even if an older translation row exists.
    translation_text = page.translation_text if machine_translation_allowed else None
    return {
        "page_num": page.page_num,
        "text": page.text,
        "chars": len(page.text or ""),
        "confidence": page.confidence,
        "block_count": len(page.blocks or []),
        "language_code": page.language_code,
        "script_code": page.script_code,
        "translation_text": translation_text,
        "translation_language": page.translation_language if machine_translation_allowed else None,
        "translated_at": iso(page.translated_at) if machine_translation_allowed else None,
    }


def document_detail(db: Session, doc: Document) -> dict[str, Any]:
    payload = document_summary(doc)
    allow_machine_translation = not bool(doc.has_official_en)
    payload["pages"] = [
        page_view(page, machine_translation_allowed=allow_machine_translation) for page in doc.pages
    ]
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
        "rate_limits": "on" if RATE_LIMITS_ENABLED else "off",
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
        "claims": db.scalar(select(func.count()).select_from(Claim)) or 0,
        "by_status": by_status,
    }


# ---------------------------------------------------------------------------
# Contributions + documents
# ---------------------------------------------------------------------------


def _validate_upload_content(suffix: str, data: bytes) -> None:
    """Cheap local checks before spending a Sarvam Document AI call."""
    if suffix == ".pdf":
        if not data.startswith(b"%PDF-"):
            raise HTTPException(
                status_code=415, detail="The file does not look like a PDF (missing %PDF- header)."
            )
        try:
            reader = PdfReader(io.BytesIO(data))
            if reader.is_encrypted:
                raise HTTPException(
                    status_code=422, detail="Encrypted PDFs are not supported. Upload an unlocked copy."
                )
            pages = len(reader.pages)
        except HTTPException:
            raise
        except Exception as exc:  # noqa: BLE001 - malformed PDFs can fail in many ways
            raise HTTPException(
                status_code=422, detail=f"Could not read the PDF ({type(exc).__name__})."
            ) from exc
        if pages == 0:
            raise HTTPException(status_code=422, detail="The PDF has no pages.")
        if pages > MAX_PAGES_PER_PARSE_JOB:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"This PDF has {pages} pages. Document AI Parse accepts at most "
                    f"{MAX_PAGES_PER_PARSE_JOB} pages per request — split it into parts of at most "
                    f"{MAX_PAGES_PER_PARSE_JOB} pages and upload each part."
                ),
            )
    elif suffix == ".png" and not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(status_code=415, detail="The file does not look like a PNG image.")
    elif suffix in {".jpg", ".jpeg"} and not data.startswith(b"\xff\xd8\xff"):
        raise HTTPException(status_code=415, detail="The file does not look like a JPEG image.")


@app.post("/api/documents", status_code=202, dependencies=[Depends(rate_limit("upload"))])
async def contribute_document(
    background: BackgroundTasks,
    file: UploadFile = File(...),
    title: str | None = Form(None),
    source_url: str | None = Form(None),
    license: str | None = Form(None),
    contributor_name: str | None = Form(None),
    description: str | None = Form(None),
    language_hint: str | None = Form(None),
    has_official_en: bool = Form(False),
    official_en_url: str | None = Form(None),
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
    _validate_upload_content(suffix, data)

    source = (source_url or "").strip() or None
    if source and not re.match(r"^https?://", source, flags=re.IGNORECASE):
        raise HTTPException(status_code=422, detail="Source URL must start with http:// or https://.")
    official_english_url = (official_en_url or "").strip() or None
    if official_english_url and not re.match(r"^https?://", official_english_url, flags=re.IGNORECASE):
        raise HTTPException(
            status_code=422, detail="Official English URL must start with http:// or https://."
        )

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
        has_official_en=bool(has_official_en),
        official_en_url=official_english_url,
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
                + (" · official English edition exists (machine translation off)" if doc.has_official_en else "")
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


@app.post("/api/documents/{document_id}/retry", status_code=202, dependencies=[Depends(rate_limit("retry"))])
def retry_document(
    document_id: str,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Re-run the processing pipeline for a failed or stuck document."""
    doc = db.get(Document, document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    if doc.status not in ("failed", "submitted", "processing"):
        raise HTTPException(
            status_code=409,
            detail=f"This document is already '{doc.status}' and does not need a retry.",
        )
    if doc.status == "processing":
        updated = doc.updated_at
        if updated is not None:
            if updated.tzinfo is None:
                updated = updated.replace(tzinfo=timezone.utc)
            age = datetime.now(timezone.utc) - updated
            if age < timedelta(seconds=STALE_PROCESSING_SECONDS):
                raise HTTPException(
                    status_code=409,
                    detail=(
                        "This document is still being processed. A retry is allowed after "
                        f"{STALE_PROCESSING_SECONDS // 60} minutes without progress."
                    ),
                )

    doc.status = "submitted"
    doc.error = None
    db.add(
        ProcessingEvent(
            document_id=document_id,
            step="retry",
            status="ok",
            detail="Processing re-queued by a visitor; cached Sarvam pages are reused.",
        )
    )
    db.commit()
    background.add_task(process_document, document_id)
    return {"queued": True, "message": "Document re-queued for processing."}


@app.post(
    "/api/documents/{document_id}/pages/{page_num}/translate",
    dependencies=[Depends(rate_limit("translate"))],
)
def translate_document_page(
    document_id: str, page_num: int, db: Session = Depends(get_db)
) -> dict[str, Any]:
    """Translate a page to English with Mayura. The extracted original is kept."""
    doc = db.get(Document, document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    if doc.has_official_en:
        raise HTTPException(
            status_code=409,
            detail=(
                "This document is published officially in English and Hindi. "
                "Use the official English edition instead of machine translation."
            ),
        )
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
        "note": (
            "Machine translation by Mayura (for pages with no official English edition). "
            "Review figures and names against the original page; the extracted original is kept unchanged."
        ),
    }


# ---------------------------------------------------------------------------
# Knowledge extraction: claims, entities, relationships
# ---------------------------------------------------------------------------


def _claim_view(claim: Claim) -> dict[str, Any]:
    return {
        "id": claim.id,
        "page_num": claim.page_num,
        "text": claim.text,
        "claim_type": claim.claim_type,
        "passage": claim.passage,
        "passage_verified": claim.passage_verified,
        "confidence": claim.confidence,
        "uncertainty": claim.uncertainty,
        "support_probability": claim.support_probability,
        "extraction_method": claim.extraction_method,
        "status": claim.status,
    }


def _entity_view(entity: Entity) -> dict[str, Any]:
    return {
        "id": entity.id,
        "page_num": entity.page_num,
        "name": entity.name,
        "entity_type": entity.entity_type,
        "passage": entity.passage,
        "passage_verified": entity.passage_verified,
        "confidence": entity.confidence,
        "extraction_method": entity.extraction_method,
        "status": entity.status,
    }


def _relationship_view(rel: Relationship) -> dict[str, Any]:
    return {
        "id": rel.id,
        "page_num": rel.page_num,
        "source_name": rel.source_name,
        "source_type": rel.source_type,
        "relation": rel.relation,
        "target_name": rel.target_name,
        "target_type": rel.target_type,
        "passage": rel.passage,
        "passage_verified": rel.passage_verified,
        "confidence": rel.confidence,
        "uncertainty": rel.uncertainty,
        "extraction_method": rel.extraction_method,
        "status": rel.status,
    }


def _review_view(action: ReviewAction) -> dict[str, Any]:
    return {
        "id": action.id,
        "document_id": action.document_id,
        "target_type": action.target_type,
        "target_id": action.target_id,
        "action": action.action,
        "note": action.note,
        "previous_text": action.previous_text,
        "new_text": action.new_text,
        "reviewer_name": action.reviewer_name,
        "created_at": iso(action.created_at),
    }


def _latest_extraction_event(db: Session, document_id: str) -> ProcessingEvent | None:
    return db.scalar(
        select(ProcessingEvent)
        .where(
            ProcessingEvent.document_id == document_id,
            ProcessingEvent.step == "knowledge_extraction",
        )
        .order_by(ProcessingEvent.id.desc())
        .limit(1)
    )


@app.post(
    "/api/documents/{document_id}/extract",
    status_code=202,
    dependencies=[Depends(rate_limit("extract"))],
)
def extract_document_knowledge(
    document_id: str,
    background: BackgroundTasks,
    force: bool = Query(False),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Queue claim / entity / relationship extraction with Sarvam 105B."""
    doc = db.get(Document, document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    if doc.status in ("submitted", "processing"):
        raise HTTPException(status_code=409, detail="The document is still being processed.")
    if not doc.pages:
        raise HTTPException(status_code=400, detail="No extracted pages to work with.")
    existing = db.scalar(
        select(func.count()).select_from(Claim).where(Claim.document_id == document_id)
    ) or 0
    if existing and not force:
        return {
            "queued": False,
            "message": "Knowledge is already extracted. Pass force=true to run it again.",
        }
    background.add_task(extract_knowledge, document_id)
    return {"queued": True, "message": "Extraction started with Sarvam 105B."}


@app.get("/api/documents/{document_id}/knowledge")
def get_document_knowledge(document_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    doc = db.get(Document, document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    claims = list(
        db.scalars(
            select(Claim).where(Claim.document_id == document_id).order_by(Claim.page_num, Claim.id)
        ).all()
    )
    entities = list(
        db.scalars(
            select(Entity).where(Entity.document_id == document_id).order_by(Entity.page_num, Entity.id)
        ).all()
    )
    relationships = list(
        db.scalars(
            select(Relationship)
            .where(Relationship.document_id == document_id)
            .order_by(Relationship.page_num, Relationship.id)
        ).all()
    )
    reviews = list(
        db.scalars(
            select(ReviewAction)
            .where(ReviewAction.document_id == document_id)
            .order_by(ReviewAction.id.desc())
        ).all()
    )
    latest = _latest_extraction_event(db, document_id)
    return {
        "document_id": document_id,
        "claims": [_claim_view(item) for item in claims],
        "entities": [_entity_view(item) for item in entities],
        "relationships": [_relationship_view(item) for item in relationships],
        "reviews": [_review_view(item) for item in reviews],
        "extracted": bool(claims or entities or relationships),
        "latest_event": (
            {
                "status": latest.status,
                "detail": latest.detail,
                "duration_ms": latest.duration_ms,
                "created_at": iso(latest.created_at),
            }
            if latest
            else None
        ),
    }


# ---------------------------------------------------------------------------
# Human review: approve, flag or edit an extracted item
# ---------------------------------------------------------------------------

_REVIEW_MODELS: dict[str, type[Claim] | type[Entity] | type[Relationship]] = {
    "claim": Claim,
    "entity": Entity,
    "relationship": Relationship,
}


class ReviewRequest(BaseModel):
    target_type: Literal["claim", "entity", "relationship"]
    target_id: int = Field(ge=1)
    action: Literal["approve", "flag", "edit"]
    note: str | None = Field(default=None, max_length=1000)
    proposed_text: str | None = Field(default=None, max_length=4000)
    reviewer_name: str | None = Field(default=None, max_length=120)


def _rollup_document_status(db: Session, doc: Document) -> None:
    """Roll a document to community_verified only when every item is verified.

    The pipeline never calls this: it is the sum of explicit human approvals.
    A later flag or edit puts the document back to needs_review.
    """
    statuses: list[str] = []
    for model in _REVIEW_MODELS.values():
        rows = db.scalars(select(model.status).where(model.document_id == doc.id)).all()
        statuses.extend(str(status) for status in rows)
    if not statuses:
        return
    if all(status == "verified" for status in statuses):
        doc.status = "community_verified"
    elif doc.status in ("community_verified", "expert_verified"):
        doc.status = "needs_review"


@app.post("/api/documents/{document_id}/reviews", status_code=201)
def review_item(
    document_id: str, payload: ReviewRequest, db: Session = Depends(get_db)
) -> dict[str, Any]:
    """Record a human review action on a claim, entity or relationship.

    approve marks the item verified, flag marks it disputed (a note is
    required), and edit replaces a claim's text with the correction while
    keeping the previous text on the review action. Nothing is ever marked
    verified without an explicit approve from a person.
    """
    doc = db.get(Document, document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    model = _REVIEW_MODELS[payload.target_type]
    item = db.get(model, payload.target_id)
    if item is None or item.document_id != document_id:
        raise HTTPException(status_code=404, detail="That item does not belong to this document.")

    note = (payload.note or "").strip() or None
    reviewer = (payload.reviewer_name or "").strip()[:120] or "Anonymous reviewer"
    previous_text: str | None = None
    new_text: str | None = None

    if payload.action == "approve":
        if item.status == "verified":
            raise HTTPException(status_code=409, detail="This item is already verified.")
        new_status = "verified"
    elif payload.action == "flag":
        if not note or len(note) < 3:
            raise HTTPException(
                status_code=422, detail="Add a short note explaining why this item is flagged."
            )
        new_status = "flagged"
    else:
        if payload.target_type != "claim":
            raise HTTPException(
                status_code=422,
                detail="Only claims can be edited. Approve or flag entities and relationships.",
            )
        proposed = (payload.proposed_text or "").strip()
        if len(proposed) < 5:
            raise HTTPException(
                status_code=422, detail="The corrected claim text must be at least 5 characters."
            )
        if proposed == (item.text or "").strip():
            raise HTTPException(
                status_code=422, detail="The corrected text is identical to the current text."
            )
        previous_text = item.text
        new_text = proposed
        item.text = proposed
        new_status = "corrected"

    item.status = new_status
    action = ReviewAction(
        document_id=document_id,
        target_type=payload.target_type,
        target_id=item.id,
        action=payload.action,
        note=note,
        previous_text=previous_text,
        new_text=new_text,
        reviewer_name=reviewer,
    )
    db.add(action)
    db.flush()
    _rollup_document_status(db, doc)
    db.commit()
    db.refresh(action)
    return {"review": _review_view(action), "status": item.status, "document_status": doc.status}


def _graph_key(name: str, entity_type: str) -> str:
    clean = re.sub(r"\s+", " ", name or "").strip().lower()
    return f"{entity_type}:{clean}"


@app.get("/api/knowledge/graph")
def get_knowledge_graph(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Aggregate entities and relationships across documents.

    Entities with the same name and type are grouped for display only. Nothing is
    merged in the database, and every edge keeps its citation.
    """
    entities = list(db.scalars(select(Entity)).all())
    relationships = list(db.scalars(select(Relationship)).all())
    doc_ids = {item.document_id for item in entities} | {item.document_id for item in relationships}
    docs = (
        {doc.id: doc for doc in db.scalars(select(Document).where(Document.id.in_(doc_ids))).all()}
        if doc_ids
        else {}
    )

    nodes: dict[str, dict[str, Any]] = {}

    def add_node(
        name: str, entity_type: str, document_id: str, page_num: int, passage: str, verified: bool
    ) -> None:
        key = _graph_key(name, entity_type)
        doc = docs.get(document_id)
        title = doc.title if doc else "Unknown document"
        node = nodes.setdefault(
            key,
            {
                "id": key,
                "label": name,
                "type": entity_type,
                "mentions": 0,
                "documents": [],
                "citations": [],
            },
        )
        node["mentions"] += 1
        if all(item["id"] != document_id for item in node["documents"]):
            node["documents"].append({"id": document_id, "title": title})
        if len(node["citations"]) < 6:
            node["citations"].append(
                {
                    "document_id": document_id,
                    "document_title": title,
                    "page_num": page_num,
                    "passage": passage,
                    "passage_verified": verified,
                }
            )

    for entity in entities:
        add_node(
            entity.name,
            entity.entity_type,
            entity.document_id,
            entity.page_num,
            entity.passage,
            entity.passage_verified,
        )

    edges: list[dict[str, Any]] = []
    for rel in relationships:
        add_node(
            rel.source_name, rel.source_type, rel.document_id, rel.page_num, rel.passage, rel.passage_verified
        )
        add_node(
            rel.target_name, rel.target_type, rel.document_id, rel.page_num, rel.passage, rel.passage_verified
        )
        doc = docs.get(rel.document_id)
        edges.append(
            {
                "id": f"r{rel.id}",
                "source": _graph_key(rel.source_name, rel.source_type),
                "target": _graph_key(rel.target_name, rel.target_type),
                "relation": rel.relation,
                "document_id": rel.document_id,
                "document_title": doc.title if doc else "Unknown document",
                "page_num": rel.page_num,
                "passage": rel.passage,
                "passage_verified": rel.passage_verified,
                "confidence": rel.confidence,
                "uncertainty": rel.uncertainty,
            }
        )

    document_list = sorted(
        (
            {
                "id": doc.id,
                "title": doc.title,
                "language_code": doc.language_code,
                "has_official_en": bool(doc.has_official_en),
            }
            for doc in docs.values()
        ),
        key=lambda item: item["title"].lower(),
    )
    return {
        "nodes": sorted(nodes.values(), key=lambda item: (-item["mentions"], item["label"])),
        "edges": edges,
        "documents": len(docs),
        "document_list": document_list,
        "cross_document_nodes": sum(1 for node in nodes.values() if len(node["documents"]) > 1),
    }


# ---------------------------------------------------------------------------
# Semantic search
# ---------------------------------------------------------------------------


@app.get("/api/search", dependencies=[Depends(rate_limit("search"))])
def search(
    q: str = Query(..., min_length=2, max_length=500),
    limit: int = Query(8, ge=1, le=30),
    document_id: str | None = Query(None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Semantic search across chunks extracted from processed documents."""
    try:
        return semantic_search(db, q.strip(), limit=limit, document_id=document_id)
    except SarvamError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Research agent: ask a question, get a cited answer or "insufficient evidence"
# ---------------------------------------------------------------------------


class AskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=500)


@app.post("/api/ask", dependencies=[Depends(rate_limit("ask"))])
def ask_question(payload: AskRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Run the research agent over the corpus.

    Returns a verdict (supported / partial / insufficient_evidence), an answer,
    cited statements with verbatim quotes and Prism support scores, the evidence
    list, and the full tool trace. Nothing returned is marked verified.
    """
    try:
        return agent.ask(db, payload.question)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except SarvamError as exc:
        status = 402 if exc.status_code == 402 else 429 if exc.status_code == 429 else 502
        raise HTTPException(status_code=status, detail=f"Sarvam call failed: {exc}") from exc


@app.get("/api/ask/recent")
def ask_recent(
    limit: int = Query(8, ge=1, le=25), db: Session = Depends(get_db)
) -> dict[str, Any]:
    """Recently asked questions, newest first."""
    return {"questions": agent.recent_asks(db, limit=limit)}


@app.get("/api/ask/runs/{run_id}")
def ask_run(run_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    """A stored answer from an earlier question (no model calls)."""
    result = agent.get_run(db, run_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Answer not found")
    return result
