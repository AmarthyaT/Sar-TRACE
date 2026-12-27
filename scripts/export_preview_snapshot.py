"""Export a read-only snapshot of one processed document for the preview site.

Calls a running TRACE API and writes frontend/src/data/preview-snapshot.json.
Usage:
    python scripts/export_preview_snapshot.py --document <document-id>
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "frontend" / "src" / "data" / "preview-snapshot.json"

SEARCH_QUERIES = ["fiscal deficit", "राजस्व प्राप्तियां", "capital expenditure"]


def fetch_json(client: httpx.Client, path: str, params: dict | None = None):
    response = client.get(path, params=params)
    response.raise_for_status()
    return response.json()


def prune_graph(graph: dict, max_nodes: int = 48, max_edges: int = 60) -> dict:
    """Keep the most-connected nodes and the edges between them for the preview.

    The full graph stays available from /api/knowledge/graph; the preview only
    needs a readable sample of the cross-document graph.
    """
    degree: dict[str, int] = {}
    for edge in graph["edges"]:
        degree[edge["source"]] = degree.get(edge["source"], 0) + 1
        degree[edge["target"]] = degree.get(edge["target"], 0) + 1
    ranked = sorted(
        graph["nodes"],
        key=lambda node: (-(degree.get(node["id"], 0) * 2 + node["mentions"]), node["label"]),
    )
    # Always keep the entities mentioned in more than one document: they are
    # what the cross-document view is about.
    bridges = [node for node in ranked if len(node.get("documents", [])) > 1]
    bridge_ids = {node["id"] for node in bridges}
    kept_nodes = bridges + [node for node in ranked if node["id"] not in bridge_ids]
    kept_nodes = kept_nodes[:max_nodes]
    kept_ids = {node["id"] for node in kept_nodes}
    kept_edges = [
        edge for edge in graph["edges"] if edge["source"] in kept_ids and edge["target"] in kept_ids
    ]
    kept_edges.sort(key=lambda edge: (-(edge.get("confidence") or 0), edge["id"]))
    kept_edges = kept_edges[:max_edges]
    return {
        "nodes": kept_nodes,
        "edges": kept_edges,
        "documents": graph.get("documents", 0),
        "document_list": graph.get("document_list", []),
        "cross_document_nodes": graph.get("cross_document_nodes", len(bridges)),
        "cross_document_in_sample": sum(1 for node in kept_nodes if len(node.get("documents", [])) > 1),
        "total_nodes": len(graph["nodes"]),
        "total_edges": len(graph["edges"]),
    }


def trim_ask_result(result: dict, evidence_chars: int = 1400) -> dict:
    """Keep an agent answer as captured, shortening long evidence passages for the page."""
    trimmed = dict(result)
    trimmed["cached"] = False
    trimmed["evidence"] = [
        {**item, "text": (item.get("text") or "")[:evidence_chars]}
        for item in result.get("evidence", [])
    ]
    return trimmed


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--api", default="http://127.0.0.1:8000")
    parser.add_argument("--document", help="Document id to export (defaults to the most recent)")
    parser.add_argument("--query", action="append", dest="queries", help="Search query to include")
    parser.add_argument("--graph-nodes", type=int, default=48, help="Most-connected graph nodes to include")
    parser.add_argument(
        "--ask",
        action="append",
        dest="asks",
        metavar="RUN_ID",
        help="Stored research-agent answer (ask_runs id) to include; repeat for more",
    )
    args = parser.parse_args()

    with httpx.Client(base_url=args.api, timeout=60.0) as client:
        if args.document:
            document_id = args.document
        else:
            listing = fetch_json(client, "/api/documents", {"limit": 1})
            if not listing["documents"]:
                print("No documents found. Process a document first.")
                return 1
            document_id = listing["documents"][0]["id"]

        detail = fetch_json(client, f"/api/documents/{document_id}")
        knowledge = fetch_json(client, f"/api/documents/{document_id}/knowledge")
        graph = fetch_json(client, "/api/knowledge/graph")
        stats = fetch_json(client, "/api/stats")

        queries = args.queries or SEARCH_QUERIES
        search_examples = []
        for query in queries:
            result = fetch_json(client, "/api/search", {"q": query, "limit": 4})
            search_examples.append(
                {
                    "query": query,
                    "hits": [
                        {
                            "title": hit.get("title"),
                            "page_num": hit["page_num"],
                            "chunk_index": hit["chunk_index"],
                            "score": hit["score"],
                            "text": hit["text"],
                        }
                        for hit in result.get("hits", [])
                    ],
                }
            )

        ask_examples = []
        for run_id in args.asks or []:
            ask_examples.append(trim_ask_result(fetch_json(client, f"/api/ask/runs/{run_id}")))

    snapshot = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "stats": stats,
        "document": {
            key: detail.get(key)
            for key in (
                "title",
                "original_filename",
                "source_url",
                "license",
                "contributor_name",
                "description",
                "has_official_en",
                "official_en_url",
                "status",
                "language_code",
                "script_code",
                "page_count",
                "extracted_chars",
                "chunk_count",
            )
        },
        "pages": [
            {
                "page_num": page["page_num"],
                "language_code": page["language_code"],
                "script_code": page["script_code"],
                "chars": page["chars"],
                "text": page["text"],
                # Machine translations are only exported for documents that have
                # no official English edition.
                "translation_text": (
                    None if detail.get("has_official_en") else page["translation_text"]
                ),
            }
            for page in detail["pages"]
        ],
        "claims": knowledge["claims"],
        "entities": knowledge["entities"],
        "relationships": knowledge["relationships"],
        "graph": prune_graph(graph, max_nodes=args.graph_nodes),
        "search_examples": search_examples,
        "ask_examples": ask_examples,
    }

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"Wrote {OUTPUT.relative_to(ROOT)}: {len(snapshot['pages'])} pages, "
        f"{len(snapshot['claims'])} claims, {len(snapshot['entities'])} entities, "
        f"{len(snapshot['relationships'])} relationships, "
        f"{len(snapshot['graph']['nodes'])} graph nodes, "
        f"{len(snapshot['ask_examples'])} agent answers"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
