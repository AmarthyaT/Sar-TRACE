"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import {
  apiGet,
  apiPost,
  DocumentDetail,
  DocumentKnowledge,
  DocumentPage as ExtractedPage,
  formatBytes,
  formatDate,
  formatNumber,
  itemStatusMeta,
  languageLabel,
  REVIEW_ACTION_LABELS,
  ReviewAction,
} from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";

type TranslateResponse = {
  page_num: number;
  original_language: string | null;
  translation_language: string | null;
  original_text: string;
  translation_text: string | null;
  translated_at: string | null;
  note: string;
};

const STEP_LABELS: Record<string, string> = {
  contribution: "Contribution",
  extract: "Document AI Parse / OCR",
  language_identification: "Language identification",
  chunk: "Chunking",
  embed: "EmbeddingGemma 2 embeddings",
  index: "Indexing",
  pipeline: "Pipeline",
};

function isBusy(status: string) {
  return status === "submitted" || status === "processing";
}

const CLAIM_TYPE_CLASSES: Record<string, string> = {
  figure: "border-sky-200 bg-sky-50 text-sky-800",
  definition: "border-violet-200 bg-violet-50 text-violet-800",
  rule: "border-amber-200 bg-amber-50 text-amber-900",
  obligation: "border-rose-200 bg-rose-50 text-rose-800",
  fact: "border-stone-200 bg-stone-50 text-stone-700",
  other: "border-stone-200 bg-stone-50 text-stone-700",
};

function shorten(text: string, max = 130) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

type ReviewTargetType = "claim" | "entity" | "relationship";

// Human review controls for one extracted item: approve, flag or edit.
// The parent keeps the reviewer name and reloads the knowledge payload after
// each action so statuses, notes and the revision history stay in sync.
function ReviewControls({
  docId,
  targetType,
  targetId,
  status,
  currentText,
  reviews,
  reviewerName,
  onReviewed,
}: {
  docId: string;
  targetType: ReviewTargetType;
  targetId: number;
  status: string;
  currentText?: string;
  reviews: ReviewAction[];
  reviewerName: string;
  onReviewed: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"idle" | "flag" | "edit">("idle");
  const [note, setNote] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const meta = itemStatusMeta(status);
  const history = reviews.filter((r) => r.target_type === targetType && r.target_id === targetId);

  async function submit(action: "approve" | "flag" | "edit") {
    setBusy(true);
    setError(null);
    try {
      await apiPost(`/api/documents/${docId}/reviews`, {
        target_type: targetType,
        target_id: targetId,
        action,
        note: note.trim() || undefined,
        proposed_text: action === "edit" ? text : undefined,
        reviewer_name: reviewerName.trim() || undefined,
      });
      setMode("idle");
      setNote("");
      await onReviewed();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the review action");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t border-[var(--line)] pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.className}`}>{meta.label}</span>
        {status !== "verified" && (
          <button type="button" onClick={() => submit("approve")} disabled={busy} className="btn px-2.5 py-1 text-xs">
            Approve
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setError(null);
            setMode(mode === "flag" ? "idle" : "flag");
          }}
          disabled={busy}
          className="btn px-2.5 py-1 text-xs"
        >
          {mode === "flag" ? "Cancel flag" : status === "flagged" ? "Flag again…" : "Flag…"}
        </button>
        {targetType === "claim" && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              if (mode !== "edit") setText(currentText ?? "");
              setMode(mode === "edit" ? "idle" : "edit");
            }}
            disabled={busy}
            className="btn px-2.5 py-1 text-xs"
          >
            {mode === "edit" ? "Cancel edit" : "Edit claim…"}
          </button>
        )}
        {history.length > 0 && (
          <span className="text-[11px] text-[var(--muted)]">
            {history.length} review action{history.length === 1 ? "" : "s"} on this item
          </span>
        )}
      </div>

      {mode === "flag" && (
        <div className="mt-2 rounded-xl border border-[var(--line)] bg-[var(--background)] p-3">
          <label className="text-[11px] font-semibold" htmlFor={`flag-${targetType}-${targetId}`}>
            Why is this item wrong or unsupported?
          </label>
          <textarea
            id={`flag-${targetType}-${targetId}`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="e.g. The figure does not match the passage on page 2."
            className="input mt-1.5 w-full text-sm"
          />
          <div className="mt-2 flex items-center justify-end gap-2">
            <button type="button" className="btn px-2.5 py-1 text-xs" onClick={() => setMode("idle")} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-accent px-2.5 py-1 text-xs"
              onClick={() => submit("flag")}
              disabled={busy || note.trim().length < 3}
            >
              {busy ? "Saving…" : "Save flag"}
            </button>
          </div>
        </div>
      )}

      {mode === "edit" && (
        <div className="mt-2 rounded-xl border border-[var(--line)] bg-[var(--background)] p-3">
          <label className="text-[11px] font-semibold" htmlFor={`edit-${targetId}`}>
            Corrected claim text
          </label>
          <textarea
            id={`edit-${targetId}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            className="input mt-1.5 w-full text-sm"
          />
          <label className="mt-2 block text-[11px] font-semibold" htmlFor={`edit-note-${targetId}`}>
            Reason for the correction <span className="font-normal text-[var(--muted)]">(optional)</span>
          </label>
          <input
            id={`edit-note-${targetId}`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Read the figure from page 1 of the original."
            className="input mt-1 w-full text-sm"
          />
          <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--muted)]">
            The previous text is kept in the revision history and a corrected claim needs approval again. The original PDF,
            extracted page and quoted passage are not changed.
          </p>
          <div className="mt-2 flex items-center justify-end gap-2">
            <button type="button" className="btn px-2.5 py-1 text-xs" onClick={() => setMode("idle")} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-accent px-2.5 py-1 text-xs"
              onClick={() => submit("edit")}
              disabled={busy || text.trim().length < 5 || text.trim() === (currentText ?? "").trim()}
            >
              {busy ? "Saving…" : "Save correction"}
            </button>
          </div>
        </div>
      )}

      {error && <p className="mt-2 text-xs text-rose-700">{error}</p>}

      {history.length > 0 && (
        <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-[var(--muted)]">
          {history.map((r) => (
            <li key={r.id}>
              <strong className="text-[var(--foreground)]">{REVIEW_ACTION_LABELS[r.action] ?? r.action}</strong> by{" "}
              {r.reviewer_name} · {formatDate(r.created_at)}
              {r.action === "edit" && r.previous_text ? <> · was “{shorten(r.previous_text)}”</> : null}
              {r.note ? <> · {r.note}</> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DocumentClient() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const id = params.id;

  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<number>(() => {
    const p = Number(search.get("page"));
    return Number.isFinite(p) && p > 0 ? p : 1;
  });
  const [view, setView] = useState<"text" | "file">("text");
  const [translations, setTranslations] = useState<Record<number, TranslateResponse>>({});
  const [translating, setTranslating] = useState<number | null>(null);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [showEvents, setShowEvents] = useState(true);
  const [knowledge, setKnowledge] = useState<DocumentKnowledge | null>(null);
  const [knowledgeTab, setKnowledgeTab] = useState<"claims" | "entities" | "relationships">("claims");
  const [extracting, setExtracting] = useState(false);
  const [extractSince, setExtractSince] = useState<number | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [reviewerName, setReviewerName] = useState("");

  // Remember the reviewer's name locally so repeated actions are quicker.
  useEffect(() => {
    try {
      setReviewerName(window.localStorage.getItem("trace-reviewer-name") ?? "");
    } catch {
      // storage can be unavailable in private modes
    }
  }, []);

  function updateReviewerName(value: string) {
    setReviewerName(value);
    try {
      window.localStorage.setItem("trace-reviewer-name", value);
    } catch {
      // ignore storage errors
    }
  }

  const load = useCallback(async () => {
    try {
      const data = await apiGet<DocumentDetail>(`/api/documents/${id}`);
      setDoc(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load document");
    }
  }, [id]);

  const loadKnowledge = useCallback(async () => {
    try {
      const data = await apiGet<DocumentKnowledge>(`/api/documents/${id}/knowledge`);
      setKnowledge(data);
    } catch {
      // leave the previous state in place
    }
  }, [id]);

  useEffect(() => {
    load();
    loadKnowledge();
  }, [load, loadKnowledge]);

  const refreshAfterReview = useCallback(async () => {
    await Promise.all([loadKnowledge(), load()]);
  }, [loadKnowledge, load]);

  const reviewSummary = (() => {
    if (!knowledge?.extracted) return null;
    const items = [...knowledge.claims, ...knowledge.entities, ...knowledge.relationships];
    const summary = { total: items.length, verified: 0, flagged: 0, corrected: 0, proposed: 0 };
    for (const item of items) {
      if (item.status === "verified") summary.verified += 1;
      else if (item.status === "flagged") summary.flagged += 1;
      else if (item.status === "corrected") summary.corrected += 1;
      else summary.proposed += 1;
    }
    return summary;
  })();

  // Poll for the extraction result while the background task is running.
  useEffect(() => {
    if (!extracting || extractSince === null) return;
    let active = true;
    const tick = async () => {
      try {
        const data = await apiGet<DocumentKnowledge>(`/api/documents/${id}/knowledge`);
        if (!active) return;
        setKnowledge(data);
        const event = data.latest_event;
        if (event && Date.parse(event.created_at) >= extractSince) {
          setExtracting(false);
          void load();
        }
      } catch {
        // keep polling
      }
    };
    const timer = window.setInterval(tick, 2500);
    void tick();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [extracting, extractSince, id, load]);

  async function startExtraction(force: boolean) {
    if (!doc) return;
    setExtractError(null);
    setExtracting(true);
    setExtractSince(Date.now());
    setKnowledgeTab("claims");
    try {
      const res = await apiPost<{ queued: boolean; message: string }>(
        `/api/documents/${doc.id}/extract${force ? "?force=true" : ""}`,
      );
      if (!res.queued) {
        setExtracting(false);
        await loadKnowledge();
      }
    } catch (err) {
      setExtracting(false);
      setExtractError(err instanceof Error ? err.message : "Extraction could not be started");
    }
  }

  async function retryProcessing() {
    if (!doc) return;
    setRetrying(true);
    setRetryError(null);
    try {
      await apiPost<{ queued: boolean; message: string }>(`/api/documents/${doc.id}/retry`);
      await load();
    } catch (err) {
      setRetryError(err instanceof Error ? err.message : "Retry could not be started");
    } finally {
      setRetrying(false);
    }
  }

  function goToPage(pageNum: number) {
    setActivePage(pageNum);
    setView("text");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Poll while the pipeline is running.
  useEffect(() => {
    if (!doc || !isBusy(doc.status)) return;
    const timer = window.setInterval(load, 2500);
    return () => window.clearInterval(timer);
  }, [doc, load]);

  // Keep the selected page valid once pages arrive.
  useEffect(() => {
    if (!doc || doc.pages.length === 0) return;
    if (!doc.pages.some((p) => p.page_num === activePage)) {
      setActivePage(doc.pages[0].page_num);
    }
  }, [doc, activePage]);

  async function translate(page: ExtractedPage) {
    if (!doc) return;
    setTranslating(page.page_num);
    setTranslateError(null);
    try {
      const data = await apiPost<TranslateResponse>(
        `/api/documents/${doc.id}/pages/${page.page_num}/translate`,
      );
      setTranslations((prev) => ({ ...prev, [page.page_num]: data }));
    } catch (err) {
      setTranslateError(err instanceof Error ? err.message : "Translation failed");
    } finally {
      setTranslating(null);
    }
  }

  if (error && !doc) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <div className="card border-rose-200 bg-rose-50 p-6 text-sm text-rose-900">{error}</div>
        <Link href="/documents" className="btn mt-4">
          ← All documents
        </Link>
      </div>
    );
  }

  if (!doc) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="card h-48 animate-pulse bg-white/60" />
      </div>
    );
  }

  const page = doc.pages.find((p) => p.page_num === activePage) ?? doc.pages[0] ?? null;
  const translation = page ? translations[page.page_num] : undefined;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Link href="/documents" className="text-sm text-[var(--muted)] hover:text-[var(--foreground)]">
        ← All documents
      </Link>

      {/* Header */}
      <header className="card mt-4 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={doc.status} />
              <span className="text-xs text-[var(--muted)]">{languageLabel(doc.language_code)}</span>
              {doc.script_code && <span className="text-xs text-[var(--muted)]">· {doc.script_code} script</span>}
              <span className="text-xs text-[var(--muted)]">· added {formatDate(doc.created_at)}</span>
            </div>
            <h1 className="mt-3 text-2xl font-bold leading-tight tracking-tight sm:text-3xl">{doc.title}</h1>
            {doc.description && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[var(--muted)]">{doc.description}</p>}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <a href={doc.file_url} target="_blank" rel="noreferrer" className="btn text-xs">
              Original file ↗
            </a>
            {doc.source_url && (
              <a href={doc.source_url} target="_blank" rel="noreferrer" className="btn text-xs">
                Official source ↗
              </a>
            )}
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-[var(--line)] pt-4 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-[var(--muted)]">Pages read</dt>
            <dd className="font-semibold">{formatNumber(doc.page_count ?? 0)}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--muted)]">Extracted characters</dt>
            <dd className="font-semibold">{formatNumber(doc.extracted_chars ?? 0)}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--muted)]">Evidence chunks</dt>
            <dd className="font-semibold">{formatNumber(doc.chunk_count ?? 0)}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--muted)]">File</dt>
            <dd className="truncate font-semibold" title={doc.original_filename}>
              {doc.original_filename} · {formatBytes(doc.byte_size)}
            </dd>
          </div>
        </dl>

        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-[var(--muted)]">
          <span>Contributed by <strong className="text-[var(--foreground)]">{doc.contributor_name ?? "Anonymous"}</strong></span>
          <span>Licence: <strong className="text-[var(--foreground)]">{doc.license ?? "not supplied"}</strong></span>
          {doc.source_url ? (
            <span className="truncate">Source: <span className="text-[var(--teal)]">{doc.source_url}</span></span>
          ) : (
            <span>Source: not supplied</span>
          )}
        </div>

        {isBusy(doc.status) && (
          <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
            <span className="pulse-soft mr-2 inline-block h-2 w-2 rounded-full bg-sky-600" />
            Processing — OCR, language identification, chunking and embeddings. This page refreshes automatically.
          </div>
        )}
        {doc.status === "failed" && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>Processing failed: {doc.error ?? "unknown error"}</span>
              <button
                type="button"
                onClick={retryProcessing}
                disabled={retrying}
                className="btn border-rose-300 bg-white px-3 py-1.5 text-xs text-rose-900 hover:bg-rose-100"
              >
                {retrying ? "Re-queuing…" : "Retry processing"}
              </button>
            </div>
            {retryError && <p className="mt-2 text-xs">{retryError}</p>}
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{error}</div>
        )}
      </header>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Reader */}
        <section className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {doc.pages.map((p) => (
                <button
                  key={p.page_num}
                  type="button"
                  onClick={() => setActivePage(p.page_num)}
                  className={`mono rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    page?.page_num === p.page_num
                      ? "border-[var(--foreground)] bg-[var(--foreground)] text-[#fffdf8]"
                      : "border-[var(--line)] bg-white/70 text-[var(--muted)] hover:text-[var(--foreground)]"
                  }`}
                >
                  p.{p.page_num}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              <button type="button" className={`tab ${view === "text" ? "tab-active" : ""}`} onClick={() => setView("text")}>
                Extracted text
              </button>
              <button type="button" className={`tab ${view === "file" ? "tab-active" : ""}`} onClick={() => setView("file")}>
                Original file
              </button>
            </div>
          </div>

          {doc.pages.length === 0 ? (
            <div className="card p-8 text-center text-sm text-[var(--muted)]">
              No pages extracted yet.{isBusy(doc.status) ? " Waiting for Document AI…" : ""}
            </div>
          ) : view === "file" ? (
            <div className="card overflow-hidden">
              {doc.mime_type === "text/plain" ? (
                <p className="p-5 text-sm text-[var(--muted)]">
                  Plain text file — switch to <strong>Extracted text</strong> to read it.
                </p>
              ) : (
                <iframe
                  title="Original document"
                  src={`${doc.file_url}#page=${page?.page_num ?? 1}`}
                  className="h-[78vh] w-full bg-white"
                />
              )}
            </div>
          ) : (
            page && (
              <article className="card p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-3">
                  <div>
                    <h2 className="text-sm font-bold">
                      Page {page.page_num} <span className="font-normal text-[var(--muted)]">of {doc.pages.length}</span>
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--muted)]">
                      {languageLabel(page.language_code ?? doc.language_code)} · {formatNumber(page.chars)} characters ·{" "}
                      {page.block_count} layout block{page.block_count === 1 ? "" : "s"}
                      {page.confidence !== null && ` · OCR confidence ${(page.confidence * 100).toFixed(0)}%`}
                    </p>
                  </div>
                  {doc.has_official_en ? (
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                      Official bilingual document · machine translation off
                    </span>
                  ) : (
                    (page.language_code ?? doc.language_code) &&
                    (page.language_code ?? doc.language_code) !== "en-IN" && (
                      <button
                        type="button"
                        onClick={() => translate(page)}
                        disabled={translating === page.page_num || Boolean(page.translation_text || translation?.translation_text)}
                        className="btn btn-accent px-3 py-1.5 text-xs"
                      >
                        {translating === page.page_num
                          ? "Translating with Mayura…"
                          : page.translation_text || translation?.translation_text
                            ? "Translated ✓"
                            : "Translate with Mayura (machine)"}
                      </button>
                    )
                  )}
                </div>

                {doc.has_official_en && (
                  <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs leading-relaxed text-emerald-950">
                    This document is published officially in English and Hindi, so TRACE reads the official text and does not
                    machine-translate it. Machine translation (Mayura) is reserved for regional-language pages that have no
                    official English edition.
                    {doc.official_en_url && (
                      <>
                        {" "}
                        <a
                          href={doc.official_en_url}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold underline decoration-dotted"
                        >
                          Open the official English edition ↗
                        </a>
                      </>
                    )}
                  </div>
                )}

                {translateError && (
                  <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">{translateError}</div>
                )}

                <div className="grid gap-5 xl:grid-cols-2">
                  <div className="min-w-0">
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Extracted original{page.language_code ? ` (${languageLabel(page.language_code)})` : ""}
                    </div>
                    <div className="doc-text" lang={(page.language_code ?? "en-IN").split("-")[0]}>
                      {page.text || <span className="text-[var(--muted)]">No text on this page.</span>}
                    </div>
                  </div>

                  {!doc.has_official_en && (page.translation_text || translation?.translation_text) && (
                    <div className="min-w-0 rounded-xl border border-teal-200 bg-[var(--teal-soft)]/50 p-4">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--teal)]">
                        <span>English translation · Mayura</span>
                        <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-violet-800">
                          Machine translation — review against original
                        </span>
                      </div>
                      <div className="doc-text" lang="en">
                        {page.translation_text ?? translation?.translation_text}
                      </div>
                      <p className="mt-3 text-[11px] leading-relaxed text-[var(--muted)]">
                        Mayura machine translation, used only because this page has no official English edition. Figures and
                        names can change in translation — check them against the original on the left. The extracted original
                        stays unchanged.
                      </p>
                    </div>
                  )}
                </div>
              </article>
            )
          )}
        </section>

        {/* Provenance sidebar */}
        <aside className="min-w-0 space-y-4">
          <div className="card p-5">
            <h2 className="text-sm font-bold">Processing trace</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
              Steps recorded while processing this document.
            </p>
            <ol className="mt-4 space-y-3">
              {doc.events.filter((ev) => ev.step !== "contribution").map((ev, i) => (
                <li key={`${ev.step}-${i}`} className="relative border-l border-[var(--line)] pl-4">
                  <span
                    className={`absolute -left-[5px] top-1 h-2.5 w-2.5 rounded-full border-2 border-[var(--card)] ${
                      ev.status === "ok" ? "bg-emerald-600" : ev.status === "failed" ? "bg-rose-600" : "bg-stone-400"
                    }`}
                  />
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold">{STEP_LABELS[ev.step] ?? ev.step}</span>
                    <span className="mono text-[10px] text-[var(--muted)]">
                      {ev.duration_ms !== null ? `${ev.duration_ms} ms` : ev.status}
                    </span>
                  </div>
                  {ev.detail && <p className="mt-1 break-words text-[11px] leading-relaxed text-[var(--muted)]">{ev.detail}</p>}
                </li>
              ))}
            </ol>
            <button type="button" className="mt-4 text-xs font-semibold text-[var(--accent)] hover:underline" onClick={() => setShowEvents((v) => !v)}>
              {showEvents ? "Hide full audit log" : "Show full audit log"}
            </button>
            {showEvents && (
              <div className="mt-3 space-y-1.5 border-t border-[var(--line)] pt-3">
                {doc.events.map((ev, i) => (
                  <div key={i} className="mono text-[10px] leading-relaxed text-[var(--muted)]">
                    <span className="text-[var(--foreground)]">{formatDate(ev.created_at)}</span> · {ev.step} · {ev.status}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card p-5">
            <h2 className="text-sm font-bold">Review activity</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
              Every approve, flag and edit on this document is recorded with the reviewer name and time.
            </p>
            {knowledge?.reviews?.length ? (
              <ul className="mt-3 space-y-2.5">
                {knowledge.reviews.slice(0, 10).map((r) => (
                  <li key={r.id} className="text-[11px] leading-relaxed">
                    <span className="font-semibold text-[var(--foreground)]">{REVIEW_ACTION_LABELS[r.action] ?? r.action}</span>{" "}
                    <span className="text-[var(--muted)]">
                      {r.target_type} #{r.target_id} · {r.reviewer_name} · {formatDate(r.created_at)}
                    </span>
                    {r.note && <p className="mt-0.5 text-[var(--muted)]">{r.note}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-xs text-[var(--muted)]">
                No review actions yet. Approve, flag or edit an item under Extracted knowledge.
              </p>
            )}
          </div>

          <div className="card p-5">
            <h2 className="text-sm font-bold">About</h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">
              Status is <strong className="text-[var(--foreground)]">needs review</strong> until someone checks the extracted text against the original file. Claims, entities and relationships start as proposed: approving every item moves the document to community verified, and any flag or edit moves it back. OCR and translation output are stored separately from the original document.
            </p>
          </div>
        </aside>
      </div>

      {/* Extracted knowledge */}
      <section className="mt-10">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Extracted knowledge</h2>
            <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">
              Claims, entities and relationships taken from each page by Sarvam 105B, each with the passage it came from. Sarvam Prism scores how well the passage supports the claim.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {knowledge?.extracted && (
              <Link href="/graph" className="btn text-xs">
                Open graph →
              </Link>
            )}
            <button
              type="button"
              onClick={() => startExtraction(Boolean(knowledge?.extracted))}
              disabled={extracting || isBusy(doc.status) || doc.pages.length === 0}
              className="btn btn-accent text-xs"
            >
              {extracting
                ? "Extracting with 105B…"
                : knowledge?.extracted
                  ? "Re-run extraction"
                  : "Extract claims & entities"}
            </button>
          </div>
        </div>

        {extractError && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">{extractError}</div>
        )}

        {extracting && (
          <div className="card flex items-center gap-3 p-5 text-sm text-[var(--muted)]">
            <span className="pulse-soft h-2 w-2 rounded-full bg-[var(--accent)]" />
            Reading the pages with Sarvam 105B and scoring claims with Sarvam Prism. This usually takes 20–60 seconds.
          </div>
        )}

        {!extracting && knowledge?.latest_event?.status === "failed" && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
            Extraction failed: {knowledge.latest_event.detail ?? "unknown error"}
          </div>
        )}

        {!extracting && knowledge && !knowledge.extracted && knowledge?.latest_event?.status !== "failed" && (
          <div className="card p-6 text-sm text-[var(--muted)]">
            Nothing extracted yet. Run extraction to pull claims, entities and relationships from the {doc.pages.length} extracted page{doc.pages.length === 1 ? "" : "s"}.
          </div>
        )}

        {!extracting && knowledge?.extracted && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ["claims", `Claims (${knowledge.claims.length})`],
                  ["entities", `Entities (${knowledge.entities.length})`],
                  ["relationships", `Relationships (${knowledge.relationships.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setKnowledgeTab(key)}
                  className={`tab ${knowledgeTab === key ? "tab-active" : "border-[var(--line)] bg-white/60"}`}
                >
                  {label}
                </button>
              ))}
              {knowledge.latest_event && (
                <span className="ml-auto text-xs text-[var(--muted)]">
                  {knowledge.latest_event.detail}
                </span>
              )}
            </div>

            {reviewSummary && (
              <div className="card mt-4 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold">Human review</h3>
                    <p className="mt-1 max-w-xl text-xs leading-relaxed text-[var(--muted)]">
                      {reviewSummary.verified} of {reviewSummary.total} items verified. Extraction only proposes — an item
                      becomes verified when a person approves it, and every flag or edit stays in the history. A document
                      reaches community verified only when every extracted item is approved.
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
                    <span className="font-semibold">Reviewing as</span>
                    <input
                      value={reviewerName}
                      onChange={(e) => updateReviewerName(e.target.value)}
                      placeholder="Your name (optional)"
                      maxLength={120}
                      className="input w-44 px-2.5 py-1.5 text-xs"
                    />
                  </label>
                </div>
                <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-semibold">
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-800">
                    {reviewSummary.verified} verified
                  </span>
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-900">
                    {reviewSummary.proposed} proposed
                  </span>
                  <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-sky-800">
                    {reviewSummary.corrected} corrected
                  </span>
                  <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-rose-800">
                    {reviewSummary.flagged} flagged
                  </span>
                </div>
              </div>
            )}

            {knowledgeTab === "claims" && (
              <ol className="mt-4 space-y-3">
                {knowledge.claims.map((claim) => (
                  <li key={claim.id} className="card p-4">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px]">
                      <span
                        className={`rounded-full border px-2 py-0.5 font-semibold uppercase tracking-wide ${
                          CLAIM_TYPE_CLASSES[claim.claim_type] ?? CLAIM_TYPE_CLASSES.other
                        }`}
                      >
                        {claim.claim_type}
                      </span>
                      <button
                        type="button"
                        onClick={() => goToPage(claim.page_num)}
                        className="mono rounded-md bg-[var(--background)] px-2 py-0.5 font-semibold text-[var(--muted)] hover:text-[var(--accent)]"
                      >
                        page {claim.page_num}
                      </button>
                      <span className="text-[var(--muted)]">
                        passage support{" "}
                        <strong className="text-[var(--foreground)]">
                          {claim.support_probability !== null
                            ? `${Math.round(claim.support_probability * 100)}%`
                            : "n/a"}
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
                    {(claim.uncertainty || claim.passage_verified === false) && (
                      <p className="mt-1.5 text-[11px] text-[var(--muted)]">
                        {claim.uncertainty ? `Uncertainty: ${claim.uncertainty}` : "Check the quoted passage against the page before relying on this claim."}
                      </p>
                    )}
                    <ReviewControls
                      docId={doc.id}
                      targetType="claim"
                      targetId={claim.id}
                      status={claim.status}
                      currentText={claim.text}
                      reviews={knowledge.reviews}
                      reviewerName={reviewerName}
                      onReviewed={refreshAfterReview}
                    />
                  </li>
                ))}
              </ol>
            )}

            {knowledgeTab === "entities" && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {knowledge.entities.map((entity) => (
                  <div key={entity.id} className="card p-4">
                    <button
                      type="button"
                      onClick={() => goToPage(entity.page_num)}
                      className="block w-full text-left transition hover:text-[var(--accent)]"
                    >
                      <div className="text-sm font-semibold leading-snug">{entity.name}</div>
                      <div className="mt-1 text-[11px] uppercase tracking-wide text-[var(--muted)]">
                        {entity.entity_type} · page {entity.page_num}
                        {!entity.passage_verified ? " · passage not matched verbatim" : ""}
                      </div>
                      <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-[var(--muted)]">“{entity.passage}”</p>
                    </button>
                    <ReviewControls
                      docId={doc.id}
                      targetType="entity"
                      targetId={entity.id}
                      status={entity.status}
                      reviews={knowledge.reviews}
                      reviewerName={reviewerName}
                      onReviewed={refreshAfterReview}
                    />
                  </div>
                ))}
              </div>
            )}

            {knowledgeTab === "relationships" && (
              <div className="mt-4 space-y-3">
                {knowledge.relationships.map((rel) => (
                  <div key={rel.id} className="card p-4">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      <span>{rel.source_name}</span>
                      <span className="mono rounded-md bg-[var(--background)] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--accent)]">
                        {rel.relation.replace(/_/g, " ")}
                      </span>
                      <span>{rel.target_name}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[var(--muted)]">
                      <button
                        type="button"
                        onClick={() => goToPage(rel.page_num)}
                        className="mono rounded-md bg-[var(--background)] px-2 py-0.5 font-semibold hover:text-[var(--accent)]"
                      >
                        page {rel.page_num}
                      </button>
                      <span>
                        {rel.source_type} → {rel.target_type}
                      </span>
                      {rel.passage_verified ? (
                        <span className="text-emerald-700">passage found on page</span>
                      ) : (
                        <span className="text-amber-700">passage not matched verbatim</span>
                      )}
                    </div>
                    <blockquote className="mt-2 border-l-2 border-[var(--line)] pl-3 text-xs leading-relaxed text-[var(--muted)]">
                      “{rel.passage}”
                    </blockquote>
                    <ReviewControls
                      docId={doc.id}
                      targetType="relationship"
                      targetId={rel.id}
                      status={rel.status}
                      reviews={knowledge.reviews}
                      reviewerName={reviewerName}
                      onReviewed={refreshAfterReview}
                    />
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

export default function DocumentPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-6xl px-4 py-10 text-sm text-[var(--muted)]">Loading document…</div>}>
      <DocumentClient />
    </Suspense>
  );
}
