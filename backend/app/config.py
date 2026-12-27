"""Application settings loaded from environment / .env."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[1]
ROOT_DIR = BACKEND_DIR.parent

load_dotenv(ROOT_DIR / ".env")


def _path_from_env(name: str, default: Path) -> Path:
    value = os.environ.get(name)
    return Path(value).expanduser().resolve() if value else default


DATA_DIR = _path_from_env("TRACE_DATA_DIR", ROOT_DIR / "storage")
UPLOAD_DIR = DATA_DIR / "uploads"

DATABASE_URL = os.environ.get("TRACE_DATABASE_URL", f"sqlite:///{(BACKEND_DIR / 'trace.db').as_posix()}")

# Comma-separated list of allowed frontend origins.
CORS_ORIGINS = [
    origin.strip()
    for origin in os.environ.get("TRACE_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
    if origin.strip()
]

MAX_UPLOAD_BYTES = int(os.environ.get("TRACE_MAX_UPLOAD_MB", "25")) * 1024 * 1024
ALLOWED_UPLOAD_SUFFIXES = {".pdf", ".png", ".jpg", ".jpeg", ".txt"}
# Document AI Parse accepts up to 20 pages per request.
MAX_PAGES_PER_PARSE_JOB = 20

# Chunking / retrieval
CHUNK_TARGET_CHARS = 1200
CHUNK_MAX_CHARS = 1600
EMBED_BATCH_SIZE = 24

# Guardrails for paid endpoints: bucket -> (window_seconds, per-IP cap, global cap).
# Tune with env vars on a shared deployment; set TRACE_RATE_LIMITS=0 to disable.
RATE_LIMITS_ENABLED = os.environ.get("TRACE_RATE_LIMITS", "1").strip().lower() not in {"0", "false", "no"}
RATE_LIMIT_RULES: dict[str, tuple[int, int, int]] = {
    "upload": (
        24 * 60 * 60,
        int(os.environ.get("TRACE_IP_DAILY_UPLOADS", "5")),
        int(os.environ.get("TRACE_DAILY_UPLOADS", "40")),
    ),
    "retry": (
        24 * 60 * 60,
        int(os.environ.get("TRACE_IP_DAILY_RETRIES", "10")),
        int(os.environ.get("TRACE_DAILY_RETRIES", "30")),
    ),
    "extract": (
        24 * 60 * 60,
        int(os.environ.get("TRACE_IP_DAILY_EXTRACTIONS", "15")),
        int(os.environ.get("TRACE_DAILY_EXTRACTIONS", "60")),
    ),
    "translate": (
        24 * 60 * 60,
        int(os.environ.get("TRACE_IP_DAILY_TRANSLATIONS", "30")),
        int(os.environ.get("TRACE_DAILY_TRANSLATIONS", "150")),
    ),
    "search": (
        60 * 60,
        int(os.environ.get("TRACE_IP_HOURLY_SEARCHES", "120")),
        int(os.environ.get("TRACE_HOURLY_SEARCHES", "600")),
    ),
    # The research agent makes several model calls per question, so it gets a tighter cap.
    "ask": (
        60 * 60,
        int(os.environ.get("TRACE_IP_HOURLY_ASKS", "10")),
        int(os.environ.get("TRACE_HOURLY_ASKS", "60")),
    ),
}

# A document stuck in "processing" for longer than this may be retried.
STALE_PROCESSING_SECONDS = int(os.environ.get("TRACE_STALE_PROCESSING_SECONDS", "600"))
