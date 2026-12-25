"""Check a running TRACE API: list documents, run a few searches and optionally translate a page.

Usage (API running on http://127.0.0.1:8000):
    python scripts/verify_pipeline.py
    python scripts/verify_pipeline.py --translate-first-non-english
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8000")
    parser.add_argument("--translate-first-non-english", action="store_true")
    args = parser.parse_args()

    client = httpx.Client(base_url=args.base, timeout=180.0)
    health = client.get("/api/health").json()
    print("health:", json.dumps(health, ensure_ascii=False))

    docs = client.get("/api/documents").json()["documents"]
    print(f"documents: {len(docs)}")
    for doc in docs:
        print(
            f"  - {doc['title']} | {doc['status']} | {doc['page_count']} pages | "
            f"{doc['chunk_count']} chunks | lang={doc['language_code']}"
        )
    ready = [d for d in docs if d["status"] == "needs_review"]
    if not ready:
        print("No processed documents yet — contribute one first.")
        return 1

    queries = [
        "What is the total expenditure estimated in Budget 2026-27?",
        "fiscal deficit and revenue deficit",
        "capital expenditure",
        "राजस्व प्राप्तियां",
    ]
    all_ok = True
    for query in queries:
        result = client.get("/api/search", params={"q": query, "limit": 3}).json()
        hits = result.get("hits", [])
        print(f"\nquery: {query}")
        if not hits:
            print("  NO HITS")
            all_ok = False
            continue
        for hit in hits:
            snippet = hit["text"].replace("\n", " ")[:150]
            print(
                f"  [{hit['score']:.3f}] {hit['title']} · page {hit['page_num']} · "
                f"{snippet}…"
            )
        if result.get("total_searched", 0) == 0:
            all_ok = False

    if args.translate_first_non_english:
        for doc in ready:
            if doc["language_code"] in (None, "en-IN"):
                continue
            detail = client.get(f"/api/documents/{doc['id']}").json()
            page = next((p for p in detail["pages"] if p["text"].strip()), None)
            if page is None:
                continue
            print(f"\ntranslating {doc['title']} page {page['page_num']} from {doc['language_code']} → en-IN …")
            res = client.post(f"/api/documents/{doc['id']}/pages/{page['page_num']}/translate")
            print("  HTTP", res.status_code)
            if res.status_code == 200:
                body = res.json()
                print("  original :", body["original_text"].replace("\n", " ")[:220])
                print("  translated:", (body["translation_text"] or "").replace("\n", " ")[:350])
            else:
                print("  ", res.text[:300])
                all_ok = False
            break

    print("\nOK" if all_ok else "\nSOME CHECKS FAILED")
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())
