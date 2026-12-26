"""In-process rate limits for endpoints that spend Sarvam credits.

A single-process guardrail, not a replacement for a gateway limiter: every
paid bucket has a per-client and a global fixed-window cap so one visitor or a
runaway script cannot drain the credit balance. Windows reset on restart.
"""

from __future__ import annotations

import threading
import time

from fastapi import HTTPException, Request

from .config import RATE_LIMIT_RULES, RATE_LIMITS_ENABLED

_lock = threading.Lock()
# key -> (window_reset_epoch_seconds, count)
_buckets: dict[str, tuple[float, int]] = {}


def client_ip(request: Request) -> str:
    """Best-effort client IP, honouring the first proxy hop when present."""
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return first
    real_ip = request.headers.get("x-real-ip", "").strip()
    if real_ip:
        return real_ip
    return request.client.host if request.client else "unknown"


def _take(key: str, limit: int, window_seconds: int) -> tuple[bool, int, int]:
    """Consume one slot. Returns (allowed, remaining, retry_after_seconds)."""
    now = time.monotonic()
    with _lock:
        reset_at, count = _buckets.get(key, (0.0, 0))
        if reset_at <= now:
            reset_at, count = now + window_seconds, 0
        if count >= limit:
            return False, 0, max(1, int(reset_at - now))
        count += 1
        _buckets[key] = (reset_at, count)
        return True, max(0, limit - count), 0


def reset_rate_limits() -> None:
    """Clear all windows (used by tests)."""
    with _lock:
        _buckets.clear()


def _is_direct_local(request: Request) -> bool:
    """Loopback calls without proxy headers are local admin/ingestion work."""
    if request.headers.get("x-forwarded-for") or request.headers.get("x-real-ip"):
        return False
    host = request.client.host if request.client else ""
    return host in {"127.0.0.1", "::1", "localhost", "testclient"}


def check_rate_limit(request: Request, bucket: str) -> None:
    if not RATE_LIMITS_ENABLED:
        return
    rule = RATE_LIMIT_RULES.get(bucket)
    if rule is None:
        return
    if _is_direct_local(request):
        return
    window_seconds, per_ip, global_limit = rule
    ip = client_ip(request)

    # Check both counters before consuming either so a blocked global call
    # does not also burn the caller's personal quota.
    with _lock:
        now = time.monotonic()

        def peek(key: str, limit: int) -> tuple[float, int, bool, int]:
            reset_at, count = _buckets.get(key, (0.0, 0))
            if reset_at <= now:
                reset_at, count = now + window_seconds, 0
            return reset_at, count, count < limit, max(1, int(reset_at - now))

        ip_key = f"{bucket}:ip:{ip}"
        global_key = f"{bucket}:global"
        _, _, ip_ok, ip_retry = peek(ip_key, per_ip)
        if not ip_ok:
            raise HTTPException(
                status_code=429,
                detail=(
                    f"Limit reached for this action ({per_ip} per window per visitor). "
                    "Try again later or run TRACE locally with your own Sarvam key."
                ),
                headers={"Retry-After": str(ip_retry)},
            )
        _, _, global_ok, global_retry = peek(global_key, global_limit)
        if not global_ok:
            raise HTTPException(
                status_code=429,
                detail=(
                    "TRACE's shared budget for this action is used up for now. "
                    "It resets automatically; the corpus stays searchable."
                ),
                headers={"Retry-After": str(global_retry)},
            )
        # Consume one slot from both windows.
        ip_reset, ip_count = _buckets.get(ip_key, (0.0, 0))
        if ip_reset <= now:
            ip_reset, ip_count = now + window_seconds, 0
        _buckets[ip_key] = (ip_reset, ip_count + 1)
        g_reset, g_count = _buckets.get(global_key, (0.0, 0))
        if g_reset <= now:
            g_reset, g_count = now + window_seconds, 0
        _buckets[global_key] = (g_reset, g_count + 1)


def rate_limit(bucket: str):
    """FastAPI dependency factory: `Depends(rate_limit("search"))`."""

    def dependency(request: Request) -> None:
        check_rate_limit(request, bucket)

    return dependency
