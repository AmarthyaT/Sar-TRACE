"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

const LANGUAGES = [
  { value: "", label: "Auto — Indic OCR (Hindi, Tamil, Telugu, Kannada, Bengali…)" },
  { value: "en-IN", label: "English (en-IN)" },
  { value: "hi-IN", label: "Hindi (hi-IN)" },
  { value: "mr-IN", label: "Marathi (mr-IN)" },
  { value: "kn-IN", label: "Kannada (kn-IN)" },
  { value: "ta-IN", label: "Tamil (ta-IN)" },
  { value: "te-IN", label: "Telugu (te-IN)" },
  { value: "ml-IN", label: "Malayalam (ml-IN)" },
  { value: "bn-IN", label: "Bengali (bn-IN)" },
  { value: "gu-IN", label: "Gujarati (gu-IN)" },
  { value: "od-IN", label: "Odia (od-IN)" },
  { value: "pa-IN", label: "Punjabi (pa-IN)" },
];

export default function ContributePage() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [license, setLicense] = useState("");
  const [contributor, setContributor] = useState("");
  const [description, setDescription] = useState("");
  const [languageHint, setLanguageHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicateId, setDuplicateId] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDuplicateId(null);
    if (!file) {
      setError("Choose a PDF, PNG/JPG scan or TXT file to contribute.");
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("title", title);
      form.append("source_url", sourceUrl);
      form.append("license", license);
      form.append("contributor_name", contributor);
      form.append("description", description);
      form.append("language_hint", languageHint);
      const res = await fetch("/api/documents", { method: "POST", body: form });
      const payload = await res.json().catch(() => null);
      if (res.status === 409) {
        const detail = payload?.detail;
        setDuplicateId(detail?.document_id ?? null);
        setError(detail?.message ?? "This file has already been contributed.");
        return;
      }
      if (!res.ok) {
        setError(typeof payload?.detail === "string" ? payload.detail : payload?.detail ? JSON.stringify(payload.detail) : `Upload failed (${res.status})`);
        return;
      }
      const id = payload?.document?.id;
      router.push(id ? `/documents/${id}` : "/documents");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">Upload</p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight">Contribute a public document</h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
        Add a public document — an Act, scheme guideline, circular, budget or report — with its source URL and licence. Please don&apos;t upload personal records, identity numbers, contact details or restricted material. A new document stays in <strong className="text-[var(--foreground)]">needs review</strong> until someone checks it.
      </p>

      <form onSubmit={submit} className="card mt-6 space-y-5 p-6">
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="file">
            Document file *
          </label>
          <input
            id="file"
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.txt,application/pdf,image/png,image/jpeg,text/plain"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full cursor-pointer rounded-xl border border-dashed border-[#cfc6b3] bg-white px-4 py-4 text-sm text-[var(--muted)] file:mr-4 file:rounded-lg file:border-0 file:bg-[var(--foreground)] file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white hover:border-[var(--accent)]"
          />
          <p className="mt-1.5 text-xs text-[var(--muted)]">PDF, PNG/JPG scan or TXT · up to 25 MB · PDFs are read with Document AI OCR (up to 20 pages per job).</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor="title">
              Title
            </label>
            <input id="title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Budget at a Glance 2026-27" maxLength={500} />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor="language">
              Document language
            </label>
            <select id="language" className="input" value={languageHint} onChange={(e) => setLanguageHint(e.target.value)}>
              {LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor="source">
              Original source URL
            </label>
            <input id="source" type="url" className="input" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://… official source" />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor="license">
              Licence / reuse terms
            </label>
            <input id="license" className="input" value={license} onChange={(e) => setLicense(e.target.value)} placeholder="e.g. Government of India open publication" maxLength={300} />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="contributor">
            Your name (contributor ID)
          </label>
          <input id="contributor" className="input" value={contributor} onChange={(e) => setContributor(e.target.value)} placeholder="How should this contribution be credited?" maxLength={200} />
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="description">
            Description / why it matters
          </label>
          <textarea id="description" className="input min-h-24" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="A sentence or two about the document and what question it helps answer." />
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
            {error}
            {duplicateId && (
              <Link href={`/documents/${duplicateId}`} className="ml-2 font-semibold underline">
                Open the existing document →
              </Link>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-accent px-5 py-3" disabled={busy}>
            {busy ? "Uploading…" : "Submit contribution"}
          </button>
          <Link href="/documents" className="btn">
            Cancel
          </Link>
          <span className="text-xs text-[var(--muted)]">Processing runs in the background; you will see live progress on the document page.</span>
        </div>
      </form>
    </div>
  );
}
