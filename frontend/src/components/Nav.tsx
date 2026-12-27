import Link from "next/link";
import { PREVIEW_MODE, REPO_URL } from "@/lib/preview";

const appLinks = [
  { href: "/", label: "Home" },
  { href: "/ask", label: "Ask" },
  { href: "/search", label: "Search" },
  { href: "/documents", label: "Documents" },
  { href: "/graph", label: "Graph" },
  { href: "/contribute", label: "Contribute" },
];

const previewLinks = [
  { href: "/#how", label: "How it works" },
  { href: "/#output", label: "Sample output" },
  { href: "/#roadmap", label: "Roadmap" },
];

export function Nav() {
  const links = PREVIEW_MODE ? previewLinks : appLinks;

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[#f6f3ec]/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--foreground)] text-sm font-bold text-[#fffdf8]">
            T
          </span>
          <span className="text-lg font-bold tracking-tight">TRACE</span>
          {PREVIEW_MODE ? (
            <span className="rounded-full border border-[var(--line)] bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
              Preview
            </span>
          ) : (
            <span className="hidden text-xs text-[var(--muted)] sm:inline">
              evidence-first Indian knowledge
            </span>
          )}
        </Link>
        <nav className="flex flex-wrap items-center justify-end gap-1 sm:gap-2">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-[var(--muted)] transition hover:bg-white/70 hover:text-[var(--foreground)] sm:px-3"
            >
              {link.label}
            </Link>
          ))}
          {PREVIEW_MODE && (
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg px-2.5 py-1.5 text-sm font-semibold text-[var(--foreground)] transition hover:bg-white/70 sm:px-3"
            >
              GitHub ↗
            </a>
          )}
        </nav>
      </div>
    </header>
  );
}
