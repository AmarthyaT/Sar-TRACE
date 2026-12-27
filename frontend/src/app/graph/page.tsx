"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { apiGet, formatNumber, GraphEdge, GraphNode, GraphResponse } from "@/lib/api";

const TYPE_COLORS: Record<string, string> = {
  law: "#0f5f5a",
  scheme: "#bf4718",
  institution: "#3f5ea8",
  metric: "#8a5a12",
  concept: "#6b4f9e",
  date: "#7a6a55",
  amount: "#1d7a46",
  place: "#a23b63",
  other: "#69675f",
};

function colorFor(type: string) {
  return TYPE_COLORS[type] ?? TYPE_COLORS.other;
}

const WIDTH = 960;
const HEIGHT = 640;

type Mode = "connections" | "cross" | "all";

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "connections", label: "Connections", hint: "Entities that have at least one relationship" },
  { id: "cross", label: "Cross-document", hint: "Same name mentioned in more than one document" },
  { id: "all", label: "All", hint: "Top entities, connected or not" },
];

const MODE_LIMIT: Record<Mode, number> = { connections: 60, cross: 90, all: 90 };

type Positioned = GraphNode & { x: number; y: number; degree: number };

/** Small deterministic force layout: repulsion between nodes, springs along edges. */
function layout(nodes: GraphNode[], edges: GraphEdge[]): Positioned[] {
  const ids = new Set(nodes.map((node) => node.id));
  const links = edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target) && edge.source !== edge.target);
  const degree = new Map<string, number>();
  for (const edge of links) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }

  const counter = nodes.length;
  const points = nodes.map((node, index) => {
    const angle = (index / Math.max(1, counter)) * Math.PI * 2;
    const radius = 0.28 + 0.22 * ((index * 7) % 5) / 5;
    return {
      ...node,
      degree: degree.get(node.id) ?? 0,
      x: WIDTH / 2 + Math.cos(angle) * WIDTH * radius,
      y: HEIGHT / 2 + Math.sin(angle) * HEIGHT * radius,
      vx: 0,
      vy: 0,
    };
  });

  const index = new Map(points.map((point, i) => [point.id, i]));
  const k = Math.sqrt((WIDTH * HEIGHT) / Math.max(1, points.length)) * 0.62;
  const iterations = points.length > 70 ? 180 : 300;

  for (let step = 0; step < iterations; step++) {
    const cooling = 1 - step / iterations;
    for (let i = 0; i < points.length; i++) {
      points[i].vx = 0;
      points[i].vy = 0;
    }
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        let dx = points[i].x - points[j].x;
        let dy = points[i].y - points[j].y;
        let dist = Math.hypot(dx, dy);
        if (dist < 0.01) {
          dx = (i - j) * 0.1 + 0.05;
          dy = 0.07 * (i + 1);
          dist = Math.hypot(dx, dy);
        }
        const force = (k * k) / dist;
        const fx = (dx / dist) * force * 0.04;
        const fy = (dy / dist) * force * 0.04;
        points[i].vx += fx;
        points[i].vy += fy;
        points[j].vx -= fx;
        points[j].vy -= fy;
      }
    }
    for (const edge of links) {
      const a = points[index.get(edge.source)!];
      const b = points[index.get(edge.target)!];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.max(0.01, Math.hypot(dx, dy));
      const force = (dist * dist) / k;
      const fx = (dx / dist) * force * 0.02;
      const fy = (dy / dist) * force * 0.02;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }
    for (const point of points) {
      point.vx += (WIDTH / 2 - point.x) * 0.006;
      point.vy += (HEIGHT / 2 - point.y) * 0.006;
      point.x += point.vx * cooling;
      point.y += point.vy * cooling;
      point.x = Math.max(36, Math.min(WIDTH - 36, point.x));
      point.y = Math.max(30, Math.min(HEIGHT - 30, point.y));
    }
  }

  return points.map(({ vx: _vx, vy: _vy, ...point }) => point);
}

function radiusFor(node: Positioned) {
  return Math.min(24, 8 + Math.sqrt(node.mentions + node.degree) * 2.6);
}

function shortLabel(label: string) {
  return label.length > 22 ? `${label.slice(0, 20)}…` : label;
}

export default function GraphPage() {
  const [graph, setGraph] = useState<GraphResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("connections");
  const [docFilter, setDocFilter] = useState("all");
  const [showAll, setShowAll] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiGet<GraphResponse>("/api/knowledge/graph")
      .then((data) => active && setGraph(data))
      .catch((err: unknown) => active && setError(err instanceof Error ? err.message : "Could not load the graph"))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const types = useMemo(() => {
    if (!graph) return [];
    const counts = new Map<string, number>();
    for (const node of graph.nodes) counts.set(node.type, (counts.get(node.type) ?? 0) + 1);
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [graph]);

  const degree = useMemo(() => {
    const counts = new Map<string, number>();
    if (!graph) return counts;
    for (const edge of graph.edges) {
      counts.set(edge.source, (counts.get(edge.source) ?? 0) + 1);
      counts.set(edge.target, (counts.get(edge.target) ?? 0) + 1);
    }
    return counts;
  }, [graph]);

  const bridges = useMemo(() => {
    if (!graph) return [] as GraphNode[];
    return graph.nodes
      .filter((node) => node.documents.length > 1)
      .sort(
        (a, b) =>
          b.documents.length - a.documents.length ||
          (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) ||
          b.mentions - a.mentions,
      );
  }, [graph, degree]);

  const visibleNodes = useMemo(() => {
    if (!graph) return [];
    const q = query.trim().toLowerCase();
    const connected = mode !== "connections";
    return graph.nodes
      .filter((node) => connected || (degree.get(node.id) ?? 0) > 0)
      .filter((node) => mode !== "cross" || node.documents.length > 1)
      .filter((node) => docFilter === "all" || node.documents.some((doc) => doc.id === docFilter))
      .filter((node) => typeFilter === "all" || node.type === typeFilter)
      .filter((node) => !q || node.label.toLowerCase().includes(q))
      .slice(0, MODE_LIMIT[mode]);
  }, [graph, query, typeFilter, mode, docFilter, degree]);

  const pickMode = (next: Mode) => {
    setMode(next);
    setShowAll(false);
    setSelected(null);
  };

  const pickDocument = (next: string) => {
    setDocFilter(next);
    setSelected(null);
  };

  const selectBridge = (id: string) => {
    setMode("cross");
    setTypeFilter("all");
    setDocFilter("all");
    setQuery("");
    setSelected(id);
  };

  const visibleIds = useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes]);

  const visibleEdges = useMemo(() => {
    if (!graph) return [];
    return graph.edges.filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target));
  }, [graph, visibleIds]);

  const points = useMemo(() => layout(visibleNodes, visibleEdges), [visibleNodes, visibleEdges]);
  const pointMap = useMemo(() => new Map(points.map((point) => [point.id, point])), [points]);
  const labelById = useMemo(() => new Map((graph?.nodes ?? []).map((node) => [node.id, node.label])), [graph]);

  const selectedNode = selected ? graph?.nodes.find((node) => node.id === selected) ?? null : null;
  const focusId = hovered ?? selected;
  const focusEdges = useMemo(() => {
    if (!graph || !focusId) return [] as GraphEdge[];
    return graph.edges.filter((edge) => edge.source === focusId || edge.target === focusId);
  }, [graph, focusId]);

  const neighbourIds = useMemo(() => {
    const ids = new Set<string>();
    for (const edge of focusEdges) {
      ids.add(edge.source);
      ids.add(edge.target);
    }
    return ids;
  }, [focusEdges]);

  const listedEdges = useMemo(() => {
    if (!graph) return [];
    const source = selectedNode ? focusEdges : graph.edges;
    return showAll ? source : source.slice(0, 30);
  }, [graph, selectedNode, focusEdges, showAll]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">Knowledge</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">Graph</h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--muted)]">
            Entities and relationships pulled from the processed documents by Sarvam 105B. Names are grouped for display only — every mention and edge keeps the document, page and passage it came from.
          </p>
        </div>
        {graph && (
          <div className="flex gap-6 text-right text-xs text-[var(--muted)]">
            <div>
              <div className="text-2xl font-bold tracking-tight text-[var(--foreground)]">{formatNumber(graph.nodes.length)}</div>
              entities
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-[var(--foreground)]">{formatNumber(graph.edges.length)}</div>
              relationships
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-[var(--foreground)]">{formatNumber(graph.documents)}</div>
              documents
            </div>
            <div title="Entities with the same name mentioned in more than one document">
              <div className="text-2xl font-bold tracking-tight text-[var(--accent)]">
                {formatNumber(graph.cross_document_nodes ?? bridges.length)}
              </div>
              shared across docs
            </div>
          </div>
        )}
      </div>

      {loading && <div className="card mt-8 h-96 animate-pulse bg-white/60" />}
      {error && <div className="card mt-8 border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">{error}</div>}

      {!loading && !error && graph && graph.nodes.length === 0 && (
        <div className="card mt-8 flex flex-col items-center gap-3 px-6 py-14 text-center">
          <p className="text-sm text-[var(--muted)]">
            Nothing extracted yet. Open a processed document and run extraction to add its claims and entities here.
          </p>
          <Link href="/documents" className="btn btn-accent">
            Go to documents
          </Link>
        </div>
      )}

      {!loading && !error && graph && graph.nodes.length > 0 && (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full border border-[var(--line)] bg-white/70 p-1" role="tablist" aria-label="Graph view">
              {MODES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === item.id}
                  title={item.hint}
                  onClick={() => pickMode(item.id)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    mode === item.id ? "bg-[var(--foreground)] text-[#fffdf8]" : "text-[var(--muted)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <select
              value={docFilter}
              onChange={(e) => pickDocument(e.target.value)}
              className="input w-full sm:w-64"
              aria-label="Filter entities by document"
            >
              <option value="all">All documents</option>
              {(graph.document_list ?? []).map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.title.length > 52 ? `${doc.title.slice(0, 50)}…` : doc.title}
                </option>
              ))}
            </select>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter entities…"
              className="input ml-auto w-full sm:w-52"
              aria-label="Filter entities"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Type</span>
            <button
              type="button"
              className={`tab ${typeFilter === "all" ? "tab-active" : "border-[var(--line)] bg-white/60"}`}
              onClick={() => setTypeFilter("all")}
            >
              All ({graph.nodes.length})
            </button>
            {types.map(([type, count]) => (
              <button
                key={type}
                type="button"
                className={`tab flex items-center gap-1.5 ${typeFilter === type ? "tab-active" : "border-[var(--line)] bg-white/60"}`}
                onClick={() => setTypeFilter(type)}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: colorFor(type) }} />
                {type} ({count})
              </button>
            ))}
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_320px]">
            {/* Canvas */}
            <div className="card overflow-hidden p-0">
              {points.length === 0 ? (
                <div className="flex h-[420px] items-center justify-center text-sm text-[var(--muted)]">
                  No entities match this filter.
                </div>
              ) : (
                <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block h-auto w-full" role="img" aria-label="Entity relationship graph">
                  <rect width={WIDTH} height={HEIGHT} fill="#fffdf8" />
                  {visibleEdges.map((edge) => {
                    const a = pointMap.get(edge.source);
                    const b = pointMap.get(edge.target);
                    if (!a || !b) return null;
                    const active = focusId === null ? false : edge.source === focusId || edge.target === focusId;
                    const dim = focusId !== null && !active;
                    return (
                      <g key={edge.id}>
                        <line
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          stroke={active ? colorFor(a.type) : "#cfc6b3"}
                          strokeWidth={active ? 1.8 : 1}
                          strokeOpacity={active ? 0.9 : dim ? 0.18 : 0.55}
                        />
                        {active && (
                          <text
                            x={(a.x + b.x) / 2}
                            y={(a.y + b.y) / 2 - 4}
                            textAnchor="middle"
                            fontSize="10"
                            fontWeight="600"
                            fill="#69675f"
                            style={{ paintOrder: "stroke", stroke: "#fffdf8", strokeWidth: 3 }}
                          >
                            {edge.relation.replace(/_/g, " ")}
                          </text>
                        )}
                      </g>
                    );
                  })}
                  {points.map((point) => {
                    const active = focusId === point.id;
                    const inFocus = focusId !== null && neighbourIds.has(point.id);
                    const dim = focusId !== null && !active && !inFocus;
                    const r = radiusFor(point);
                    return (
                      <g
                        key={point.id}
                        transform={`translate(${point.x}, ${point.y})`}
                        opacity={dim ? 0.3 : 1}
                        className="cursor-pointer"
                        onClick={() => setSelected(selected === point.id ? null : point.id)}
                        onMouseEnter={() => setHovered(point.id)}
                        onMouseLeave={() => setHovered(null)}
                      >
                        {point.documents.length > 1 && (
                          <circle r={r + 3.5} fill="none" stroke="#bf4718" strokeWidth="1.4" strokeOpacity={active ? 1 : 0.75} />
                        )}
                        {selected === point.id && (
                          <circle r={r + 7.5} fill="none" stroke={colorFor(point.type)} strokeWidth="1.5" strokeDasharray="3 3" />
                        )}
                        <circle r={r} fill={colorFor(point.type)} fillOpacity={active ? 1 : 0.86} stroke="#fffdf8" strokeWidth="2" />
                        <text
                          y={r + 12}
                          textAnchor="middle"
                          fontSize="10.5"
                          fontWeight={active ? 700 : 500}
                          fill="#181a20"
                          style={{ paintOrder: "stroke", stroke: "#fffdf8", strokeWidth: 3, pointerEvents: "none" }}
                        >
                          {shortLabel(point.label)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              )}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--line)] px-4 py-2 text-[11px] text-[var(--muted)]">
                <span>
                  Showing {points.length} of {graph.nodes.length} entities and {visibleEdges.length} edges
                  {visibleNodes.length === MODE_LIMIT[mode] && graph.nodes.length > MODE_LIMIT[mode] ? ` (${MODES.find((m) => m.id === mode)?.label} view, top ${MODE_LIMIT[mode]} — filter to see more)` : ""}.
                  Click a node to see its sources.
                </span>
                {bridges.length > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-full border-[1.5px] border-[#bf4718]" />
                    ring = mentioned in more than one document
                  </span>
                )}
              </div>
            </div>

            {/* Detail panel */}
            <aside className="space-y-4">
              {selectedNode ? (
                <div className="card p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: colorFor(selectedNode.type) }} />
                        {selectedNode.type}
                      </div>
                      <h2 className="mt-1 text-lg font-bold leading-snug">{selectedNode.label}</h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelected(null)}
                      className="text-xs text-[var(--muted)] hover:text-[var(--foreground)]"
                      aria-label="Clear selection"
                    >
                      ✕
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {selectedNode.mentions} mention{selectedNode.mentions === 1 ? "" : "s"} across {selectedNode.documents.length} document{selectedNode.documents.length === 1 ? "" : "s"} · {focusEdges.length} relationship{focusEdges.length === 1 ? "" : "s"}
                  </p>

                  <h3 className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Passages</h3>
                  <ul className="mt-2 space-y-2">
                    {selectedNode.citations.map((citation, i) => (
                      <li key={i} className="rounded-lg border border-[var(--line)] bg-white/70 p-3">
                        <Link
                          href={`/documents/${citation.document_id}?page=${citation.page_num}`}
                          className="text-xs font-semibold text-[var(--accent)] hover:underline"
                        >
                          {citation.document_title} · page {citation.page_num}
                        </Link>
                        <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">“{citation.passage}”</p>
                        {!citation.passage_verified && (
                          <p className="mt-1 text-[11px] text-amber-700">Passage not matched verbatim on the page.</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="card p-5 text-sm text-[var(--muted)]">
                  <h2 className="text-sm font-bold text-[var(--foreground)]">How to read this</h2>
                  <p className="mt-2 text-[13px] leading-relaxed">
                    Each circle is an entity; the line between two circles is a relationship stated on a page. Node size grows with mentions and connections.
                  </p>
                  <p className="mt-2 text-[13px] leading-relaxed">
                    Click a node to see its passages and relationships. Same-name mentions from different documents are grouped here for display, not merged in the database.
                  </p>
                  <p className="mt-2 text-[13px] leading-relaxed">
                    A ring around a node means the same name appears in more than one document. Use <span className="font-semibold text-[var(--foreground)]">Cross-document</span> to see only those entities.
                  </p>
                </div>
              )}

              {bridges.length > 0 && (
                <div className="card p-5">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                    Shared across documents ({bridges.length})
                  </h3>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--muted)]">
                    Same name mentioned in more than one document. Click one to see every passage it appears in.
                  </p>
                  <ul className="mt-3 space-y-2">
                    {bridges.map((node) => (
                      <li key={node.id}>
                        <button
                          type="button"
                          onClick={() => selectBridge(node.id)}
                          className={`w-full rounded-lg border p-2.5 text-left transition hover:border-[var(--accent)] ${
                            selected === node.id ? "border-[var(--accent)] bg-[var(--accent-soft)]/40" : "border-[var(--line)] bg-white/70"
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorFor(node.type) }} />
                            <span className="text-xs font-semibold leading-snug">{node.label}</span>
                            <span className="mono ml-auto shrink-0 rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--accent)]">
                              {node.documents.length} docs
                            </span>
                          </div>
                          <ul className="mt-1.5 space-y-0.5 pl-3.5">
                            {node.documents.map((doc) => (
                              <li key={doc.id} className="truncate text-[11px] text-[var(--muted)]" title={doc.title}>
                                · {doc.title}
                              </li>
                            ))}
                          </ul>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <details className="card p-5" open={selectedNode ? true : undefined}>
                <summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  {selectedNode ? `Relationships (${focusEdges.length})` : `All relationships (${graph.edges.length})`}
                </summary>
                {listedEdges.length === 0 ? (
                  <p className="mt-2 text-xs text-[var(--muted)]">No relationships for this entity.</p>
                ) : (
                  <ul className="mt-2 space-y-2.5">
                    {listedEdges.map((edge) => (
                      <li key={edge.id} className="text-xs leading-relaxed">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold">{labelById.get(edge.source) ?? edge.source}</span>
                          <span className="mono rounded bg-[var(--background)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--accent)]">
                            {edge.relation.replace(/_/g, " ")}
                          </span>
                          <span className="font-semibold">{labelById.get(edge.target) ?? edge.target}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                          {edge.document_title} · page {edge.page_num}
                          {!edge.passage_verified ? " · passage not matched verbatim" : ""}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--muted)]">“{edge.passage}”</p>
                      </li>
                    ))}
                  </ul>
                )}
                {!showAll && (selectedNode ? focusEdges.length : graph.edges.length) > 30 && (
                  <button type="button" onClick={() => setShowAll(true)} className="mt-3 text-xs font-semibold text-[var(--accent)] hover:underline">
                    Show all {selectedNode ? focusEdges.length : graph.edges.length} →
                  </button>
                )}
              </details>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
