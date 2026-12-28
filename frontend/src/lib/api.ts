export type DocumentSummary = {
  id: string;
  title: string;
  original_filename: string;
  mime_type: string;
  byte_size: number;
  source_url: string | null;
  license: string | null;
  contributor_name: string | null;
  description: string | null;
  has_official_en: boolean;
  official_en_url: string | null;
  status: string;
  error: string | null;
  language_code: string | null;
  script_code: string | null;
  page_count: number | null;
  extracted_chars: number | null;
  chunk_count: number | null;
  created_at: string;
  updated_at: string;
};

export type DocumentPage = {
  page_num: number;
  text: string;
  chars: number;
  confidence: number | null;
  block_count: number;
  language_code: string | null;
  script_code: string | null;
  translation_text: string | null;
  translation_language: string | null;
  translated_at: string | null;
};

export type ProcessingEvent = {
  step: string;
  status: string;
  detail: string | null;
  duration_ms: number | null;
  created_at: string;
};

export type DocumentDetail = DocumentSummary & {
  pages: DocumentPage[];
  events: ProcessingEvent[];
  file_url: string;
};

export type SearchHit = {
  document_id: string;
  title: string;
  source_url: string | null;
  license: string | null;
  status: string;
  language_code: string | null;
  page_num: number;
  chunk_index: number;
  score: number;
  text: string;
  char_start: number;
  char_end: number;
};

export type SearchResponse = {
  query: string;
  model?: string;
  total_searched: number;
  hits: SearchHit[];
  note?: string;
};

export type Stats = {
  documents: number;
  pages: number;
  chunks: number;
  claims?: number;
  by_status: Record<string, number>;
};

export type Claim = {
  id: number;
  page_num: number;
  text: string;
  claim_type: string;
  passage: string;
  passage_verified: boolean;
  confidence: number | null;
  uncertainty: string | null;
  support_probability: number | null;
  extraction_method: string;
  status: string;
};

export type KnowledgeEntity = {
  id: number;
  page_num: number;
  name: string;
  entity_type: string;
  passage: string;
  passage_verified: boolean;
  confidence: number | null;
  extraction_method: string;
  status: string;
};

export type KnowledgeRelationship = {
  id: number;
  page_num: number;
  source_name: string;
  source_type: string;
  relation: string;
  target_name: string;
  target_type: string;
  passage: string;
  passage_verified: boolean;
  confidence: number | null;
  uncertainty: string | null;
  extraction_method: string;
  status: string;
};

export type ReviewAction = {
  id: number;
  document_id: string;
  target_type: "claim" | "entity" | "relationship";
  target_id: number;
  action: "approve" | "flag" | "edit";
  note: string | null;
  previous_text: string | null;
  new_text: string | null;
  reviewer_name: string;
  created_at: string;
};

export type DocumentKnowledge = {
  document_id: string;
  claims: Claim[];
  entities: KnowledgeEntity[];
  relationships: KnowledgeRelationship[];
  reviews: ReviewAction[];
  extracted: boolean;
  latest_event: {
    status: string;
    detail: string | null;
    duration_ms: number | null;
    created_at: string;
  } | null;
};

export type GraphCitation = {
  document_id: string;
  document_title: string;
  page_num: number;
  passage: string;
  passage_verified: boolean;
};

export type GraphNode = {
  id: string;
  label: string;
  type: string;
  mentions: number;
  documents: { id: string; title: string }[];
  citations: GraphCitation[];
};

export type GraphEdge = {
  id: string;
  source: string;
  target: string;
  relation: string;
  document_id: string;
  document_title: string;
  page_num: number;
  passage: string;
  passage_verified: boolean;
  confidence: number | null;
  uncertainty: string | null;
};

export type GraphDocument = {
  id: string;
  title: string;
  language_code: string | null;
  has_official_en: boolean;
};

export type GraphResponse = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  documents: number;
  document_list?: GraphDocument[];
  cross_document_nodes?: number;
};

export type AskCitation = {
  evidence_id: string;
  document_id: string;
  document_title: string;
  page_num: number;
  language_code: string | null;
};

export type AskStatement = {
  text: string;
  evidence_ids: string[];
  quote: string | null;
  quote_verified: boolean;
  quote_match?: "verbatim" | "near" | "none";
  quote_similarity?: number | null;
  support_probability: number | null;
  citations: AskCitation[];
};

export type AskEvidence = {
  id: string;
  number: number;
  kind: string;
  document_id: string;
  document_title: string;
  page_num: number;
  language_code: string | null;
  text: string;
  score: number | null;
  source_url: string | null;
  passage_verified: boolean | null;
  used_by: number[];
  relation?: string;
  source_name?: string;
  target_name?: string;
  chunk_index?: number;
};

export type AskTraceStep = {
  step: number;
  tool: string;
  status: string;
  args: Record<string, unknown>;
  summary: string;
  result_count: number | null;
  duration_ms: number;
  output: unknown;
};

export type AskResponse = {
  id: string;
  question: string;
  verdict: "supported" | "partial" | "insufficient_evidence" | string;
  verdict_label: string;
  answer: string;
  statements: AskStatement[];
  evidence: AskEvidence[];
  trace: AskTraceStep[];
  missing: string | null;
  status: string;
  models: Record<string, string>;
  cached: boolean;
  total_ms: number;
  created_at: string;
};

export type AskRecentItem = {
  id: string;
  question: string;
  verdict: string;
  verdict_label: string;
  answer: string;
  created_at: string | null;
};

export class ApiError extends Error {
  status: number;
  detail: unknown;
  constructor(message: string, status: number, detail: unknown) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(path, { cache: "no-store" });
  if (!res.ok) {
    let detail: unknown = null;
    try {
      detail = await res.json();
    } catch {
      detail = await res.text();
    }
    const message =
      typeof detail === "object" && detail && "detail" in detail
        ? typeof (detail as { detail: unknown }).detail === "string"
          ? String((detail as { detail: unknown }).detail)
          : JSON.stringify((detail as { detail: unknown }).detail)
        : `Request failed (${res.status})`;
    throw new ApiError(message, res.status, detail);
  }
  return (await res.json()) as T;
}

export function errorMessage(detail: unknown, fallback: string): string {
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object" && "detail" in detail) {
    const inner = (detail as { detail: unknown }).detail;
    if (typeof inner === "string") return inner;
    if (Array.isArray(inner)) {
      const first = inner[0] as { msg?: string } | undefined;
      return first?.msg ? `Invalid request: ${first.msg}` : JSON.stringify(inner);
    }
    if (inner && typeof inner === "object" && "message" in inner) return String((inner as { message: unknown }).message);
    return JSON.stringify(inner);
  }
  return fallback;
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let detail: unknown = null;
    try {
      detail = await res.json();
    } catch {
      detail = await res.text();
    }
    const fallback = `Request failed (${res.status})`;
    let message = errorMessage(detail, fallback);
    // FastAPI validation errors arrive as a list of {msg, loc}.
    if (Array.isArray(detail)) {
      const first = detail[0] as { msg?: string } | undefined;
      message = first?.msg ? `Invalid request: ${first.msg}` : fallback;
    }
    throw new ApiError(message, res.status, detail);
  }
  return (await res.json()) as T;
}

export const LANGUAGE_NAMES: Record<string, string> = {
  "en-IN": "English",
  "hi-IN": "Hindi",
  "bn-IN": "Bengali",
  "gu-IN": "Gujarati",
  "kn-IN": "Kannada",
  "ml-IN": "Malayalam",
  "mr-IN": "Marathi",
  "od-IN": "Odia",
  "pa-IN": "Punjabi",
  "ta-IN": "Tamil",
  "te-IN": "Telugu",
  "as-IN": "Assamese",
  "ur-IN": "Urdu",
};

export const SCRIPT_NAMES: Record<string, string> = {
  Latn: "Latin",
  Deva: "Devanagari",
  Beng: "Bengali",
  Gujr: "Gujarati",
  Knda: "Kannada",
  Mlym: "Malayalam",
  Orya: "Odia",
  Guru: "Gurmukhi",
  Taml: "Tamil",
  Telu: "Telugu",
};

export function languageLabel(code: string | null | undefined): string {
  if (!code) return "Unknown language";
  return LANGUAGE_NAMES[code] ? `${LANGUAGE_NAMES[code]} (${code})` : code;
}

export const STATUS_META: Record<string, { label: string; className: string }> = {
  submitted: { label: "Submitted", className: "bg-sky-50 text-sky-800 border-sky-200" },
  processing: { label: "Processing", className: "bg-sky-50 text-sky-800 border-sky-200" },
  needs_review: { label: "Needs review", className: "bg-amber-50 text-amber-900 border-amber-200" },
  community_verified: { label: "Community verified", className: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  expert_verified: { label: "Expert verified", className: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  rejected: { label: "Rejected", className: "bg-rose-50 text-rose-800 border-rose-200" },
  superseded: { label: "Superseded", className: "bg-stone-100 text-stone-700 border-stone-200" },
  failed: { label: "Failed", className: "bg-rose-50 text-rose-800 border-rose-200" },
};

export function statusMeta(status: string) {
  return STATUS_META[status] ?? { label: status, className: "bg-stone-100 text-stone-700 border-stone-200" };
}

// Review states for claims, entities and relationships. Extraction only writes
// "proposed"; the rest come from a person's review action.
export const ITEM_STATUS_META: Record<string, { label: string; className: string }> = {
  proposed: { label: "Proposed · not verified", className: "bg-amber-50 text-amber-900 border-amber-200" },
  verified: { label: "Human-verified", className: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  flagged: { label: "Flagged", className: "bg-rose-50 text-rose-800 border-rose-200" },
  corrected: { label: "Corrected · needs approval", className: "bg-sky-50 text-sky-800 border-sky-200" },
};

export function itemStatusMeta(status: string) {
  return ITEM_STATUS_META[status] ?? { label: status, className: "bg-stone-100 text-stone-700 border-stone-200" };
}

export const REVIEW_ACTION_LABELS: Record<string, string> = {
  approve: "Approved",
  flag: "Flagged",
  edit: "Edited",
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return value.toLocaleString("en-IN");
}
