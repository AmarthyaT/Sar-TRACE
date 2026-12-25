import { statusMeta } from "@/lib/api";

export function StatusBadge({ status }: { status: string }) {
  const meta = statusMeta(status);
  const busy = status === "submitted" || status === "processing";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${meta.className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full bg-current ${busy ? "pulse-soft" : ""}`} />
      {meta.label}
    </span>
  );
}
