import type { NextConfig } from "next";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";
const PREVIEW_MODE = process.env.NEXT_PUBLIC_PREVIEW_MODE === "1";

const nextConfig: NextConfig = {
  async rewrites() {
    // Preview builds are static and never talk to the API.
    if (PREVIEW_MODE) return [];
    return [
      {
        source: "/api/:path*",
        destination: `${BACKEND_URL}/api/:path*`,
      },
    ];
  },
  async redirects() {
    // Preview builds only publish the showcase page; the app routes stay closed.
    if (!PREVIEW_MODE) return [];
    return [
      { source: "/ask", destination: "/#output", permanent: false },
      { source: "/search", destination: "/#output", permanent: false },
      { source: "/documents", destination: "/#output", permanent: false },
      { source: "/documents/:id*", destination: "/#output", permanent: false },
      { source: "/graph", destination: "/#output", permanent: false },
      { source: "/contribute", destination: "/#roadmap", permanent: false },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
