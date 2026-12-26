"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiGet, DocumentSummary, formatDate, formatNumber, languageLabel } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";

export default function DocumentsPage() {
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("all");

  useEffect(() => {
    let active = true;
    apiGet<{ documents: DocumentSummary[] }>("/api/documents?limit=100")
      .then((data) => active && setDocs(data.documents))
      .catch((err: unknown) => active && setError(err instanceof Error ? err.message : "Could not load documents"))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const statuses = Array.from(new Set(docs.map((d) => d.status)));
  const visible = filter === "all" ? docs : docs.filter((d) => d.status === filter);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">Repository</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">Documents</h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--muted)]">
            Public documents added to TRACE. Each one keeps its original file, extracted page text, detected language and processing trace.
          </p>
        </div>
        <Link href="/contribute" className="btn btn-accent">
          + Contribute a document
        </Link>
      </div>

      {statuses.length > 0 && (
        <div className="mt-6 flex flex-wrap gap-2">
          <button type="button" className={`tab ${filter === "all" ? "tab-active" : "border-[var(--line)] bg-white/60"}`} onClick={() => setFilter("all")}>
            All ({docs.length})
          </button>
          {statuses.map((status) => (
            <button
              key={status}
              type="button"
              className={`tab ${filter === status ? "tab-active" : "border-[var(--line)] bg-white/60"}`}
              onClick={() => setFilter(status)}
            >
              {status.replace(/_/g, " ")} ({docs.filter((d) => d.status === status).length})
            </button>
          ))}
        </div>
      )}

      <div className="mt-6">
        {loading && <div className="card h-40 animate-pulse bg-white/60" />}
        {error && <div className="card border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">{error}</div>}
        {!loading && !error && visible.length === 0 && (
          <div className="card p-10 text-center text-sm text-[var(--muted)]">
            No documents in this view yet.{" "}
            <Link href="/contribute" className="font-semibold text-[var(--accent)] hover:underline">
              Contribute a real public document →
            </Link>
          </div>
        )}
        {!loading && visible.length > 0 && (
          <div className="space-y-3">
            {visible.map((doc) => (
              <Link key={doc.id} href={`/documents/${doc.id}`} className="card group block p-5 transition hover:border-[#cfc6b3]">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={doc.status} />
                      <span className="text-xs text-[var(--muted)]">{languageLabel(doc.language_code)}</span>
                      {doc.has_official_en && (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                          official bilingual
                        </span>
                      )}
                      <span className="text-xs text-[var(--muted)]">· {formatDate(doc.created_at)}</span>
                    </div>
                    <h2 className="mt-2 text-lg font-semibold leading-snug group-hover:text-[var(--accent)]">{doc.title}</h2>
                    {doc.description && <p className="mt-1 line-clamp-2 text-sm text-[var(--muted)]">{doc.description}</p>}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1 text-right text-xs text-[var(--muted)]">
                    <span className="font-medium text-[var(--foreground)]">
                      {formatNumber(doc.page_count ?? 0)} pages · {formatNumber(doc.chunk_count ?? 0)} chunks
                    </span>
                    <span>Contributed by {doc.contributor_name ?? "Anonymous"}</span>
                    {doc.license && <span className="max-w-xs truncate">Licence: {doc.license}</span>}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
