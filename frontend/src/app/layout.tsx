import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { REPO_URL } from "@/lib/preview";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://sar-trace.vercel.app";
const SITE_TITLE = "TRACE — India's public documents, with receipts";
const SITE_DESCRIPTION =
  "TRACE reads India's public documents in Indian languages with Sarvam AI, links every claim to its page and passage, and makes them searchable with page-level citations.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  applicationName: "TRACE",
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: "TRACE",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "TRACE — India's public documents, with receipts" }],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: ["/og.png"],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <Nav />
        <main className="flex-1">{children}</main>
        <footer className="mt-16 border-t border-[var(--line)] py-8">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 text-xs text-[var(--muted)] sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p>
              <strong className="text-[var(--foreground)]">TRACE</strong> — Indian public documents, readable and searchable.
            </p>
            <p>
              Built with Sarvam AI ·{" "}
              <a
                href={REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-[var(--foreground)] hover:underline"
              >
                GitHub
              </a>
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
