"""Document pipeline: extract -> language ID -> chunk -> embed -> index.

Sarvam responses are stored in `sarvam_cache` by content hash, and each stage
adds a ProcessingEvent that the document page displays.
"""

from __future__ import annotations

import hashlib
import html
import re
import time
from datetime import datetime, timezone
from typing import Any, Callable

from sqlalchemy.orm import Session

from .config import CHUNK_MAX_CHARS, CHUNK_TARGET_CHARS, EMBED_BATCH_SIZE
from .db import SessionLocal
from .models import Chunk, Document, DocumentPage, ProcessingEvent, SarvamCache
from .sarvam import EMBEDDING_MODEL, SarvamClient, SarvamError

_TAG_RE = re.compile(r"<[^>]+>")
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[।॥.!?])\s+|\n+")


# ---------------------------------------------------------------------------
# Text helpers
# ---------------------------------------------------------------------------


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def html_to_text(fragment: str) -> str:
    """Turn a Document AI block (paragraph or HTML table) into readable plain text."""
    if not fragment:
        return ""
    text = _TAG_RE.sub(" ", fragment)
    text = html.unescape(text)
    lines = [re.sub(r"\s+", " ", line).strip() for line in text.splitlines()]
    return "\n".join(line for line in lines if line)


def split_text(text: str, limit: int) -> list[str]:
    """Split text into pieces no longer than `limit` characters, preferring
    sentence boundaries and falling back to hard splits for unbroken strings."""
    text = text.strip()
    if not text:
        return []
    if len(text) <= limit:
        return [text]
    pieces: list[str] = []
    current = ""
    for sentence in _SENTENCE_SPLIT_RE.split(text):
        sentence = sentence.strip()
        if not sentence:
            continue
        while len(sentence) > limit:
            if current:
                pieces.append(current)
                current = ""
            pieces.append(sentence[:limit])
            sentence = sentence[limit:].lstrip()
        if not sentence:
            continue
        if current and len(current) + 1 + len(sentence) > limit:
            pieces.append(current)
            current = sentence
        else:
            current = f"{current} {sentence}".strip()
    if current:
        pieces.append(current)
    return pieces


def chunk_page_text(
    text: str, target: int = CHUNK_TARGET_CHARS, hard_max: int = CHUNK_MAX_CHARS
) -> list[dict[str, Any]]:
    """Chunk a page's text with character offsets relative to the page text."""
    if not text.strip():
        return []
    units: list[tuple[int, int]] = []
    for match in re.finditer(r"\S(?:.*?\S)?(?=\n\s*\n|\Z)", text, flags=re.DOTALL):
        start, end = match.start(), match.end()
        if end - start <= hard_max:
            units.append((start, end))
            continue
        # Oversized unit: split with the sentence-aware splitter, then locate offsets.
        cursor = start
        for piece in split_text(text[start:end], hard_max):
            found = text.find(piece, cursor, end)
            piece_start = found if found != -1 else cursor
            units.append((piece_start, piece_start + len(piece)))
            cursor = piece_start + len(piece)

    chunks: list[dict[str, Any]] = []
    cur_start: int | None = None
    cur_end: int | None = None
    for start, end in units:
        if cur_start is None:
            cur_start, cur_end = start, end
            continue
        if end - cur_start <= min(hard_max, target + 150):
            cur_end = end
        else:
            chunks.append({"text": text[cur_start:cur_end].strip(), "char_start": cur_start, "char_end": cur_end})
            cur_start, cur_end = start, end
    if cur_start is not None and cur_end is not None:
        chunks.append({"text": text[cur_start:cur_end].strip(), "char_start": cur_start, "char_end": cur_end})
    return [chunk for chunk in chunks if chunk["text"]]


def pages_from_parse_result(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Flatten Document AI blocks (JSON output) into clean per-page records."""
    pages: list[dict[str, Any]] = []
    for doc in payload.get("documents", []):
        for page in doc.get("pages", []):
            blocks = sorted(page.get("blocks", []), key=lambda b: b.get("reading_order", 0))
            texts: list[str] = []
            confidences: list[float] = []
            stored_blocks: list[dict[str, Any]] = []
            for block in blocks:
                text = html_to_text(block.get("text", ""))
                if text:
                    texts.append(text)
                if isinstance(block.get("confidence"), (int, float)):
                    confidences.append(float(block["confidence"]))
                stored_blocks.append(
                    {
                        "block_id": block.get("block_id"),
                        "layout_tag": block.get("layout_tag"),
                        "reading_order": block.get("reading_order"),
                        "bbox_norm": block.get("bbox_norm"),
                        "confidence": block.get("confidence"),
                        "text": text,
                    }
                )
            pages.append(
                {
                    "page_num": int(page.get("page_num", len(pages) + 1)),
                    "text": "\n\n".join(texts),
                    "blocks": stored_blocks,
                    "confidence": (sum(confidences) / len(confidences)) if confidences else None,
                }
            )
    pages.sort(key=lambda p: p["page_num"])
    return pages


# ---------------------------------------------------------------------------
# Cache + event helpers
# ---------------------------------------------------------------------------


def cache_get(db: Session, key: str) -> Any | None:
    row = db.get(SarvamCache, key)
    return row.response.get("value") if row else None


def cache_put(db: Session, key: str, kind: str, value: Any) -> None:
    if db.get(SarvamCache, key) is None:
        db.add(SarvamCache(cache_key=key, kind=kind, response={"value": value}))
        db.commit()


def log_event(
    db: Session,
    document_id: str,
    step: str,
    status: str,
    detail: str | None = None,
    duration_ms: int | None = None,
) -> None:
    db.add(
        ProcessingEvent(
            document_id=document_id,
            step=step,
            status=status,
            detail=detail,
            duration_ms=duration_ms,
        )
    )
    db.commit()


# ---------------------------------------------------------------------------
# Pipeline stages
# ---------------------------------------------------------------------------


def extract_pages(
    db: Session, client: SarvamClient, document: Document
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Extract per-page text and provenance metadata for a document."""
    suffix = "." + document.original_filename.rsplit(".", 1)[-1].lower() if "." in document.original_filename else ""
    if document.mime_type == "text/plain" or suffix == ".txt":
        raw = open(document.file_path, "r", encoding="utf-8", errors="replace").read()
        return (
            [{"page_num": 1, "text": raw.strip(), "blocks": [], "confidence": None}],
            {"method": "plain_text", "detail": "Read UTF-8 text file directly"},
        )

    language = document.language_hint or None
    # Use OCR rather than the embedded text layer: government PDFs with legacy Indic
    # fonts often come back as garbled glyphs from the text layer.
    digital_text = False
    cache_key = "parse:" + sha256_text(
        f"{document.sha256}|{language}|{digital_text}|json-ocr-v2"
    )[:48]
    cached = cache_get(db, cache_key)
    if cached is not None:
        return pages_from_parse_result(cached), {
            "method": "sarvam_document_ai_parse",
            "detail": f"Document AI Parse (language={language or 'auto'}) — cached",
            "job_id": cached.get("job_id"),
            "cached": True,
            "usage": cached.get("usage"),
        }

    payload = client.parse_document_blocks(
        document.file_path,
        language=language,
        digital_text=digital_text,
        poll_interval=3.0,
    )
    if payload.get("status") not in ("completed", "partially_completed"):
        raise SarvamError(
            f"Document AI Parse did not complete (status={payload.get('status')})"
        )
    cache_put(db, cache_key, "document_ai_parse", payload)
    pages = pages_from_parse_result(payload)
    if not pages:
        raise SarvamError("Document AI Parse returned no pages")
    return pages, {
        "method": "sarvam_document_ai_parse",
        "detail": f"Document AI Parse (language={language or 'auto'})",
        "job_id": payload.get("job_id"),
        "cached": False,
        "usage": payload.get("usage"),
    }


def detect_language(
    db: Session, client: SarvamClient, text: str
) -> dict[str, Any]:
    """Language + script identification on the first 1000 characters (cached)."""
    sample = re.sub(r"\s+", " ", text).strip()[:1000]
    if not sample:
        return {"language_code": None, "script_code": None, "cached": False}
    cache_key = "lid:" + sha256_text(sample)[:48]
    cached = cache_get(db, cache_key)
    if cached is not None:
        return {**cached, "cached": True}
    result = client.identify_language(sample)
    value = {
        "language_code": result.get("language_code"),
        "script_code": result.get("script_code"),
    }
    cache_put(db, cache_key, "language_identification", value)
    return {**value, "cached": False}


def detect_document_language(
    db: Session, client: SarvamClient, pages: list[DocumentPage]
) -> dict[str, Any]:
    """Identify language per page, store it on each page, and return the dominant one."""
    counts: dict[str, int] = {}
    scripts: dict[str, str] = {}
    cached_any = False
    for page in pages:
        if not (page.text or "").strip():
            continue
        result = detect_language(db, client, page.text[:950])
        page.language_code = result.get("language_code")
        page.script_code = result.get("script_code")
        cached_any = cached_any or bool(result.get("cached"))
        code = page.language_code
        if code:
            counts[code] = counts.get(code, 0) + 1
            scripts[code] = page.script_code or ""
    db.commit()
    if not counts:
        return {"language_code": None, "script_code": None, "detail": "No text to identify"}
    dominant = max(counts, key=counts.get)
    breakdown = ", ".join(f"{code}×{n}" for code, n in sorted(counts.items(), key=lambda kv: -kv[1]))
    return {
        "language_code": dominant,
        "script_code": scripts.get(dominant),
        "detail": f"{dominant} ({scripts.get(dominant)}) on most pages: {breakdown}"
        + (" (cached)" if cached_any else ""),
    }


def embed_chunks(client: SarvamClient, title: str, chunk_texts: list[str]) -> list[list[float]]:
    """Embed chunks with EmbeddingGemma 2 document prefixes, in batches."""
    vectors: list[list[float]] = []
    prefix_title = (title or "none")[:120]
    for start in range(0, len(chunk_texts), EMBED_BATCH_SIZE):
        batch = chunk_texts[start : start + EMBED_BATCH_SIZE]
        inputs = [f"title: {prefix_title} | text: {text}" for text in batch]
        response = client.embed(inputs, model=EMBEDDING_MODEL)
        data = sorted(response["data"], key=lambda item: item["index"])
        if len(data) != len(batch):
            raise SarvamError(f"Embedding count mismatch: sent {len(batch)}, got {len(data)}")
        vectors.extend(item["embedding"] for item in data)
    return vectors


def process_document(document_id: str) -> None:
    """Run the full processing pipeline for one contribution. Safe to run in a worker."""
    db = SessionLocal()
    document = db.get(Document, document_id)
    if document is None:
        db.close()
        return

    try:
        document.status = "processing"
        document.error = None
        db.commit()

        with SarvamClient() as client:
            # 1. Extract (Sarvam Document AI Parse for PDFs/images; direct read for TXT)
            try:
                (pages, extract_meta), extract_ms = _timed_launch(
                    lambda: extract_pages(db, client, document)
                )
            except Exception as exc:
                log_event(db, document.id, "extract", "failed", str(exc))
                raise
            extract_meta["duration_ms"] = extract_ms
            detail = extract_meta.get("detail", "")
            if extract_meta.get("usage"):
                detail += f" · pages {extract_meta['usage'].get('pages_succeeded')}/{extract_meta['usage'].get('pages_total')}"
            log_event(db, document.id, "extract", "ok", detail, extract_meta.get("duration_ms"))

            page_rows: list[DocumentPage] = []
            for page in pages:
                page_rows.append(
                    DocumentPage(
                        document_id=document.id,
                        page_num=page["page_num"],
                        text=page["text"],
                        blocks=page["blocks"],
                        confidence=page["confidence"],
                    )
                )
            db.add_all(page_rows)
            db.commit()

            full_text = "\n\n".join(page["text"] for page in pages)
            document.page_count = len(pages)
            document.extracted_chars = len(full_text)
            db.commit()

            # 2. Language identification (Mayura / LID), page by page so bilingual
            # documents are not mislabelled from their first few characters.
            try:
                lid, lid_ms = _timed_launch(
                    lambda: detect_document_language(db, client, page_rows)
                )
            except Exception as exc:
                log_event(db, document.id, "language_identification", "failed", str(exc))
                lid, lid_ms = {"language_code": None, "script_code": None, "detail": "failed"}, None
            document.language_code = lid.get("language_code")
            document.script_code = lid.get("script_code")
            db.commit()
            log_event(
                db,
                document.id,
                "language_identification",
                "ok" if lid.get("language_code") else "skipped",
                lid.get("detail") or "",
                lid_ms,
            )

            # 3. Chunk pages
            try:
                page_chunks: list[tuple[int, dict[str, Any]]] = []
                for page in pages:
                    for chunk in chunk_page_text(page["text"]):
                        page_chunks.append((page["page_num"], chunk))
                log_event(
                    db,
                    document.id,
                    "chunk",
                    "ok",
                    f"{len(page_chunks)} chunks across {len(pages)} pages (target {CHUNK_TARGET_CHARS} chars)",
                )
            except Exception as exc:
                log_event(db, document.id, "chunk", "failed", str(exc))
                raise

            # 4. Embed (EmbeddingGemma 2)
            if page_chunks:
                try:
                    vectors, embed_ms = _timed_launch(
                        lambda: embed_chunks(client, document.title, [c["text"] for _, c in page_chunks])
                    )
                except Exception as exc:
                    log_event(db, document.id, "embed", "failed", str(exc))
                    raise
                log_event(
                    db,
                    document.id,
                    "embed",
                    "ok",
                    f"{len(vectors)} vectors × {len(vectors[0])} dims via {EMBEDDING_MODEL}",
                    embed_ms,
                )
            else:
                vectors, embed_ms = [], 0
                log_event(db, document.id, "embed", "skipped", "No extractable text was found")

            # 5. Index
            for index, ((page_num, chunk), vector) in enumerate(zip(page_chunks, vectors)):
                db.add(
                    Chunk(
                        document_id=document.id,
                        page_num=page_num,
                        chunk_index=index,
                        text=chunk["text"],
                        char_start=chunk["char_start"],
                        char_end=chunk["char_end"],
                        embedding=vector,
                        embedding_model=EMBEDDING_MODEL,
                    )
                )
            document.chunk_count = len(page_chunks)
            # Needs a human check before it can be marked verified.
            document.status = "needs_review"
            db.commit()
            log_event(
                db,
                document.id,
                "index",
                "ok",
                f"Stored {len(page_chunks)} chunks · status needs_review",
            )
    except Exception as exc:  # noqa: BLE001 - save the error so it shows on the document page
        db.rollback()
        document = db.get(Document, document_id)
        if document is not None:
            document.status = "failed"
            document.error = f"{type(exc).__name__}: {exc}"[:2000]
            db.commit()
            log_event(db, document_id, "pipeline", "failed", document.error)
    finally:
        db.close()


def _timed_launch(fn: Callable[[], Any]) -> tuple[Any, int]:
    started = time.perf_counter()
    value = fn()
    return value, round((time.perf_counter() - started) * 1000)


# ---------------------------------------------------------------------------
# On-demand translation
# ---------------------------------------------------------------------------


def translate_page(db: Session, page: DocumentPage, document: Document) -> DocumentPage:
    """Translate one page to English with Mayura and store it next to the original."""
    if page.translation_text:
        return page
    source = page.language_code or document.language_code or "hi-IN"
    if source == "en-IN":
        return page

    pieces = split_text(page.text, 950)
    if not pieces:
        return page
    translated_parts: list[str] = []
    with SarvamClient() as client:
        for piece in pieces:
            cache_key = "translate:" + sha256_text(f"{piece}|{source}|en-IN|mayura:v1|formal")[:48]
            cached = cache_get(db, cache_key)
            if cached is None:
                response = client.translate(
                    piece,
                    source_language_code=source,
                    target_language_code="en-IN",
                    model="mayura:v1",
                    mode="formal",
                )
                cached = response.get("translated_text", "")
                cache_put(db, cache_key, "translate", cached)
            translated_parts.append(cached)
    page.translation_text = "\n\n".join(translated_parts)
    page.translation_language = "en-IN"
    page.translated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(page)
    return page
