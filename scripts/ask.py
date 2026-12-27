"""Ask the local TRACE research agent a question and print the cited answer.

Usage (from repo root, with the API running on 127.0.0.1:8000):
    python scripts/ask.py "What does the DPDP Act say about data fiduciaries?"
    python scripts/ask.py --json "question"   # full JSON response
    python scripts/ask.py --save storage/notes/day3-evidence/answer.json "question"
"""

from __future__ import annotations

import argparse
import json
import sys
import time

import httpx

API = "http://127.0.0.1:8000"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("question")
    parser.add_argument("--json", action="store_true", help="print the raw JSON response")
    parser.add_argument("--save", help="write the raw JSON response to this path")
    parser.add_argument("--api", default=API)
    args = parser.parse_args()

    started = time.perf_counter()
    response = httpx.post(
        f"{args.api}/api/ask", json={"question": args.question}, timeout=300.0
    )
    elapsed = time.perf_counter() - started
    if response.status_code != 200:
        print(f"HTTP {response.status_code}: {response.text[:600]}")
        return 1
    data = response.json()
    if args.save:
        with open(args.save, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=2)
    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return 0

    print(f"Q: {data['question']}")
    print(f"Verdict: {data['verdict_label']}  ({data['verdict']})  ·  status {data['status']}")
    print(f"Answer: {data['answer']}")
    if data.get("missing"):
        print(f"Missing: {data['missing']}")
    for i, st in enumerate(data["statements"], start=1):
        support = st.get("support_probability")
        support_text = f"{support:.2f}" if isinstance(support, (int, float)) else "n/a"
        match = st.get("quote_match") or ("verbatim" if st.get("quote_verified") else "none")
        check = {
            "verbatim": "verbatim",
            "near": f"near match ({st.get('quote_similarity')})",
        }.get(match, "NOT verbatim")
        cites = ", ".join(f"[{c['evidence_id']}] {c['document_title']} p.{c['page_num']}" for c in st["citations"])
        print(f"  S{i}. {st['text']}")
        print(f"      Prism {support_text} · quote {check} · cited by: {', '.join(st['evidence_ids'])}")
        print(f"      quote: {st.get('quote') or '—'}")
        print(f"      sources: {cites}")
    used = [e for e in data["evidence"] if e["used_by"]]
    print(f"Evidence: {len(data['evidence'])} collected, {len(used)} cited")
    for e in used:
        print(f"  [{e['number']}] {e['kind']} · {e['document_title']} p.{e['page_num']} · {e['language_code']} · score {e['score']}")
    print("Tool trace:")
    for step in data["trace"]:
        status = "" if step["status"] == "ok" else f" [{step['status']}]"
        print(f"  {step['step']}. {step['tool']}{status} ({step['duration_ms']} ms) — {step['summary']}")
    print(f"Total {data['total_ms']} ms · cached {data['cached']} · wall {elapsed:.1f} s · models {data['models']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
