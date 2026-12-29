"use client";

import { useState } from "react";
import snapshot from "@/data/preview-snapshot.json";
import {
  AskResponse,
  Claim,
  GraphDocument,
  GraphEdge,
  GraphNode,
  KnowledgeEntity,
  KnowledgeRelationship,
  languageLabel,
  SCRIPT_NAMES,
} from "@/lib/api";
import { REPO_URL } from "@/lib/preview";

type PreviewPage = {
  page_num: number;
  language_code: string | null;
  script_code: string | null;
  chars: number;
  text: string;
  translation_text: string | null;
};

type PreviewSnapshot = {
  generated_at: string;
  stats: { documents: number; pages: number; chunks: number; claims: number };
  document: {
    title: string;
    original_filename: string;
    source_url: string | null;
    license: string | null;
    contributor_name: string | null;
    description: string | null;
    has_official_en: boolean;
    official_en_url: string | null;
    status: string;
    language_code: string | null;
    script_code: string | null;
    page_count: number | null;
    extracted_chars: number | null;
    chunk_count: number | null;
  };
  pages: PreviewPage[];
  claims: Claim[];
  entities: KnowledgeEntity[];
  relationships: KnowledgeRelationship[];
  graph: {
    nodes: GraphNode[];
    edges: GraphEdge[];
    documents: number;
    document_list?: GraphDocument[];
    cross_document_nodes?: number;
    cross_document_in_sample?: number;
    total_nodes?: number;
    total_edges?: number;
  };
  search_examples: {
    query: string;
    hits: { title?: string; page_num: number; chunk_index: number; score: number; text: string }[];
  }[];
  ask_examples: AskResponse[];
};

const data = snapshot as unknown as PreviewSnapshot;
const doc = data.document;
const stats = data.stats;

const STEPS = [
  {
    n: "01",
    title: "Contribute",
    body: "Upload a public PDF, scan or text file with its source URL and licence. Duplicate files are rejected by hash.",
    tag: "PDF · image · text",
    status: "Working in the build",
  },
  {
    n: "02",
    title: "Process",
    body: "Document AI reads every page with layout blocks and confidence. Each page gets its own language and script.",
    tag: "Document AI · Language ID",
    status: "Working in the build",
  },
  {
    n: "03",
    title: "Read",
    body: "Open any page next to the original file. Official bilingual documents stay in their official text; regional-language pages with no official English edition can be translated with Mayura on demand.",
    tag: "Mayura · only where needed",
    status: "Working in the build",
  },
  {
    n: "04",
    title: "Search",
    body: "Semantic search returns passages by meaning, each with its document, page and chunk.",
    tag: "EmbeddingGemma 2",
    status: "Working in the build",
  },
  {
    n: "05",
    title: "Connect",
    body: "Sarvam 105B pulls claims, entities and relationships from each page. Prism scores how well the quoted passage supports each claim.",
    tag: "Sarvam 105B · Prism",
    status: "Working in the build",
  },
  {
    n: "06",
    title: "Ask",
    body: "A research agent answers with a visible tool trace and cited passages, shows its uncertainty, and says when the corpus has insufficient evidence.",
    tag: "Sarvam 105B · Prism",
    status: "Working in the build",
  },
];

const LIVE_NOW = [
  "Seed corpus of real public documents across Hindi, Marathi, Tamil and English — including three image-only scans that need OCR",
  "Upload PDF, image or text files with source URL and licence; duplicates rejected by SHA-256, PDFs over 20 pages refused before any paid call",
  "Document AI OCR with layout blocks, bounding boxes and per-page confidence",
  "Per-page language and script identification",
  "Official bilingual documents keep their official text; Mayura translation runs on demand only for regional-language pages with no official English edition, and the original is kept",
  "Semantic search over 768-dim EmbeddingGemma 2 chunk embeddings",
  "Claims, entities and relationships from Sarvam 105B, each with a verbatim passage check",
  "Sarvam Prism passage-support score for every claim",
  "Human review on every document: approve, flag or edit any claim, entity or relationship with a reviewer name and note; edits keep the previous text, and a document rolls up to community verified only when every extracted item is approved",
  "Research agent: plans searches, reads pages, answers with cited quotes, shows every tool call in a trace, and reports “insufficient evidence” when the corpus cannot support an answer",
  "Cross-document graph explorer that highlights entities shared across documents, plus translation cache, retry for failed processing and a full processing trace per document",
  "Per-visitor and global daily caps on every paid endpoint",
];

const AT_LAUNCH = [
  "Public contributions and accounts, with a shared review queue",
  "The full app open to everyone: asking, search, reading, translation and review across the whole corpus",
  "Reviewer roles and per-reviewer history across the corpus",
  "Cross-document graph with human-approved entity resolution",
];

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

const CLAIM_TYPE_CLASSES: Record<string, string> = {
  figure: "border-sky-200 bg-sky-50 text-sky-800",
  definition: "border-violet-200 bg-violet-50 text-violet-800",
  rule: "border-amber-200 bg-amber-50 text-amber-900",
  obligation: "border-rose-200 bg-rose-50 text-rose-800",
  fact: "border-stone-200 bg-stone-50 text-stone-700",
  other: "border-stone-200 bg-stone-50 text-stone-700",
};

const OUTPUT_TABS = [
  ["document", "Document"],
  ["claims", `Claims (${data.claims.length})`],
  ["entities", `Entities (${data.entities.length})`],
  ["relationships", `Relationships (${data.relationships.length})`],
  ["graph", "Graph"],
  ["search", "Search"],
  ["ask", `Ask (${data.ask_examples.length})`],
] as const;

type OutputTab = (typeof OUTPUT_TABS)[number][0];

function LockIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className={className} aria-hidden="true">
      <path d="M10 1.5A4.5 4.5 0 0 0 5.5 6v1.5h-.25A2.25 2.25 0 0 0 3 9.75v5.5A2.25 2.25 0 0 0 5.25 17.5h9.5A2.25 2.25 0 0 0 17 15.25v-5.5a2.25 2.25 0 0 0-2.25-2.25H14.5V6A4.5 4.5 0 0 0 10 1.5Zm2.75 6h-5.5V6a2.75 2.75 0 1 1 5.5 0v1.5Zm-2.75 4a1.25 1.25 0 0 1 .65 2.32v1.18a.65.65 0 0 1-1.3 0v-1.18A1.25 1.25 0 0 1 10 11.5Z" />
    </svg>
  );
}

type Positioned = GraphNode & {
  x: number;
  y: number;
  radius: number;
  degree: number;
  labelX: number;
  labelY: number;
  labelAnchor: "start" | "middle" | "end";
  showLabel: boolean;
};

/**
 * Places the best-connected nodes on an inner ring and the rest on an outer
 * ring. Labels are pushed radially: outward on the outer ring, toward the
 * centre on the inner ring, so neighbouring labels do not collide.
 */
function ringLayout(nodes: GraphNode[], edges: GraphEdge[]): Positioned[] {
  const degree = new Map<string, number>();
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }
  const weight = (node: GraphNode) => (degree.get(node.id) ?? 0) * 2 + node.mentions;
  const sorted = [...nodes].sort((a, b) => weight(b) - weight(a));
  const inner = sorted.slice(0, Math.min(6, sorted.length));
  const outer = sorted.slice(inner.length);
  const cx = 480;
  const cy = 300;

  const place = (items: GraphNode[], ring: "inner" | "outer"): Positioned[] =>
    items.map((node, i) => {
      const angle = (i / Math.max(1, items.length)) * Math.PI * 2 - Math.PI / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const rx = ring === "inner" ? 142 : 330;
      const ry = ring === "inner" ? 112 : 218;
      const x = cx + cos * rx;
      const y = cy + sin * ry;
      const deg = degree.get(node.id) ?? 0;
      const radius = Math.min(20, 7.5 + Math.sqrt(node.mentions + deg) * 2.2);
      const gap = radius + 6;
      let labelX: number;
      let labelY: number;
      let labelAnchor: "start" | "middle" | "end";
      if (ring === "outer") {
        if (cos > 0.2) {
          labelX = x + gap;
          labelY = y + 3;
          labelAnchor = "start";
        } else if (cos < -0.2) {
          labelX = x - gap;
          labelY = y + 3;
          labelAnchor = "end";
        } else {
          labelX = x;
          labelY = sin > 0 ? y + radius + 11 : y - radius - 4;
          labelAnchor = "middle";
        }
      } else if (cos > 0.2) {
        labelX = x - gap;
        labelY = y + 3;
        labelAnchor = "end";
      } else if (cos < -0.2) {
        labelX = x + gap;
        labelY = y + 3;
        labelAnchor = "start";
      } else {
        labelX = x;
        labelY = sin > 0 ? y - radius - 4 : y + radius + 11;
        labelAnchor = "middle";
      }
      return {
        ...node,
        x,
        y,
        radius,
        degree: deg,
        labelX,
        labelY,
        labelAnchor,
        // Keep the graph readable: label connected or repeated nodes, leave
        // single isolated mentions as dots with a hover title.
        showLabel: ring === "inner" || deg > 0 || node.mentions > 1,
      };
    });

  return [...place(inner, "inner"), ...place(outer, "outer")];
}

function shortLabel(label: string, max = 21) {
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

const PREVIEW_VERDICTS: Record<string, { box: string; badge: string; icon: string }> = {
  supported: {
    box: "border-emerald-200 bg-emerald-50/70",
    badge: "border-emerald-300 bg-emerald-100 text-emerald-900",
    icon: "✓",
  },
  partial: {
    box: "border-amber-200 bg-amber-50/70",
    badge: "border-amber-300 bg-amber-100 text-amber-900",
    icon: "◐",
  },
  insufficient_evidence: {
    box: "border-stone-300 bg-white/80",
    badge: "border-stone-300 bg-stone-100 text-stone-800",
    icon: "∅",
  },
};

function PreviewPrism({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) return null;
  const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
  const tone = value >= 0.75 ? "bg-[var(--teal)]" : value >= 0.5 ? "bg-amber-500" : "bg-rose-500";
  const text = value >= 0.75 ? "text-[var(--teal)]" : value >= 0.5 ? "text-amber-700" : "text-rose-700";
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--muted)]">
      Prism support
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-[var(--line)]">
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
      </span>
      <span className={`mono ${text}`}>{value.toFixed(2)}</span>
    </span>
  );
}

function PreviewQuoteCheck({
  match,
  similarity,
}: {
  match: "verbatim" | "near" | "none";
  similarity?: number | null;
}) {
  if (match === "verbatim") {
    return (
      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
        ✓ Quote matched verbatim
      </span>
    );
  }
  if (match === "near") {
    return (
      <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
        ≈ Near match{similarity ? ` ${Math.round(similarity * 100)}%` : ""} — compare with the page
      </span>
    );
  }
  return (
    <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
      ✕ Quote not found verbatim in the passage
    </span>
  );
}

export default function PreviewHome() {
  const [tab, setTab] = useState<OutputTab>("document");
  const [pageNum, setPageNum] = useState(1);
  const [askIndex, setAskIndex] = useState(0);

  const activePage = data.pages.find((page) => page.page_num === pageNum) ?? data.pages[0];
  const activeAsk = data.ask_examples[askIndex] ?? data.ask_examples[0];
  const graphPoints = ringLayout(data.graph.nodes, data.graph.edges);
  const graphPointMap = new Map(graphPoints.map((point) => [point.id, point]));
  const verifiedClaims = data.claims.filter((claim) => claim.passage_verified).length;
  const capturedOn = new Date(data.generated_at).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

  return (
    <div>
      {/* Hero */}
      <section className="mx-auto max-w-6xl px-4 pb-4 pt-12 sm:px-6 sm:pt-16">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-white/70 px-3 py-1 text-xs font-medium text-[var(--muted)]">
            <span className="pulse-soft h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
            Preview build · read-only · full site opens at launch
          </span>
          <h1 className="mt-5 text-4xl font-bold leading-[1.08] tracking-tight text-balance sm:text-5xl">
            Search India&apos;s public documents.
            <span className="block text-[var(--accent)]">See where each result comes from.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-[var(--muted)] sm:text-lg">
            TRACE is a community repository of India&apos;s laws, budgets, scheme guidelines and reports.
            Sarvam AI reads each page in its original language, translates on demand, makes every passage
            searchable, and links claims, entities and relationships back to the page and quote they came from.
          </p>

          <div className="mx-auto mt-8 flex max-w-2xl flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <input
                disabled
                className="search-input cursor-not-allowed pr-24 opacity-80"
                placeholder="Search across documents — opening at launch"
                aria-label="Search is locked in this preview"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--background)] px-2.5 py-1 text-[11px] font-semibold text-[var(--muted)]">
                <LockIcon className="h-3 w-3" /> Locked
              </span>
            </div>
            <button type="button" disabled className="btn btn-primary shrink-0 px-6 py-3">
              Search
            </button>
          </div>
          <p className="mt-2 text-xs text-[var(--muted)]">
            Nothing on this page accepts uploads or calls the API. The sample below is captured output from the working build.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <a href="#output" className="btn btn-accent px-5 py-3">
              See real output ↓
            </a>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="btn px-5 py-3">
              View the code on GitHub ↗
            </a>
          </div>
        </div>
      </section>

      {/* Why */}
      <section className="mx-auto max-w-6xl px-4 pt-14 sm:px-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">The problem</p>
        <h2 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Public, but not usable</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {[
            {
              title: "Scattered across PDFs",
              body: "An Act, the rules under it, the scheme guideline and the budget line that funds it live in different files on different sites — often scans, often hundreds of pages.",
            },
            {
              title: "Written in many languages",
              body: "A central guideline is in English; the state circular about it is in Hindi, Tamil, Bengali or Odia. Searching and reading across them is hard.",
            },
            {
              title: "Answers without receipts",
              body: "A summary you cannot check against the source page is not good enough for laws, budgets and entitlements. Generic search gives links; chatbots give confident guesses.",
            },
          ].map((item) => (
            <div key={item.title} className="card p-5">
              <h3 className="text-base font-bold">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">{item.body}</p>
            </div>
          ))}
        </div>
        <p className="mt-5 max-w-3xl text-sm leading-relaxed text-[var(--muted)]">
          TRACE&apos;s answer is structural: every extracted item stores the document, page, quoted passage, method and
          uncertainty alongside it. Originals are never overwritten, and the software never marks anything as verified —
          only a person can do that.
        </p>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto max-w-6xl scroll-mt-20 px-4 pt-16 sm:px-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">How it works</p>
        <h2 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">From a public PDF to cited knowledge</h2>
        <p className="mt-2 max-w-2xl text-sm text-[var(--muted)]">
          One pipeline, with a Sarvam model at each step. All six steps run in the working build today.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {STEPS.map((step) => (
            <div key={step.n} className="card flex flex-col p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="mono text-xs font-semibold text-[var(--accent)]">{step.n}</span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                    step.status === "Working in the build"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-amber-200 bg-amber-50 text-amber-900"
                  }`}
                >
                  {step.status}
                </span>
              </div>
              <h3 className="mt-3 text-base font-bold">{step.title}</h3>
              <p className="mt-1.5 flex-1 text-[13px] leading-relaxed text-[var(--muted)]">{step.body}</p>
              <div className="mono mt-4 self-start rounded-md bg-[var(--background)] px-2 py-1 text-[10px] font-medium uppercase tracking-wide text-[var(--muted)]">
                {step.tag}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Real output */}
      <section id="output" className="mx-auto max-w-6xl scroll-mt-20 px-4 pt-16 sm:px-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">Sample output</p>
        <h2 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">What TRACE already produces</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[var(--muted)]">
          Not mocked data. {stats.documents} real public documents — Union Budget papers and the Finance Minister&apos;s Budget
          Speech, RBI monetary policy statements, the Right to Information Act, the National Food Security Act, the DPDP
          Act, PM-KISAN guidelines, state government orders in Marathi and Tamil (including image-only scans), and a G20
          declaration — processed end to end with Sarvam Document AI, EmbeddingGemma 2, Sarvam 105B and Sarvam Prism. The
          viewer below shows the Hindi Budget at a Glance; it is published officially in English too, so its official text
          is used and no machine translation is needed. The Ask tab shows recorded answers from the research agent across
          the corpus, including one where it reports insufficient evidence. Snapshot captured {capturedOn}.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "Documents", value: stats.documents, hint: "real public documents" },
            { label: "Pages processed", value: stats.pages, hint: "OCR’d with layout blocks" },
            { label: "Searchable chunks", value: stats.chunks, hint: "768-dim embeddings" },
            { label: "Claims extracted", value: stats.claims, hint: "each tied to a page and quote" },
          ].map((item) => (
            <div key={item.label} className="card px-4 py-4 text-center">
              <div className="text-3xl font-bold tracking-tight">{item.value}</div>
              <div className="mt-1 text-sm font-medium">{item.label}</div>
              <div className="mt-0.5 text-[11px] text-[var(--muted)]">{item.hint}</div>
            </div>
          ))}
        </div>

        <div className="card mt-5 overflow-hidden p-0">
          {/* Document bar */}
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] px-4 py-4 sm:px-5">
            <div className="min-w-0">
              <div className="text-base font-semibold leading-snug">{doc.title}</div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--muted)]">
                <span>{doc.page_count} pages</span>
                <span>·</span>
                <span>{doc.chunk_count} chunks</span>
                <span>·</span>
                <span>{languageLabel(doc.language_code)}</span>
                <span>·</span>
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-900">needs review</span>
                {doc.has_official_en && (
                  <>
                    <span>·</span>
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                      official bilingual
                    </span>
                  </>
                )}
                <span>·</span>
                <span>contributed by {doc.contributor_name ?? "anonymous"}</span>
              </div>
            </div>
            {doc.source_url && (
              <a
                href={doc.source_url}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 text-xs font-semibold text-[var(--accent)] hover:underline"
              >
                Official source ↗
              </a>
            )}
          </div>

          {/* Tabs */}
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] bg-white/50 px-4 py-3 sm:px-5">
            {OUTPUT_TABS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`tab ${tab === key ? "tab-active" : "border-[var(--line)] bg-white/60"}`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="p-4 sm:p-5">
            {tab === "document" && activePage && (
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  {data.pages.map((page) => (
                    <button
                      key={page.page_num}
                      type="button"
                      onClick={() => setPageNum(page.page_num)}
                      className={`tab mono ${pageNum === page.page_num ? "tab-active" : "border-[var(--line)] bg-white/60"}`}
                    >
                      Page {page.page_num}
                    </button>
                  ))}
                  <span className="ml-auto text-[11px] text-[var(--muted)]">
                    {languageLabel(activePage.language_code)}
                    {activePage.script_code ? ` · ${SCRIPT_NAMES[activePage.script_code] ?? activePage.script_code} script` : ""} ·{" "}
                    {activePage.chars.toLocaleString("en-IN")} characters
                  </span>
                </div>
                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <div className="rounded-xl border border-[var(--line)] bg-white/70 p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Extracted text · page {activePage.page_num} (OCR)
                    </div>
                    <div className="doc-text mt-2 max-h-[380px] overflow-y-auto pr-2 text-sm">{activePage.text}</div>
                  </div>
                  {doc.has_official_en ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          Official text · English + Hindi
                        </div>
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                          No machine translation needed
                        </span>
                      </div>
                      <p className="mt-3 text-sm leading-relaxed">
                        The Ministry of Finance publishes this document in both Hindi and English. TRACE keeps the Hindi page
                        text exactly as extracted by Document AI and uses the official English edition for English — it does
                        not spend a machine-translation call on a document that already has an official translation.
                      </p>
                      <p className="mt-3 text-[13px] leading-relaxed text-[var(--muted)]">
                        Machine translation (Mayura) is kept for the documents that actually need it: state-language orders
                        and circulars with no official English edition. Those pages get a clear{" "}
                        <span className="font-semibold text-violet-800">Machine translation — review against original</span>{" "}
                        label, and the extracted original is never overwritten.
                      </p>
                      <p className="mt-3 rounded-lg border border-[var(--line)] bg-white/70 p-3 text-xs leading-relaxed text-[var(--muted)]">
                        Why it matters: machine translation can quietly change figures and names. On this very page, an early
                        Mayura pass rendered a budget figure differently from the original and slipped a stray character from
                        another script into the sentence. The official bilingual text avoids that risk entirely.
                      </p>
                      {doc.official_en_url && (
                        <a
                          href={doc.official_en_url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-3 inline-flex text-xs font-semibold text-[var(--accent)] hover:underline"
                        >
                          Official English edition ↗
                        </a>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[var(--line)] bg-white/70 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          English translation · Mayura (machine)
                        </div>
                        <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-800">
                          Machine translation — review against original
                        </span>
                      </div>
                      {activePage.translation_text ? (
                        <div className="doc-text mt-2 max-h-[380px] overflow-y-auto pr-2 text-sm">{activePage.translation_text}</div>
                      ) : (
                        <p className="mt-2 text-sm text-[var(--muted)]">
                          Not translated yet — the working build translates a regional-language page on demand and caches it.
                        </p>
                      )}
                      <p className="mt-3 text-[11px] text-[var(--muted)]">
                        Used only when no official English edition exists. Translation is stored separately; the extracted
                        original is never overwritten.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === "claims" && (
              <div>
                <p className="text-xs text-[var(--muted)]">
                  {data.claims.length} claims extracted by Sarvam 105B from {doc.page_count} pages ·{" "}
                  {verifiedClaims} passages matched verbatim in the page text · passage support scored by Sarvam Prism
                </p>
                <ol className="mt-3 max-h-[560px] space-y-3 overflow-y-auto pr-1">
                  {data.claims.map((claim) => (
                    <li key={claim.id} className="rounded-xl border border-[var(--line)] bg-white/70 p-4">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px]">
                        <span
                          className={`rounded-full border px-2 py-0.5 font-semibold uppercase tracking-wide ${
                            CLAIM_TYPE_CLASSES[claim.claim_type] ?? CLAIM_TYPE_CLASSES.other
                          }`}
                        >
                          {claim.claim_type}
                        </span>
                        <span className="mono rounded-md bg-[var(--background)] px-2 py-0.5 font-semibold text-[var(--muted)]">
                          page {claim.page_num}
                        </span>
                        <span className="text-[var(--muted)]">
                          passage support{" "}
                          <strong className="text-[var(--foreground)]">
                            {claim.support_probability !== null ? `${Math.round(claim.support_probability * 100)}%` : "n/a"}
                          </strong>{" "}
                          · Prism
                        </span>
                        {claim.passage_verified ? (
                          <span className="text-emerald-700">passage found on page</span>
                        ) : (
                          <span className="text-amber-700">passage not matched verbatim</span>
                        )}
                      </div>
                      <p className="mt-2 text-sm font-medium leading-snug">{claim.text}</p>
                      <blockquote className="mt-2 border-l-2 border-[var(--line)] pl-3 text-xs leading-relaxed text-[var(--muted)]">
                        “{claim.passage}”
                      </blockquote>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {tab === "entities" && (
              <div>
                <p className="text-xs text-[var(--muted)]">
                  {data.entities.length} entity mentions extracted by Sarvam 105B, each tied to its page and passage. Mentions are
                  not merged across documents.
                </p>
                <div className="mt-3 grid max-h-[560px] gap-3 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {data.entities.map((entity) => (
                    <div key={entity.id} className="rounded-xl border border-[var(--line)] bg-white/70 p-4">
                      <div className="flex items-start gap-2">
                        <span
                          className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ background: TYPE_COLORS[entity.entity_type] ?? TYPE_COLORS.other }}
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold leading-snug">{entity.name}</div>
                          <div className="mt-0.5 text-[11px] uppercase tracking-wide text-[var(--muted)]">
                            {entity.entity_type} · page {entity.page_num}
                            {entity.passage_verified ? "" : " · passage not matched"}
                          </div>
                        </div>
                      </div>
                      <p className="mt-2 line-clamp-4 text-xs leading-relaxed text-[var(--muted)]">“{entity.passage}”</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === "relationships" && (
              <div>
                <p className="text-xs text-[var(--muted)]">
                  {data.relationships.length} relationships extracted by Sarvam 105B. Each keeps the document, page and passage it
                  was stated on.
                </p>
                <div className="mt-3 max-h-[560px] space-y-3 overflow-y-auto pr-1">
                  {data.relationships.map((rel) => (
                    <div key={rel.id} className="rounded-xl border border-[var(--line)] bg-white/70 p-4">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        <span>{rel.source_name}</span>
                        <span className="mono rounded-md bg-[var(--background)] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--accent)]">
                          {rel.relation.replace(/_/g, " ")}
                        </span>
                        <span>{rel.target_name}</span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[var(--muted)]">
                        <span className="mono rounded-md bg-[var(--background)] px-2 py-0.5 font-semibold">page {rel.page_num}</span>
                        <span>
                          {rel.source_type} → {rel.target_type}
                        </span>
                        {rel.passage_verified ? (
                          <span className="text-emerald-700">passage found on page</span>
                        ) : (
                          <span className="text-amber-700">passage not matched verbatim</span>
                        )}
                        {rel.uncertainty && <span>Uncertainty: {rel.uncertainty}</span>}
                      </div>
                      <blockquote className="mt-2 border-l-2 border-[var(--line)] pl-3 text-xs leading-relaxed text-[var(--muted)]">
                        “{rel.passage}”
                      </blockquote>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === "graph" && (
              <div>
                <p className="text-xs text-[var(--muted)]">
                  {data.graph.nodes.length} most-connected graph nodes and {data.graph.edges.length} relationships across the
                  corpus
                  {data.graph.total_nodes && data.graph.total_nodes > data.graph.nodes.length
                    ? ` (of ${data.graph.total_nodes} nodes and ${data.graph.total_edges ?? 0} relationships in total)`
                    : ""}
                  . Ringed nodes are mentioned in more than one document
                  {data.graph.cross_document_nodes ? ` (${data.graph.cross_document_nodes} in total)` : ""} — the same name
                  grouped for display only, never merged in the database. In the full app the graph is interactive, with a
                  cross-document view, a document filter and click-through to every passage and edge source.
                </p>
                <div className="mt-3 overflow-hidden rounded-xl border border-[var(--line)] bg-[#fffdf8]">
                  <svg viewBox="0 0 960 610" className="block h-auto w-full" role="img" aria-label="Entity relationship graph">
                    {data.graph.edges.map((edge) => {
                      const a = graphPointMap.get(edge.source);
                      const b = graphPointMap.get(edge.target);
                      if (!a || !b) return null;
                      return (
                        <line
                          key={edge.id}
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          stroke="#cfc6b3"
                          strokeWidth="1.1"
                          strokeOpacity="0.7"
                        >
                          <title>
                            {a.label} — {edge.relation.replace(/_/g, " ")} — {b.label} (page {edge.page_num})
                          </title>
                        </line>
                      );
                    })}
                    {graphPoints.map((point) => (
                      <g key={point.id} transform={`translate(${point.x}, ${point.y})`}>
                        <title>
                          {point.label} · {point.type} · {point.mentions} mention{point.mentions === 1 ? "" : "s"}
                          {point.documents.length > 1 ? ` · in ${point.documents.length} documents` : ""}
                        </title>
                        {point.documents.length > 1 && (
                          <circle r={point.radius + 3} fill="none" stroke="#bf4718" strokeWidth="1.3" />
                        )}
                        <circle
                          r={point.radius}
                          fill={TYPE_COLORS[point.type] ?? TYPE_COLORS.other}
                          fillOpacity="0.88"
                          stroke="#fffdf8"
                          strokeWidth="1.6"
                        />
                      </g>
                    ))}
                    {graphPoints
                      .filter((point) => point.showLabel)
                      .map((point) => (
                        <text
                          key={`label-${point.id}`}
                          x={point.labelX}
                          y={point.labelY}
                          textAnchor={point.labelAnchor}
                          fontSize="9.2"
                          fontWeight="500"
                          fill="#181a20"
                          style={{ paintOrder: "stroke", stroke: "#fffdf8", strokeWidth: 2.8 }}
                        >
                          {shortLabel(point.label)}
                        </text>
                      ))}
                  </svg>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[var(--muted)]">
                  {Array.from(new Set(data.graph.nodes.map((node) => node.type))).map((type) => (
                    <span key={type} className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full" style={{ background: TYPE_COLORS[type] ?? TYPE_COLORS.other }} />
                      {type}
                    </span>
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[var(--muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-full border-[1.5px] border-[#bf4718]" />
                    ring = mentioned in more than one document
                  </span>
                  <span>Labels mark nodes linked by a relationship or mentioned more than once; isolated mentions stay as dots.</span>
                </div>
              </div>
            )}

            {tab === "search" && (
              <div>
                <p className="text-xs text-[var(--muted)]">
                  Semantic search results captured from the working build. The query is embedded with EmbeddingGemma 2 and matched
                  against every indexed chunk; each hit keeps its document and page.
                </p>
                <div className="mt-4 space-y-6">
                  {data.search_examples.map((example) => (
                    <div key={example.query}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Query</span>
                        <span className="rounded-lg border border-[var(--line)] bg-white px-2.5 py-1 text-sm font-medium">
                          {example.query}
                        </span>
                        <span className="text-[11px] text-[var(--muted)]">top {example.hits.length} hits</span>
                      </div>
                      <div className="mt-2 space-y-2">
                        {example.hits.map((hit) => (
                          <div
                            key={`${example.query}-${hit.title ?? doc.title}-${hit.page_num}-${hit.chunk_index}`}
                            className="rounded-xl border border-[var(--line)] bg-white/70 p-3"
                          >
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--muted)]">
                              <span className="font-semibold text-[var(--foreground)]">{hit.title ?? doc.title}</span>
                              <span className="mono rounded-md bg-[var(--background)] px-2 py-0.5 font-semibold">page {hit.page_num}</span>
                              <span>chunk {hit.chunk_index}</span>
                              <span>score {hit.score.toFixed(3)}</span>
                            </div>
                            <p className="mt-1.5 text-[13px] leading-relaxed">
                              {hit.text.length > 260 ? `${hit.text.slice(0, 260)}…` : hit.text}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === "ask" && activeAsk && (
              <div>
                <p className="text-xs leading-relaxed text-[var(--muted)]">
                  Recorded answers from the research agent in the working build: Sarvam 105B plans searches, reads pages and
                  writes the answer, and Sarvam Prism scores how well each quoted passage supports its statement. Pick a
                  recorded question to see its answer, the quotes checked against the page, and the tool trace. Asking new
                  questions is locked in this preview.
                </p>

                <div className="mt-3 flex flex-wrap gap-2">
                  {data.ask_examples.map((example, index) => {
                    const style = PREVIEW_VERDICTS[example.verdict] ?? PREVIEW_VERDICTS.insufficient_evidence;
                    const active = index === askIndex;
                    return (
                      <button
                        key={example.id}
                        type="button"
                        onClick={() => setAskIndex(index)}
                        className={`flex max-w-full items-start gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                          active
                            ? "border-[var(--accent)] bg-[var(--accent-soft)]/50 text-[var(--foreground)]"
                            : "border-[var(--line)] bg-white/60 text-[var(--muted)] hover:border-[var(--accent)]"
                        }`}
                      >
                        <span className={`mt-px shrink-0 font-bold ${active ? "text-[var(--accent)]" : ""}`}>{style.icon}</span>
                        <span>{example.question}</span>
                      </button>
                    );
                  })}
                </div>

                {(() => {
                  const verdict = PREVIEW_VERDICTS[activeAsk.verdict] ?? PREVIEW_VERDICTS.insufficient_evidence;
                  const cited = activeAsk.evidence.filter((item) => item.used_by.length > 0).length;
                  return (
                    <div className="mt-4 space-y-4">
                      <div className={`rounded-2xl border p-4 sm:p-5 ${verdict.box}`}>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${verdict.badge}`}>
                            <span aria-hidden>{verdict.icon}</span>
                            {activeAsk.verdict_label}
                          </span>
                          <span className="rounded-full border border-[var(--line)] bg-white/70 px-2.5 py-1 text-[11px] font-semibold text-[var(--muted)]">
                            Proposed · not human-verified
                          </span>
                          <span className="rounded-full border border-[var(--line)] bg-white/70 px-2.5 py-1 text-[11px] font-semibold text-[var(--muted)]">
                            Answered in {(activeAsk.total_ms / 1000).toFixed(1)} s · {activeAsk.trace.length} steps
                          </span>
                          <span className="mono ml-auto hidden text-[11px] text-[var(--muted)] sm:inline">
                            {activeAsk.models.planner} · {activeAsk.models.verifier} · {activeAsk.models.embeddings}
                          </span>
                        </div>
                        <p className="mt-2 text-sm font-semibold leading-relaxed">
                          <span className="font-normal text-[var(--muted)]">Q: </span>
                          {activeAsk.question}
                        </p>
                        <p className="mt-2 text-base font-semibold leading-relaxed sm:text-lg">{activeAsk.answer}</p>
                        {activeAsk.missing && (
                          <div className="mt-3 rounded-xl border border-amber-200/80 bg-white/70 p-3 text-[13px] leading-relaxed text-amber-900">
                            <span className="font-semibold">What the corpus does not show: </span>
                            {activeAsk.missing}
                          </div>
                        )}
                      </div>

                      {activeAsk.statements.length > 0 && (
                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                            Statements with receipts ({activeAsk.statements.length})
                          </div>
                          <ol className="mt-2 space-y-2.5">
                            {activeAsk.statements.map((statement, index) => {
                              const match =
                                statement.quote_match ?? (statement.quote_verified ? "verbatim" : "none");
                              return (
                                <li key={index} className="rounded-xl border border-[var(--line)] bg-white/70 p-4">
                                  <div className="flex gap-3">
                                    <span className="mono mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--foreground)] text-[11px] font-bold text-[#fffdf8]">
                                      {index + 1}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-sm font-semibold leading-relaxed">{statement.text}</p>
                                      {statement.quote && (
                                        <blockquote className="mt-2 rounded-r-lg border-l-2 border-[var(--accent)] bg-white/70 py-1.5 pl-3 pr-2 text-[13px] leading-relaxed text-[var(--muted)]">
                                          “{statement.quote}”
                                        </blockquote>
                                      )}
                                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                                        <PreviewQuoteCheck match={match} similarity={statement.quote_similarity} />
                                        <PreviewPrism value={statement.support_probability} />
                                      </div>
                                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                        <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                                          Source
                                        </span>
                                        {statement.citations.map((citation) => (
                                          <span
                                            key={`${citation.evidence_id}-${citation.document_id}-${citation.page_num}`}
                                            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--line)] bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--foreground)]"
                                          >
                                            <span className="mono text-[10px] text-[var(--accent)]">
                                              [{citation.evidence_id}]
                                            </span>
                                            <span className="truncate">{citation.document_title}</span>
                                            <span className="shrink-0 text-[var(--muted)]">· page {citation.page_num}</span>
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  </div>
                                </li>
                              );
                            })}
                          </ol>
                        </div>
                      )}

                      <p className="text-[11px] leading-relaxed text-[var(--muted)]">
                        {activeAsk.evidence.length} evidence item{activeAsk.evidence.length === 1 ? "" : "s"} collected, {cited}{" "}
                        cited in the answer. Prism scores how well the quoted passage supports a statement — a signal, never an
                        automatic verdict.
                      </p>

                      <details className="rounded-xl border border-[var(--line)] bg-white/70 p-4">
                        <summary className="cursor-pointer text-sm font-semibold text-[var(--foreground)]">
                          Tool trace · {activeAsk.trace.length} steps · {activeAsk.total_ms} ms
                        </summary>
                        <ol className="mt-3 space-y-2.5">
                          {activeAsk.trace.map((step) => (
                            <li key={step.step} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs leading-relaxed">
                              <span className="mono text-[11px] font-bold text-[var(--muted)]">{step.step}.</span>
                              <span className="mono rounded-md border border-[var(--line)] bg-[var(--background)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                                {step.tool}
                              </span>
                              {step.status !== "ok" && (
                                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800">
                                  {step.status}
                                </span>
                              )}
                              <span className="mono text-[10px] text-[var(--muted)]">{step.duration_ms} ms</span>
                              <span className="w-full text-[var(--muted)] sm:w-auto sm:flex-1">{step.summary}</span>
                            </li>
                          ))}
                        </ol>
                      </details>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[var(--muted)]">
          Prism support scores and verbatim passage matches are signals, not verdicts. The document stays{" "}
          <strong>needs review</strong> until a person checks it.
        </p>
      </section>

      {/* Trust */}
      <section className="mx-auto max-w-6xl px-4 pt-16 sm:px-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">How it stays reliable</p>
        <h2 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Receipts, not guesses</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              title: "Every item keeps its receipt",
              body: "Each claim, entity and relationship stores its document, page, quoted passage, extraction method and uncertainty.",
            },
            {
              title: "Quotes are checked against the page",
              body: "A passage is marked as matched only when it appears verbatim in the extracted page text. If it doesn’t, that is shown too.",
            },
            {
              title: "Scores advise, people decide",
              body: "Sarvam Prism estimates how well a passage supports a claim. It sits next to the claim as a signal — never an automatic verdict.",
            },
            {
              title: "Nothing is auto-verified",
              body: "Extraction only proposes. An item becomes verified through a person’s explicit approval in the review flow, and a document reaches community verified only when every extracted item is approved.",
            },
          ].map((item) => (
            <div key={item.title} className="card p-5">
              <h3 className="text-sm font-bold leading-snug">{item.title}</h3>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--muted)]">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Roadmap */}
      <section id="roadmap" className="mx-auto max-w-6xl scroll-mt-20 px-4 pt-16 sm:px-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">Status</p>
        <h2 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">What&apos;s working and what&apos;s next</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="card p-6">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-600" />
              <h3 className="text-base font-bold">Working in the build today</h3>
            </div>
            <ul className="mt-4 space-y-2.5">
              {LIVE_NOW.map((item) => (
                <li key={item} className="flex gap-2.5 text-[13px] leading-relaxed">
                  <span className="mt-0.5 shrink-0 font-bold text-emerald-700">✓</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="card p-6">
            <div className="flex items-center gap-2">
              <span className="pulse-soft h-2 w-2 rounded-full bg-[var(--accent)]" />
              <h3 className="text-base font-bold">Opening at launch</h3>
            </div>
            <ul className="mt-4 space-y-2.5">
              {AT_LAUNCH.map((item) => (
                <li key={item} className="flex gap-2.5 text-[13px] leading-relaxed">
                  <span className="mt-0.5 shrink-0 font-bold text-[var(--accent)]">→</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <p className="mt-5 rounded-lg border border-[var(--line)] bg-[var(--background)] p-3 text-xs leading-relaxed text-[var(--muted)]">
              This preview is read-only while public contributions, accounts and upload limits are being finished. The backend
              and app run locally and the full code is already public.
            </p>
          </div>
        </div>

        <div className="card mt-6 flex flex-col items-start justify-between gap-5 bg-[#181a20] p-7 text-[#fffdf8] sm:flex-row sm:items-center">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold">
              <LockIcon className="h-4 w-4" /> This preview is read-only
            </h2>
            <p className="mt-1 max-w-xl text-sm text-[#cfcabb]">
              Uploads, new questions, search, translation, extraction and review are switched off here. The captured output
              above was recorded from the working build — follow the repository to try the full app when it opens.
            </p>
          </div>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="btn btn-accent shrink-0 px-5 py-3">
            View on GitHub ↗
          </a>
        </div>
      </section>
    </div>
  );
}
