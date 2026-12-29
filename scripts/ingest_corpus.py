"""Download, verify and ingest the public documents listed in corpus/manifest.json.

Each entry is fetched from its official URL, checked for PDF magic bytes and
SHA-256, optionally trimmed to `page_range`, then uploaded to a running TRACE
API. Processing is polled to completion; extraction with Sarvam 105B and
on-demand Mayura translation (regional-language docs only) are opt-in flags.

Usage:
    python scripts/ingest_corpus.py --only bag-2026-27-hi
    python scripts/ingest_corpus.py --cluster domestic --extract --translate-pages 1
    python scripts/ingest_corpus.py --download-only
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from pypdf import PdfReader, PdfWriter

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_MANIFEST = ROOT / "corpus" / "manifest.json"
FILES_DIR = ROOT / "storage" / "corpus" / "files"
STATE_FILE = ROOT / "storage" / "corpus" / "ingest-state.json"
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0 Safari/537.36 TRACE-corpus-ingest/1.0"
)


def request_headers(url: str) -> dict[str, str]:
    """Some official portals serve a bot page unless the request looks like a
    browser arriving from their own site (RBI and NFSA both do this)."""
    headers = {"User-Agent": UA, "Accept": "application/pdf,text/html,*/*"}
    if "rbi.org.in" in url:
        headers["Referer"] = "https://www.rbi.org.in/"
    elif "nfsa.gov.in" in url:
        headers["Referer"] = "https://nfsa.gov.in/"
    return headers

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def load_state() -> dict[str, Any]:
    if STATE_FILE.exists():
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    return {}


def save_state(state: dict[str, Any]) -> None:
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")


def _download_with_curl(url: str) -> bytes | None:
    """Fallback for portals whose certificate chain httpx/certifi rejects but the
    Windows certificate store (used by curl.exe) accepts."""
    import shutil
    import subprocess
    import tempfile

    curl = shutil.which("curl.exe") or shutil.which("curl")
    if not curl:
        return None
    with tempfile.TemporaryDirectory() as tmp:
        target = Path(tmp) / "download.bin"
        result = subprocess.run(
            [curl, "-s", "-L", "--fail", "-A", UA, "-o", str(target), url],
            capture_output=True,
            timeout=180,
        )
        if result.returncode == 0 and target.exists():
            return target.read_bytes()
    return None


def download(url: str) -> bytes:
    last_error: Exception | None = None
    for attempt in range(3):
        try:
            with httpx.Client(
                follow_redirects=True,
                timeout=httpx.Timeout(120.0, connect=20.0),
                headers=request_headers(url),
            ) as client:
                response = client.get(url)
            if response.status_code == 200:
                return response.content
            last_error = RuntimeError(f"HTTP {response.status_code} for {url}")
        except Exception as exc:  # noqa: BLE001 - retry network errors
            last_error = exc
            if "CERTIFICATE_VERIFY_FAILED" in str(exc):
                fallback = _download_with_curl(url)
                if fallback:
                    return fallback
        time.sleep(2 + attempt * 3)
    raise RuntimeError(f"Download failed for {url}: {last_error}")


def prepare_file(entry: dict[str, Any], *, refresh: bool) -> tuple[Path, dict[str, Any]]:
    """Return a local, verified (and optionally trimmed) file for a manifest entry."""
    FILES_DIR.mkdir(parents=True, exist_ok=True)
    target = FILES_DIR / entry["file"] if entry.get("file") else FILES_DIR / f"{entry['id']}.pdf"
    meta: dict[str, Any] = {
        "source_url": entry["url"],
        "source_sha256": entry.get("sha256"),
        "source_pages": entry.get("pages"),
        "page_range": entry.get("page_range"),
        "trimmed": False,
    }

    if refresh or not target.exists():
        raw = download(entry["url"])
        if not raw.startswith(b"%PDF-"):
            raise RuntimeError(f"{entry['id']}: response is not a PDF (missing %PDF- header)")
        digest = hashlib.sha256(raw).hexdigest()
        expected = (entry.get("sha256") or "").lower()
        if expected and digest != expected:
            raise RuntimeError(
                f"{entry['id']}: SHA-256 mismatch (manifest {expected[:12]}…, downloaded {digest[:12]}…). "
                "The official file may have changed — verify and update the manifest."
            )
        reader = PdfReader(io.BytesIO(raw))
        if reader.is_encrypted:
            raise RuntimeError(f"{entry['id']}: PDF is encrypted")
        pages = len(reader.pages)
        if pages == 0:
            raise RuntimeError(f"{entry['id']}: PDF has no pages")
        meta["source_sha256"] = digest
        meta["source_pages"] = pages

        page_range = entry.get("page_range")
        if page_range:
            start, end = int(page_range[0]), int(page_range[1])
            if start < 1 or end > pages or start > end:
                raise RuntimeError(
                    f"{entry['id']}: page_range {page_range} is outside the PDF ({pages} pages)"
                )
            writer = PdfWriter()
            for index in range(start - 1, end):
                writer.add_page(reader.pages[index])
            writer.add_metadata(
                {
                    "/Title": entry["title"][:250],
                    "/Subject": (
                        f"TRACE corpus excerpt: pages {start}-{end} of {pages} from {entry['url']}"
                    ),
                    "/Producer": "TRACE ingest_corpus.py (pypdf)",
                }
            )
            with target.open("wb") as fh:
                writer.write(fh)
            meta["trimmed"] = True
            meta["pages_ingested"] = end - start + 1
        else:
            target.write_bytes(raw)
            meta["pages_ingested"] = pages
    else:
        # Cached local copy: recompute what we can without the network.
        raw_reader = PdfReader(str(target))
        meta["pages_ingested"] = len(raw_reader.pages)
        meta["source_pages"] = entry.get("pages")
        meta["page_range"] = entry.get("page_range")
        meta["file_sha256"] = hashlib.sha256(target.read_bytes()).hexdigest()

    if not meta.get("file_sha256"):
        meta["file_sha256"] = hashlib.sha256(target.read_bytes()).hexdigest()
    if meta["pages_ingested"] > 20:
        raise RuntimeError(
            f"{entry['id']}: {meta['pages_ingested']} pages exceeds the 20-page Document AI limit; "
            "add a page_range to the manifest."
        )
    return target, meta


def upload(
    client: httpx.Client, entry: dict[str, Any], path: Path
) -> tuple[str, bool]:
    """POST the file to /api/documents. Returns (document_id, was_duplicate)."""
    data: dict[str, Any] = {
        "title": entry["title"],
        "source_url": entry["url"],
        "license": entry.get("license") or "not stated",
        "contributor_name": entry.get("contributor_name", "TRACE corpus ingest"),
        "description": entry.get("notes") or "",
        "language_hint": entry.get("language_hint") or "",
        "has_official_en": "true" if entry.get("has_official_en") else "false",
    }
    if entry.get("official_en_url"):
        data["official_en_url"] = entry["official_en_url"]
    with path.open("rb") as fh:
        response = client.post(
            "/api/documents",
            files={"file": (path.name, fh, "application/pdf")},
            data=data,
        )
    if response.status_code == 202:
        return response.json()["document"]["id"], False
    if response.status_code == 409:
        detail = response.json().get("detail")
        if isinstance(detail, dict) and detail.get("document_id"):
            return detail["document_id"], True
    raise RuntimeError(f"Upload failed for {entry['id']} ({response.status_code}): {response.text[:400]}")


def wait_for_processing(
    client: httpx.Client, doc_id: str, *, timeout: float = 1200.0
) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    last_status = None
    while True:
        detail = client.get(f"/api/documents/{doc_id}").json()
        status = detail.get("status")
        if status != last_status:
            print(f"    status: {status}")
            last_status = status
        if status not in ("submitted", "processing"):
            return detail
        if time.monotonic() > deadline:
            raise RuntimeError(f"Processing timed out after {timeout:.0f}s for {doc_id}")
        time.sleep(3.0)


def run_extraction(client: httpx.Client, doc_id: str, *, force: bool = False) -> dict[str, Any]:
    response = client.post(f"/api/documents/{doc_id}/extract", params={"force": "true" if force else "false"})
    if response.status_code not in (200, 202):
        raise RuntimeError(f"Extraction could not start ({response.status_code}): {response.text[:300]}")
    payload = response.json()
    if not payload.get("queued"):
        return client.get(f"/api/documents/{doc_id}/knowledge").json()
    started = datetime.now(timezone.utc)
    deadline = time.monotonic() + 900.0
    while time.monotonic() < deadline:
        knowledge = client.get(f"/api/documents/{doc_id}/knowledge").json()
        latest = knowledge.get("latest_event") or {}
        if latest.get("created_at") and datetime.fromisoformat(latest["created_at"]) >= started:
            return knowledge
        time.sleep(4.0)
    raise RuntimeError(f"Extraction timed out for {doc_id}")


def translate_pages(client: httpx.Client, detail: dict[str, Any], count: int) -> list[int]:
    # Only regional-language documents get machine translation. An English
    # document with a stray Hindi cover page (e.g. a Gazette cover) is skipped.
    if detail.get("has_official_en") or detail.get("language_code") == "en-IN" or count <= 0:
        return []
    done: list[int] = []
    for page in detail["pages"]:
        if len(done) >= count:
            break
        lang = page.get("language_code")
        if not page.get("text", "").strip() or page.get("translation_text") or lang == "en-IN":
            continue
        response = client.post(f"/api/documents/{detail['id']}/pages/{page['page_num']}/translate")
        if response.status_code != 200:
            print(f"    translate p{page['page_num']} failed ({response.status_code}): {response.text[:200]}")
            continue
        done.append(page["page_num"])
        print(f"    translated page {page['page_num']} with Mayura (machine translation)")
    return done


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--api", default="http://127.0.0.1:8000")
    parser.add_argument("--only", help="Comma-separated manifest ids")
    parser.add_argument("--cluster", help="Only entries in this cluster")
    parser.add_argument("--download-only", action="store_true", help="Fetch/verify/trim without uploading")
    parser.add_argument("--extract", dest="extract", action="store_true", default=True)
    parser.add_argument("--no-extract", dest="extract", action="store_false")
    parser.add_argument("--force-extract", action="store_true")
    parser.add_argument("--translate-pages", type=int, default=0, help="Translate the first N non-English pages per regional doc")
    parser.add_argument("--refresh", action="store_true", help="Re-download files even if cached locally")
    args = parser.parse_args()

    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    entries = manifest["documents"] if isinstance(manifest, dict) else manifest
    if args.only:
        wanted = {item.strip() for item in args.only.split(",") if item.strip()}
        entries = [entry for entry in entries if entry["id"] in wanted]
    if args.cluster:
        entries = [entry for entry in entries if entry.get("cluster") == args.cluster]
    if not entries:
        print("No manifest entries matched the filters.")
        return 1

    state = load_state()
    summary: list[dict[str, Any]] = []
    with httpx.Client(base_url=args.api, timeout=httpx.Timeout(600.0, connect=10.0)) as client:
        for entry in entries:
            print(f"[{entry['id']}] {entry['title']}")
            path, meta = prepare_file(entry, refresh=args.refresh)
            trim_note = ""
            if meta.get("trimmed"):
                trim_note = f" trimmed from {meta.get('source_pages')} to pages {entry['page_range']}"
            print(f"    file: {path.relative_to(ROOT)} ({meta['pages_ingested']} pp{trim_note}, sha {meta['file_sha256'][:10]}…)")
            row: dict[str, Any] = {
                "id": entry["id"],
                "title": entry["title"],
                "cluster": entry.get("cluster"),
                "pages_ingested": meta["pages_ingested"],
                "trimmed": meta["trimmed"],
            }
            if args.download_only:
                summary.append(row)
                continue

            doc_id, duplicate = upload(client, entry, path)
            print(f"    document: {doc_id}{' (already ingested — reused)' if duplicate else ''}")
            detail = wait_for_processing(client, doc_id)
            if detail.get("status") == "failed":
                print(f"    FAILED: {detail.get('error')}")
                row.update({"document_id": doc_id, "status": "failed"})
                summary.append(row)
                continue

            row.update(
                {
                    "document_id": doc_id,
                    "status": detail.get("status"),
                    "language_code": detail.get("language_code"),
                    "script_code": detail.get("script_code"),
                    "page_count": detail.get("page_count"),
                    "chunk_count": detail.get("chunk_count"),
                    "has_official_en": detail.get("has_official_en"),
                }
            )
            print(
                f"    processed: {detail.get('page_count')} pages · {detail.get('chunk_count')} chunks · "
                f"{detail.get('language_code')}/{detail.get('script_code')}"
            )

            if args.extract:
                knowledge = run_extraction(client, doc_id, force=args.force_extract)
                latest = knowledge.get("latest_event") or {}
                if latest.get("status") == "failed":
                    print(f"    EXTRACTION FAILED: {latest.get('detail')}")
                else:
                    scores = [
                        claim["support_probability"]
                        for claim in knowledge["claims"]
                        if claim.get("support_probability") is not None
                    ]
                    print(
                        f"    knowledge: {len(knowledge['claims'])} claims · {len(knowledge['entities'])} entities · "
                        f"{len(knowledge['relationships'])} relationships"
                        + (f" · mean Prism support {sum(scores) / len(scores):.2f}" if scores else "")
                    )
                    row.update(
                        {
                            "claims": len(knowledge["claims"]),
                            "entities": len(knowledge["entities"]),
                            "relationships": len(knowledge["relationships"]),
                        }
                    )

            if args.translate_pages:
                translated = translate_pages(client, detail, args.translate_pages)
                row["translated_pages"] = translated

            state[entry["id"]] = {**state.get(entry["id"], {}), **row, "updated_at": now_iso()}
            save_state(state)
            summary.append(row)

    print("\nSummary")
    for row in summary:
        print(
            f"  {row['id']:<32} pp={row['pages_ingested']:<3} "
            f"doc={row.get('document_id', '—')[:8]} "
            f"claims={row.get('claims', '—')} entities={row.get('entities', '—')} rels={row.get('relationships', '—')}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
