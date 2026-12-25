"""Smoke test for the Sarvam APIs TRACE uses.

Usage (from the repo root):
    python scripts/smoke_sarvam.py
    python scripts/smoke_sarvam.py --skip-parse
    python scripts/smoke_sarvam.py --sample samples/budget-at-a-glance.pdf

Writes the results (no keys) to storage/smoke/.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")

from app.sarvam import (  # noqa: E402
    CHAT_MODEL,
    DECISION_MODEL,
    EMBEDDING_MODEL,
    PARSE_TERMINAL_STATES,
    TRANSLATE_MODEL,
    SarvamClient,
    SarvamError,
)

OUT_DIR = ROOT / "storage" / "smoke"

HINDI_SAMPLE = (
    "सूचना का अधिकार अधिनियम, 2005 के तहत नागरिकों को सार्वजनिक प्राधिकरणों से "
    "सूचना प्राप्त करने का अधिकार है।"
)

RTI_PASSAGE = (
    "Section 8 of the Right to Information Act, 2005 lists categories of information "
    "that may be exempt from disclosure, including information affecting national "
    "security and personal information without public interest."
)


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    norm = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
    return dot / norm if norm else 0.0


def run_llm(client: SarvamClient) -> dict:
    started = time.perf_counter()
    response = client.chat(
        [
            {
                "role": "user",
                "content": (
                    "Answer in one short sentence. What does Article 21 of the "
                    "Indian Constitution guarantee?"
                ),
            }
        ],
        model=CHAT_MODEL,
        max_tokens=2048,
    )
    latency = round(time.perf_counter() - started, 2)
    choice = response["choices"][0]
    return {
        "model": response.get("model", CHAT_MODEL),
        "answer": (choice["message"].get("content") or "").strip(),
        "finish_reason": choice.get("finish_reason"),
        "usage": response.get("usage"),
        "latency_s": latency,
    }


def run_language_and_translation(client: SarvamClient) -> dict:
    lid = client.identify_language(HINDI_SAMPLE)
    translated = client.translate(
        HINDI_SAMPLE,
        source_language_code=lid.get("language_code") or "hi-IN",
        target_language_code="en-IN",
        model=TRANSLATE_MODEL,
        mode="formal",
    )
    return {
        "input_preview": HINDI_SAMPLE,
        "language_code": lid.get("language_code"),
        "script_code": lid.get("script_code"),
        "translate_model": TRANSLATE_MODEL,
        "translated_text": translated.get("translated_text"),
        "source_language_code": translated.get("source_language_code"),
    }


def run_embeddings(client: SarvamClient) -> dict:
    documents = [
        "The Right to Information Act, 2005 gives citizens the right to seek information from public authorities.",
        "The Reserve Bank of India sets the repo rate at its monetary policy meetings.",
        "Ayushman Bharat provides health cover to eligible families.",
    ]
    query = "How can a citizen ask a government department for information?"
    inputs = [f"title: none | text: {doc}" for doc in documents] + [
        f"task: search result | query: {query}"
    ]
    response = client.embed(inputs, model=EMBEDDING_MODEL)
    vectors = [item["embedding"] for item in response["data"]]
    *doc_vectors, query_vector = vectors
    scores = [round(cosine(query_vector, vec), 4) for vec in doc_vectors]
    return {
        "model": EMBEDDING_MODEL,
        "dimensions": len(query_vector),
        "documents": documents,
        "query": query,
        "similarity_scores": scores,
        "top_document_index": max(range(len(scores)), key=scores.__getitem__),
        "usage": response.get("usage"),
    }


def run_decisions(client: SarvamClient) -> dict:
    response = client.decide(
        RTI_PASSAGE,
        {
            "about_right_to_information": {
                "type": "noul",
                "instructions": "Is this passage about the Right to Information Act?",
            },
            "topic": {
                "type": "choice",
                "instructions": "Which topic best describes the passage?",
                "criteria": {
                    "rti": "Right to information and transparency law",
                    "taxation": "Taxes, budgets and fiscal policy",
                    "health": "Public health schemes and hospitals",
                },
            },
        },
        model=DECISION_MODEL,
    )
    return {
        "model": response.get("model", DECISION_MODEL),
        "state_preview": RTI_PASSAGE,
        "answers": response.get("answers"),
        "usage": response.get("usage"),
    }


def run_document_parse(client: SarvamClient, sample: Path, language: str) -> dict:
    if not sample.exists():
        raise SarvamError(f"Sample document not found: {sample}")
    parsed = client.parse_document(
        sample,
        language=language,
        output_format="md",
        digital_text=True,
        poll_interval=3.0,
    )
    markdown = parsed.get("markdown") or ""
    files = parsed["files"]
    if markdown:
        (OUT_DIR / "parse-sample.md").write_text(markdown, encoding="utf-8")
    status_payload = parsed.get("status_payload") or {}
    return {
        "sample": sample.name,
        "language": language,
        "job_id": parsed["job_id"],
        "status": parsed["status"],
        "status_payload": status_payload,
        "files": {name: (len(text) if isinstance(text, str) else text) for name, text in files.items()},
        "markdown_chars": len(markdown),
        "markdown_preview": markdown[:2500],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Sarvam API smoke checks.")
    parser.add_argument(
        "--sample",
        type=Path,
        default=ROOT / "samples" / "budget-at-a-glance.pdf",
        help="PDF to send to Document AI Parse.",
    )
    parser.add_argument("--language", default="en-IN", help="Document language for Parse.")
    parser.add_argument("--skip-parse", action="store_true", help="Skip Document AI Parse.")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    results: dict = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "steps": {},
    }

    steps = [
        ("sarvam_105b_chat", lambda c: run_llm(c)),
        ("mayura_language_id_and_translate", lambda c: run_language_and_translation(c)),
        ("embeddinggemma_2_embeddings", lambda c: run_embeddings(c)),
        ("sarvam_prism_decisions", lambda c: run_decisions(c)),
    ]
    if not args.skip_parse:
        steps.append(
            ("document_ai_parse", lambda c: run_document_parse(c, args.sample, args.language))
        )

    failed = 0
    with SarvamClient() as client:
        for name, fn in steps:
            started = time.perf_counter()
            try:
                data = fn(client)
                results["steps"][name] = {
                    "ok": True,
                    "latency_s": round(time.perf_counter() - started, 2),
                    "data": data,
                }
                print(f"PASS  {name}  ({results['steps'][name]['latency_s']}s)")
            except Exception as exc:  # keep going so one failure doesn't hide the rest
                failed += 1
                results["steps"][name] = {
                    "ok": False,
                    "error": f"{type(exc).__name__}: {exc}",
                    "status_code": getattr(exc, "status_code", None),
                }
                print(f"FAIL  {name}  {type(exc).__name__}: {exc}")

    results["all_ok"] = failed == 0
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    out_path = OUT_DIR / f"smoke-{stamp}.json"
    out_path.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nSummary written to {out_path.relative_to(ROOT)}")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
