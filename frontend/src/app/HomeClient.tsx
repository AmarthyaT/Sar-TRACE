"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiGet, DocumentSummary, formatNumber, Stats } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";

const EXAMPLES = [
  "What is the total expenditure estimated in Budget 2026-27?",
  "fiscal deficit and revenue deficit",
  "capital expenditure",
  "राजस्व प्राप्तियां",
];

const STEPS = [
  {
    n: "01",
    title: "Contribute",
    body: "Upload a public PDF, scanned image or text file with its source URL and licence.",
    tag: "Upload",
  },
  {
    n: "02",
    title: "Process",
    body: "Document AI reads each page, Mayura detects the language, and EmbeddingGemma 2 embeds the text chunks.",
    tag: "Document AI · Mayura · EmbeddingGemma 2",
  },
  {
    n: "03",
    title: "Read",
    body: "Open any page from the extracted text or the original file. Translate a page to English when you need it — the original stays as it is.",
    tag: "Mayura",
  },
  {
    n: "04",
    title: "Search",
    body: "Semantic search returns passages by meaning, each with its document, page and chunk.",
    tag: "EmbeddingGemma 2",
  },
  {
    n: "05",
    title: "Connect",
    body: "Sarvam 105B pulls claims, entities and relationships from each page, and Prism scores how well the quoted passage supports each claim.",
    tag: "Sarvam 105B · Prism",
  },
  {
    n: "06",
    title: "Ask",
    body: "Ask a question in your own words. The research agent searches, reads pages, answers with cited quotes and says \"insufficient evidence\" when the corpus cannot support a claim.",
    tag: "Sarvam 105B · Prism · EmbeddingGemma 2",
  },
];

export default function HomePage() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiGet<Stats>("/api/stats"),
      apiGet<{ documents: DocumentSummary[] }>("/api/documents?limit=6"),
    ])
      .then(([s, d]) => {
        if (!active) return;
        setStats(s);
        setDocs(d.documents);
      })
      .catch(() => undefined)
      .finally(() => active && setLoaded(true));
    return () => {
      active = false;
    };
  }, []);

  function go(q: string) {
    const text = q.trim();
    if (text.length < 2) return;
    router.push(`/search?q=${encodeURIComponent(text)}`);
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pb-10 pt-12 sm:px-6 sm:pt-16">
      {/* Hero */}
      <section className="mx-auto max-w-3xl text-center">
        <h1 className="text-4xl font-bold leading-[1.08] tracking-tight text-balance sm:text-5xl">
          Search India&apos;s public documents.
          <span className="block text-[var(--accent)]">See where each result comes from.</span>
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-[var(--muted)] sm:text-lg">
          TRACE reads public documents in Indian languages with Sarvam AI, keeps the extracted
          pages next to their originals, and links every search hit, claim and answer to the
          exact page and passage.
        </p>

        <form
          className="mx-auto mt-8 flex max-w-2xl flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            go(query);
          }}
        >
          <input
            className="search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. total expenditure in Budget 2026-27"
            aria-label="Search public documents"
          />
          <button type="submit" className="btn btn-primary shrink-0 px-6 py-3">
            Search
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => go(example)}
              className="rounded-full border border-[var(--line)] bg-white/60 px-3 py-1.5 text-xs text-[var(--muted)] transition hover:border-[var(--accent)] hover:text-[var(--foreground)]"
            >
              {example}
            </button>
          ))}
        </div>
        <p className="mt-4 text-sm text-[var(--muted)]">
          Want a cited answer instead of a list of hits?{" "}
          <Link href="/ask" className="font-semibold text-[var(--accent)] hover:underline">
            Ask the corpus →
          </Link>
        </p>
      </section>

      {/* Stats */}
      <section className="mt-12 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {[
          { label: "Documents", value: stats?.documents, hint: "contributed so far" },
          { label: "Pages processed", value: stats?.pages, hint: "read with Document AI" },
          { label: "Searchable chunks", value: stats?.chunks, hint: "768-dim embeddings" },
          { label: "Claims extracted", value: stats?.claims, hint: "linked to passages" },
        ].map((item) => (
          <div key={item.label} className="card px-4 py-5 text-center sm:px-6">
            <div className="text-3xl font-bold tracking-tight sm:text-4xl">
              {loaded ? formatNumber(item.value ?? 0) : "·"}
            </div>
            <div className="mt-1 text-sm font-medium">{item.label}</div>
            <div className="mt-0.5 hidden text-xs text-[var(--muted)] sm:block">{item.hint}</div>
          </div>
        ))}
      </section>

      {/* Recently added */}
      <section className="mt-14">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Recently added</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              New documents stay in <strong>needs review</strong> until someone checks them.
            </p>
          </div>
          <Link href="/documents" className="hidden text-sm font-semibold text-[var(--accent)] hover:underline sm:block">
            All documents →
          </Link>
        </div>

        {loaded && docs.length === 0 ? (
          <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
            <p className="text-sm text-[var(--muted)]">No documents yet.</p>
            <Link href="/contribute" className="btn btn-accent">
              Contribute a document
            </Link>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {docs.map((doc) => (
              <Link key={doc.id} href={`/documents/${doc.id}`} className="card group flex flex-col p-5 transition hover:-translate-y-0.5 hover:shadow-lg">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <StatusBadge status={doc.status} />
                  <span className="text-xs text-[var(--muted)]">{doc.language_code ?? "—"}</span>
                </div>
                <h3 className="text-base font-semibold leading-snug group-hover:text-[var(--accent)]">{doc.title}</h3>
                {doc.description ? (
                  <p className="mt-2 line-clamp-3 flex-1 text-sm leading-relaxed text-[var(--muted)]">{doc.description}</p>
                ) : (
                  <p className="mt-2 flex-1 text-sm text-[var(--muted)]">Original file: {doc.original_filename}</p>
                )}
                <div className="mt-4 flex items-center gap-3 border-t border-[var(--line)] pt-3 text-xs text-[var(--muted)]">
                  <span>{doc.page_count ? `${doc.page_count} pages` : "Pending"}</span>
                  <span>·</span>
                  <span>{doc.chunk_count ? `${doc.chunk_count} chunks` : "—"}</span>
                  <span>·</span>
                  <span className="truncate">{doc.contributor_name ?? "Anonymous"}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Pipeline */}
      <section className="mt-16">
        <h2 className="text-2xl font-bold tracking-tight">How it works</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">From upload to a searchable, page-linked passage.</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {STEPS.map((step) => (
            <div key={step.n} className="card flex flex-col p-4">
              <div className="mono text-xs font-semibold text-[var(--accent)]">{step.n}</div>
              <h3 className="mt-2 text-sm font-bold">{step.title}</h3>
              <p className="mt-1.5 flex-1 text-[13px] leading-relaxed text-[var(--muted)]">{step.body}</p>
              <div className="mono mt-3 rounded-md bg-[var(--background)] px-2 py-1 text-[10px] font-medium uppercase tracking-wide text-[var(--muted)]">
                {step.tag}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="card mt-14 flex flex-col items-start justify-between gap-5 bg-[#181a20] p-7 text-[#fffdf8] sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold">Know a public document that should be here?</h2>
          <p className="mt-1 max-w-xl text-sm text-[#cfcabb]">
            Upload an Act, scheme guideline, circular or report along with its source URL and licence. TRACE will read it, detect its language and make it searchable.
          </p>
        </div>
        <Link href="/contribute" className="btn btn-accent shrink-0 px-5 py-3">
          Contribute a document
        </Link>
      </section>
    </div>
  );
}
