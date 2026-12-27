"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  apiGet,
  apiPost,
  AskEvidence,
  AskRecentItem,
  AskResponse,
  AskStatement,
  AskTraceStep,
  LANGUAGE_NAMES,
} from "@/lib/api";

const EXAMPLES = [
  "What does the DPDP Act 2023 say about data fiduciaries?",
  "केंद्रीय बजट 2026-27 में कुल व्यय का अनुमान कितना है?",
  "What share of the New India Literacy Programme does the Tamil Nadu government fund?",
  "What does the Maharashtra government order say about residence policy for government employees in Mumbai?",
  "What do the DPDP Act 2023 and the PIB explainer on the draft DPDP rules say about consent?",
  "What is the current RBI repo rate?",
];

const WAITING_LINES = [
  "Searching the corpus by meaning…",
  "The planner is deciding whether it needs more evidence…",
  "Reading pages and checking the extracted graph…",
  "Copying verbatim quotes and checking them against the page…",
  "Prism is scoring how well each quote supports its statement…",
];

const VERDICT_STYLE: Record<string, { box: string; badge: string; icon: string; hint: string }> = {
  supported: {
    box: "border-emerald-200 bg-emerald-50/70",
    badge: "border-emerald-300 bg-emerald-100 text-emerald-900",
    icon: "✓",
    hint: "The evidence in the corpus directly answers the question. Each statement below cites the passage it rests on.",
  },
  partial: {
    box: "border-amber-200 bg-amber-50/70",
    badge: "border-amber-300 bg-amber-100 text-amber-900",
    icon: "◐",
    hint: "The corpus answers part of the question, or the sources only go so far. Check what is marked as missing.",
  },
  insufficient_evidence: {
    box: "border-stone-300 bg-white/80",
    badge: "border-stone-300 bg-stone-100 text-stone-800",
    icon: "∅",
    hint: "TRACE only states what a passage supports. Nothing retrieved from the corpus backs an answer here, so it says so instead of guessing.",
  },
};

const TOOL_STYLE: Record<string, { label: string; className: string }> = {
  search_corpus: { label: "search_corpus", className: "bg-teal-50 text-teal-800 border-teal-200" },
  graph_lookup: { label: "graph_lookup", className: "bg-violet-50 text-violet-800 border-violet-200" },
  read_page: { label: "read_page", className: "bg-sky-50 text-sky-800 border-sky-200" },
  plan: { label: "plan · 105B", className: "bg-orange-50 text-orange-800 border-orange-200" },
  synthesis: { label: "synthesis · 105B", className: "bg-orange-50 text-orange-800 border-orange-200" },
  prism_verify: { label: "prism_verify", className: "bg-emerald-50 text-emerald-800 border-emerald-200" },
};

function languageName(code: string | null) {
  if (!code) return "Unknown language";
  return LANGUAGE_NAMES[code] ?? code;
}

function SupportMeter({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) {
    return <span className="text-xs font-medium text-[var(--muted)]">Prism support not available</span>;
  }
  const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
  const tone = value >= 0.75 ? "bg-[var(--teal)]" : value >= 0.5 ? "bg-amber-500" : "bg-rose-500";
  const text = value >= 0.75 ? "text-[var(--teal)]" : value >= 0.5 ? "text-amber-700" : "text-rose-700";
  return (
    <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--muted)]" title="Sarvam Prism probability that the quoted passage states or directly supports the statement. A signal, not a verdict.">
      Prism support
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--line)]">
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
      </span>
      <span className={`mono ${text}`}>{value.toFixed(2)}</span>
    </span>
  );
}

function QuoteCheck({ statement }: { statement: AskStatement }) {
  const match = statement.quote_match ?? (statement.quote_verified ? "verbatim" : "none");
  if (match === "verbatim") {
    return (
      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
        ✓ Quote matched verbatim
      </span>
    );
  }
  if (match === "near") {
    const pct = statement.quote_similarity ? ` ${Math.round(statement.quote_similarity * 100)}%` : "";
    return (
      <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
        ≈ Near match{pct} — spelling or OCR difference, compare with the page
      </span>
    );
  }
  return (
    <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
      ✕ Quote not found verbatim in the passage — check the page
    </span>
  );
}

function StatementCard({ index, statement }: { index: number; statement: AskStatement }) {
  const lowSupport = statement.support_probability !== null && statement.support_probability < 0.5;
  return (
    <li className="card p-4 sm:p-5">
      <div className="flex gap-3">
        <span className="mono mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--foreground)] text-[11px] font-bold text-[#fffdf8]">
          {index}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-relaxed">{statement.text}</p>

          {statement.quote && (
            <blockquote className="mt-3 rounded-r-lg border-l-2 border-[var(--accent)] bg-white/70 py-2 pl-3 pr-2 text-[13px] leading-relaxed text-[var(--muted)]">
              “{statement.quote}”
            </blockquote>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <QuoteCheck statement={statement} />
            <SupportMeter value={statement.support_probability} />
          </div>
          {lowSupport && (
            <p className="mt-2 text-[11px] font-medium text-rose-700">
              Prism scored this passage low for the statement. Read the source page before relying on it — this is common when the
              statement and the quoted passage are in different languages.
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Source</span>
            {statement.citations.map((citation) => (
              <Link
                key={`${citation.evidence_id}-${citation.document_id}-${citation.page_num}`}
                href={`/documents/${citation.document_id}?page=${citation.page_num}`}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--line)] bg-white px-2.5 py-1 text-xs font-semibold text-[var(--foreground)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                <span className="mono text-[10px] text-[var(--accent)]">[E{citation.evidence_id.replace(/^E/i, "")}]</span>
                <span className="truncate">{citation.document_title}</span>
                <span className="shrink-0 text-[var(--muted)]">· page {citation.page_num} ↗</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </li>
  );
}

function EvidenceCard({ evidence }: { evidence: AskEvidence }) {
  const [open, setOpen] = useState(false);
  const long = evidence.text.length > 420;
  const kindLabel =
    evidence.kind === "relationship"
      ? "relationship"
      : evidence.kind === "page"
        ? "full page"
        : "passage";
  return (
    <li className="rounded-xl border border-[var(--line)] bg-white/75 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mono flex h-6 min-w-6 items-center justify-center rounded-full bg-[var(--accent-soft)] px-1.5 text-[11px] font-bold text-[var(--accent)]">
          {evidence.number}
        </span>
        <span className="rounded-full border border-[var(--line)] bg-[var(--background)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
          {kindLabel}
        </span>
        <Link
          href={`/documents/${evidence.document_id}?page=${evidence.page_num}`}
          className="text-sm font-semibold text-[var(--foreground)] hover:text-[var(--accent)] hover:underline"
        >
          {evidence.document_title} · page {evidence.page_num} ↗
        </Link>
        <span className="text-[11px] font-medium text-[var(--muted)]">{languageName(evidence.language_code)}</span>
        {evidence.score !== null && (
          <span className="mono ml-auto text-[11px] text-[var(--muted)]" title="Cosine similarity to the search query">
            sim {evidence.score.toFixed(2)}
          </span>
        )}
      </div>
      {evidence.used_by.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {evidence.used_by.map((n) => (
            <span key={n} className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
              cited by statement {n}
            </span>
          ))}
        </div>
      )}
      <p className={`mt-2 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[var(--muted)] ${!open && long ? "line-clamp-6" : ""}`}>
        {evidence.text}
      </p>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="mt-1 text-xs font-semibold text-[var(--accent)] hover:underline"
        >
          {open ? "Show less" : "Show full passage"}
        </button>
      )}
    </li>
  );
}

function TraceRow({ step }: { step: AskTraceStep }) {
  const style = TOOL_STYLE[step.tool] ?? { label: step.tool, className: "bg-stone-100 text-stone-700 border-stone-200" };
  const argText = Object.entries(step.args ?? {})
    .map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
    .join(" · ");
  const hasOutput = step.output !== null && step.output !== undefined;
  return (
    <li className="relative pl-6">
      <span className="absolute left-0 top-1.5 flex h-4 w-4 items-center justify-center rounded-full border border-[var(--line)] bg-white text-[9px] font-bold text-[var(--muted)]">
        {step.step}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`mono rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${style.className}`}>{style.label}</span>
        {step.status !== "ok" && (
          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800">
            {step.status}
          </span>
        )}
        <span className="mono ml-auto text-[11px] text-[var(--muted)]">{step.duration_ms} ms</span>
      </div>
      <p className="mt-1 text-[13px] leading-relaxed text-[var(--foreground)]">{step.summary}</p>
      {argText && <p className="mono mt-0.5 break-words text-[11px] leading-relaxed text-[var(--muted)]">{argText}</p>}
      {hasOutput && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[11px] font-semibold text-[var(--accent)]">Step output</summary>
          <pre className="mono mt-1 max-h-56 overflow-auto rounded-lg border border-[var(--line)] bg-white/80 p-2.5 text-[11px] leading-relaxed text-[var(--muted)]">
            {JSON.stringify(step.output, null, 2)}
          </pre>
        </details>
      )}
    </li>
  );
}

export default function AskPage() {
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [waitingIndex, setWaitingIndex] = useState(0);
  const [result, setResult] = useState<AskResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<AskRecentItem[]>([]);
  const resultRef = useRef<HTMLDivElement>(null);

  const loadRecent = useCallback(() => {
    apiGet<{ questions: AskRecentItem[] }>("/api/ask/recent?limit=8")
      .then((data) => setRecent(data.questions))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadRecent();
  }, [loadRecent]);

  useEffect(() => {
    if (!asking) return;
    setWaitingIndex(0);
    const timer = window.setInterval(() => {
      setWaitingIndex((index) => Math.min(index + 1, WAITING_LINES.length - 1));
    }, 2400);
    return () => window.clearInterval(timer);
  }, [asking]);

  const runAsk = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (text.length < 3 || asking) return;
      setQuestion(text);
      setAsking(true);
      setError(null);
      try {
        const data = await apiPost<AskResponse>("/api/ask", { question: text });
        setResult(data);
        loadRecent();
        window.setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
      } catch (err) {
        if (err instanceof ApiError) {
          setError(err.message);
        } else {
          setError(err instanceof Error ? err.message : "The question could not be answered right now.");
        }
      } finally {
        setAsking(false);
      }
    },
    [asking, loadRecent],
  );

  const cited = result ? result.evidence.filter((item) => item.used_by.length > 0) : [];
  const others = result ? result.evidence.filter((item) => item.used_by.length === 0) : [];
  const verdict = result ? VERDICT_STYLE[result.verdict] ?? VERDICT_STYLE.insufficient_evidence : null;

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">Research agent</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">Ask the corpus</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[var(--muted)]">
          Sarvam 105B plans searches, reads pages and writes the answer; Prism scores how well each quoted passage supports it. Every
          statement cites the document, page and passage it came from — and when the corpus does not contain the answer, TRACE says
          so instead of guessing.
        </p>
      </div>

      <form
        className="mt-6"
        onSubmit={(e) => {
          e.preventDefault();
          runAsk(question);
        }}
      >
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            className="search-input"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. What does the DPDP Act 2023 say about data fiduciaries?"
            aria-label="Ask a question about the corpus"
            maxLength={500}
            disabled={asking}
          />
          <button type="submit" className="btn btn-primary shrink-0 px-6 py-3" disabled={asking || question.trim().length < 3}>
            {asking ? "Researching…" : "Ask"}
          </button>
        </div>
      </form>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Try</span>
        {EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            disabled={asking}
            onClick={() => runAsk(example)}
            className="rounded-full border border-[var(--line)] bg-white/60 px-3 py-1.5 text-left text-xs text-[var(--muted)] transition hover:border-[var(--accent)] hover:text-[var(--foreground)] disabled:opacity-50"
          >
            {example}
          </button>
        ))}
      </div>

      {asking && (
        <div className="card mt-6 flex items-center gap-4 p-5">
          <span className="inline-block h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-[var(--line)] border-t-[var(--accent)]" />
          <div>
            <p className="text-sm font-semibold">{WAITING_LINES[waitingIndex]}</p>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              A question usually takes 5–15 seconds: the agent may search more than once before it answers. The same question again is
              answered from cache instantly.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="card mt-6 border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">
          <p className="font-semibold">The question was not answered</p>
          <p className="mt-1">{error}</p>
        </div>
      )}

      {result && verdict && (
        <div ref={resultRef} className="mt-8 scroll-mt-20 space-y-8">
          {/* Verdict + answer */}
          <section className={`rounded-2xl border p-5 sm:p-6 ${verdict.box}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${verdict.badge}`}>
                <span aria-hidden>{verdict.icon}</span>
                {result.verdict_label}
              </span>
              <span className="rounded-full border border-[var(--line)] bg-white/70 px-2.5 py-1 text-[11px] font-semibold text-[var(--muted)]">
                Proposed · not human-verified
              </span>
              <span className="rounded-full border border-[var(--line)] bg-white/70 px-2.5 py-1 text-[11px] font-semibold text-[var(--muted)]">
                {result.cached ? "Answered from cache" : `Answered in ${(result.total_ms / 1000).toFixed(1)} s`}
              </span>
              <span className="mono ml-auto hidden text-[11px] text-[var(--muted)] sm:inline">
                {result.models.planner} · {result.models.verifier} · {result.models.embeddings}
              </span>
            </div>

            <p className="mt-1.5 text-xs text-[var(--muted)]">Q: {result.question}</p>
            <p className="mt-3 text-lg font-semibold leading-relaxed sm:text-xl">{result.answer}</p>
            <p className="mt-3 text-[13px] leading-relaxed text-[var(--muted)]">{verdict.hint}</p>

            {result.missing && (
              <div className="mt-4 rounded-xl border border-amber-200/80 bg-white/70 p-3 text-[13px] leading-relaxed text-amber-900">
                <span className="font-semibold">What the corpus does not show: </span>
                {result.missing}
              </div>
            )}
          </section>

          {/* Statements */}
          {result.statements.length > 0 && (
            <section>
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold tracking-tight">Statements with receipts</h2>
                  <p className="mt-0.5 text-sm text-[var(--muted)]">
                    Each statement points at a quoted passage; the quote is checked against the extracted page text and scored by Prism.
                  </p>
                </div>
              </div>
              <ol className="space-y-3">
                {result.statements.map((statement, index) => (
                  <StatementCard key={index} index={index + 1} statement={statement} />
                ))}
              </ol>
            </section>
          )}

          {/* Evidence */}
          <section>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold tracking-tight">Evidence</h2>
                <p className="mt-0.5 text-sm text-[var(--muted)]">
                  {result.evidence.length} item{result.evidence.length === 1 ? "" : "s"} collected, {cited.length} cited in the answer.
                  Numbers match the [E#] citations above; every card opens the exact page.
                </p>
              </div>
            </div>
            {cited.length === 0 ? (
              <div className="card p-5 text-sm text-[var(--muted)]">
                No passage in the retrieved evidence was strong enough to support a statement. The passages the agent looked at are
                listed below so you can judge for yourself.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {cited.map((item) => (
                  <EvidenceCard key={item.id} evidence={item} />
                ))}
              </ul>
            )}
            {others.length > 0 && (
              <details className="card mt-3 p-4" open={cited.length === 0}>
                <summary className="cursor-pointer text-sm font-semibold text-[var(--foreground)]">
                  Also retrieved but not cited ({others.length})
                </summary>
                <ul className="mt-3 space-y-2.5">
                  {others.map((item) => (
                    <EvidenceCard key={item.id} evidence={item} />
                  ))}
                </ul>
              </details>
            )}
          </section>

          {/* Tool trace */}
          <section className="card p-5 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold tracking-tight">How the agent worked</h2>
                <p className="mt-0.5 text-sm text-[var(--muted)]">
                  Every tool call, planner decision and verification step, in order.
                </p>
              </div>
              <span className="mono text-xs text-[var(--muted)]">
                {result.trace.length} steps · {result.total_ms} ms
              </span>
            </div>
            <ol className="mt-4 space-y-3.5 border-l border-[var(--line)] pl-3.5">
              {result.trace.map((step) => (
                <TraceRow key={step.step} step={step} />
              ))}
            </ol>
          </section>

          <p className="text-xs leading-relaxed text-[var(--muted)]">
            Answers are proposals, not verified facts. Prism scores how well the quoted passage supports a statement — it is shown,
            never used to auto-accept or auto-reject. Always open the cited page to check the original wording.
          </p>
        </div>
      )}

      {recent.length > 0 && (
        <section className="mt-12 border-t border-[var(--line)] pt-6">
          <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)]">Recently asked</h2>
          <ul className="mt-3 space-y-2">
            {recent.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={asking}
                  onClick={() => runAsk(item.question)}
                  className="flex w-full flex-col gap-1 rounded-xl border border-[var(--line)] bg-white/60 px-4 py-3 text-left transition hover:border-[var(--accent)] disabled:opacity-50 sm:flex-row sm:items-center sm:gap-3"
                >
                  <span className="text-sm font-semibold">{item.question}</span>
                  <span className="text-xs text-[var(--muted)] sm:ml-auto sm:shrink-0">{item.verdict_label}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
