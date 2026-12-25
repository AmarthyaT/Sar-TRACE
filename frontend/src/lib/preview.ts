// When NEXT_PUBLIC_PREVIEW_MODE=1 the site is built as a read-only preview:
// the home page shows a showcase with a captured snapshot and the app routes
// redirect to it. Unset (or any other value) for the full application.
export const PREVIEW_MODE = process.env.NEXT_PUBLIC_PREVIEW_MODE === "1";

export const REPO_URL = "https://github.com/AmarthyaT/Sar-TRACE";
