"""Semantic retrieval over stored chunk embeddings.

Shared by the /api/search endpoint and the research agent so both rank and cite
passages the same way.
"""

from __future__ import annotations

from typing import Any

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Chunk, Document
from .pipeline import cache_get, cache_put, sha256_text
from .sarvam import EMBEDDING_MODEL, SarvamClient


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


def semantic_search(
    db: Session,
    query: str,
    *,
    limit: int = 8,
    document_id: str | None = None,
) -> dict[str, Any]:
    """Cosine search over chunk embeddings. Returns hits with document + page citations."""
    stmt = select(Chunk).where(Chunk.embedding.is_not(None))
    if document_id:
        stmt = stmt.where(Chunk.document_id == document_id)
    chunks = list(db.scalars(stmt).all())
    if not chunks:
        return {"query": query, "hits": [], "total_searched": 0, "note": "No indexed chunks yet."}

    query_vector = np.asarray(embed_query(db, query), dtype=np.float32)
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
        "model": EMBEDDING_MODEL,
        "total_searched": len(chunks),
        "hits": hits,
    }
