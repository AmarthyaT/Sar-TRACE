"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { apiGet, languageLabel, SearchResponse } from "@/lib/api";

function SearchClient() {
  const router = useRouter();
  const params = useSearchParams();
  const urlQuery = params.get("q") ?? "";

  const [input, setInput] = useState(urlQuery);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setInput(urlQuery);
    if (urlQuery.trim().length < 2) {
      setResult(null);
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    apiGet<SearchResponse>(`/api/search?q=${encodeURIComponent(urlQuery)}&limit=10`)
      .then((data) => active && setResult(data))
      .catch((err: unknown) => active && setError(err instanceof Error ? err.message : "Search failed"))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [urlQuery]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const q = input.trim();
    if (q.length < 2) return;
    router.push(`/search?q=${encodeURIComponent(q)}`);
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">Search</p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight">Search documents</h1>
      <p className="mt-2 text-sm text-[var(--muted)]">
        Semantic search over indexed passages. Each result shows the document, page and passage it came from.
      </p>

      <form onSubmit={submit} className="mt-6 flex flex-col gap-2 sm:flex-row">
        <input
          className="search-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about a scheme, Act, budget or policy…"
          aria-label="Search query"
        />
        <button type="submit" className="btn btn-primary shrink-0 px-6 py-3" disabled={loading}>
          {loading ? "Searching…" : "Search"}
        </button>
      </form>

      <div className="mt-8">
        {error && (
          <div className="card border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">{error}</div>
        )}

        {loading && !result && (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="card h-32 animate-pulse bg-white/60" />
            ))}
          </div>
        )}

        {!loading && !error && result && (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--muted)]">
              <span>
                {result.hits.length} result{result.hits.length === 1 ? "" : "s"} for{" "}
                <strong className="text-[var(--foreground)]">“{result.query}”</strong>
              </span>
              <span className="mono text-xs">
                {result.model ? `${result.model} · ` : ""}
                {result.total_searched} chunks searched
              </span>
            </div>

            {result.hits.length === 0 ? (
              <div className="card p-8 text-center text-sm text-[var(--muted)]">
                {result.note ?? "No indexed passage matches this query yet."}
              </div>
            ) : (
              <ol className="space-y-4">
                {result.hits.map((hit, idx) => (
                  <li key={`${hit.document_id}-${hit.chunk_index}`} className="card p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="mono rounded-md bg-[var(--background)] px-2 py-0.5 text-xs font-semibold text-[var(--muted)]">
                            #{idx + 1} · score {hit.score.toFixed(3)}
                          </span>
                          <span className="text-xs text-[var(--muted)]">{languageLabel(hit.language_code)}</span>
                        </div>
                        <Link
                          href={`/documents/${hit.document_id}?page=${hit.page_num}`}
                          className="mt-2 block text-lg font-semibold leading-snug hover:text-[var(--accent)]"
                        >
                          {hit.title}
                        </Link>
                      </div>
                      <Link
                        href={`/documents/${hit.document_id}?page=${hit.page_num}`}
                        className="btn shrink-0 px-3 py-1.5 text-xs"
                      >
                        Open page {hit.page_num} →
                      </Link>
                    </div>

                    <blockquote className="mt-4 rounded-r-lg border-l-4 border-[var(--accent)] bg-[var(--background)] px-4 py-3 text-sm leading-relaxed">
                      <span className="doc-text line-clamp-6 block">{hit.text}</span>
                    </blockquote>

                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--muted)]">
                      <span>
                        Evidence: <strong className="text-[var(--foreground)]">page {hit.page_num}</strong> · chunk {hit.chunk_index + 1}
                      </span>
                      {hit.source_url ? (
                        <a href={hit.source_url} target="_blank" rel="noreferrer" className="text-[var(--teal)] hover:underline">
                          Original source ↗
                        </a>
                      ) : (
                        <span>No source URL supplied</span>
                      )}
                      <span>Status: {hit.status.replace(/_/g, " ")}</span>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            <p className="mt-6 text-xs text-[var(--muted)]">
              Scores are cosine similarity between the query and each passage embedding (EmbeddingGemma 2).
            </p>
          </>
        )}

        {!urlQuery && !loading && (
          <div className="card p-8 text-sm text-[var(--muted)]">
            Type at least two characters, or go to the <Link href="/" className="font-semibold text-[var(--accent)] hover:underline">home page</Link> and try a suggested question.
          </div>
        )}
      </div>
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-4xl px-4 py-10 text-sm text-[var(--muted)]">Loading search…</div>}>
      <SearchClient />
    </Suspense>
  );
}
