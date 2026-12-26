import type { Agg, ContentType, FacetValue, SearchResult } from "./types";

export const PAGE_SIZE = 20;

export const CONTENT_TYPES: ContentType[] = [
  "movie",
  "tv_show",
  "music",
  "ebook",
  "comic",
  "audiobook",
  "software",
  "game",
  "xxx",
];

const CONTENT_TYPE_LABELS: Record<string, [string, string]> = {
  movie: ["Movie", "Movies"],
  tv_show: ["TV Show", "TV Shows"],
  music: ["Music", "Music"],
  ebook: ["E-Book", "E-Books"],
  comic: ["Comic", "Comics"],
  audiobook: ["Audiobook", "Audiobooks"],
  software: ["Software", "Software"],
  game: ["Game", "Games"],
  xxx: ["XXX", "XXX"],
  null: ["Unknown", "Unknown"],
};

export const FACET_DEFS = [
  { key: "torrentSource", label: "Source" },
  { key: "torrentTag", label: "Tag" },
  { key: "torrentFileType", label: "File type" },
  { key: "language", label: "Language" },
  { key: "genre", label: "Genre" },
  { key: "videoResolution", label: "Resolution", allowNull: true },
  { key: "videoSource", label: "Video source", allowNull: true },
  { key: "releaseYear", label: "Year", allowNull: true, numeric: true },
] as const;

export type FacetKey = (typeof FACET_DEFS)[number]["key"];

const CONTEXTUAL_FACETS: Partial<Record<FacetKey, string[]>> = {
  genre: ["movie", "tv_show"],
  videoResolution: ["movie", "tv_show", "xxx"],
  videoSource: ["movie", "tv_show", "xxx"],
};

export function facetRelevant(key: FacetKey, type: string): boolean {
  const allowed = CONTEXTUAL_FACETS[key];
  return !allowed || allowed.includes(type);
}

export const SORT_OPTIONS = [
  { value: "relevance", label: "Relevance" },
  { value: "published_at", label: "Published" },
  { value: "updated_at", label: "Updated" },
  { value: "size", label: "Size" },
  { value: "files_count", label: "Files" },
  { value: "seeders", label: "Seeders" },
  { value: "leechers", label: "Leechers" },
  { value: "name", label: "Name" },
] as const;

export type SortField = (typeof SORT_OPTIONS)[number]["value"];

const SORT_FIELDS: string[] = SORT_OPTIONS.map((option) => option.value);

export interface SearchState {
  q: string;
  page: number;
  type: string;
  sort: SortField;
  desc: boolean;
  open: FacetKey[];
  filters: Partial<Record<FacetKey, FacetValue[]>>;
}

function isFacetKey(value: string): value is FacetKey {
  return FACET_DEFS.some((def) => def.key === value);
}

export function parseSearch(search: string): SearchState {
  const params = new URLSearchParams(search);
  const q = (params.get("q") ?? "").trim();
  const rawSort = params.get("sort") ?? "";
  let sort: SortField = SORT_FIELDS.includes(rawSort)
    ? (rawSort as SortField)
    : q
      ? "relevance"
      : "published_at";
  if (!q && sort === "relevance") sort = "published_at";
  const rawType = params.get("type") ?? "";
  const type =
    rawType === "null" || CONTENT_TYPES.includes(rawType as ContentType)
      ? rawType
      : "";
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const desc = params.has("dir") ? params.get("dir") !== "asc" : true;

  const filters: Partial<Record<FacetKey, FacetValue[]>> = {};
  for (const [name, raw] of params.entries()) {
    if (!name.startsWith("f.")) continue;
    const key = name.slice(2);
    if (!isFacetKey(key) || !facetRelevant(key, type)) continue;
    const def = FACET_DEFS.find((item) => item.key === key);
    let value: FacetValue = raw;
    if (raw === "null" && def && "allowNull" in def && def.allowNull) {
      value = null;
    } else if (def && "numeric" in def && def.numeric) {
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) continue;
      value = parsed;
    }
    const values = filters[key] ?? [];
    if (!values.some((item) => item === value)) values.push(value);
    filters[key] = values;
  }

  const open = new Set<FacetKey>();
  for (const key of (params.get("o") ?? "").split(",")) {
    if (isFacetKey(key) && facetRelevant(key, type)) open.add(key);
  }
  for (const key of Object.keys(filters) as FacetKey[]) open.add(key);

  return { q, page, type, sort, desc, open: [...open], filters };
}

export function toSearch(state: SearchState): string {
  const params = new URLSearchParams();
  if (state.q) params.set("q", state.q);
  if (state.type) params.set("type", state.type);
  if (state.page > 1) params.set("page", String(state.page));
  const defaultSort: SortField = state.q ? "relevance" : "published_at";
  if (state.sort !== defaultSort) params.set("sort", state.sort);
  if (!state.desc) params.set("dir", "asc");
  const open = state.open.filter((key) => facetRelevant(key, state.type));
  if (open.length) params.set("o", open.join(","));
  for (const def of FACET_DEFS) {
    if (!facetRelevant(def.key, state.type)) continue;
    for (const value of state.filters[def.key] ?? []) {
      params.append(`f.${def.key}`, value === null ? "null" : String(value));
    }
  }
  return params.toString();
}

export function searchUrl(state: SearchState): string {
  const query = toSearch(state);
  return query ? `/?${query}` : "/";
}

const CONTENT_TYPE_LABELS_ENTRY = (value: string | null | undefined, plural: boolean) => {
  const entry = CONTENT_TYPE_LABELS[value ?? "null"];
  if (!entry) return value ?? "Unknown";
  return plural ? entry[1] : entry[0];
};

export function contentTypeLabel(value: string | null | undefined, plural = false): string {
  return CONTENT_TYPE_LABELS_ENTRY(value, plural);
}

export function languageLabel(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function formatResolution(value: string | null | undefined): string {
  if (!value) return "";
  return value.replace(/^V/, "");
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString();
}

export function facetValueLabel(key: FacetKey, agg: Agg): string {
  if (agg.value === null || agg.value === undefined) return "Unknown";
  if (key === "videoResolution") return formatResolution(String(agg.value));
  if (key === "videoSource") return String(agg.value);
  if (key === "releaseYear") return String(agg.value);
  if (key === "language") return languageLabel(String(agg.value));
  return agg.label || String(agg.value);
}

export function facetAggregations(result: SearchResult, key: FacetKey): Agg[] {
  const list = (result.aggregations as Record<string, Agg[] | undefined>)[key] ?? [];
  return [...list].sort((a, b) => b.count - a.count);
}

export function formatSpeed(bytesPerSecond: number | null | undefined): string {
  if (bytesPerSecond == null) return "—";
  return `${formatBytes(bytesPerSecond)}/s`;
}

export function formatPercent(progress: number | null | undefined): string {
  if (progress == null) return "—";
  return `${Math.round(progress * 100)}%`;
}

export function formatEta(seconds: number | null | undefined): string {
  if (seconds == null || seconds < 0 || seconds >= 8640000) return "∞";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${secs}` : `${minutes}:${secs}`;
}

export function formatBitrate(value: number | null | undefined): string {
  if (value == null) return "—";
  const kbps = value >= 10000 ? Math.round(value / 1000) : Math.round(value);
  return `${kbps} kbps`;
}

export function qbitStateLabel(state: string): string {
  const labels: Record<string, string> = {
    downloading: "downloading",
    stalledDL: "stalled",
    metaDL: "metadata",
    forcedDL: "downloading",
    queuedDL: "queued",
    uploading: "seeding",
    stalledUP: "seeding",
    forcedUP: "seeding",
    queuedUP: "queued",
    pausedDL: "paused",
    pausedUP: "paused",
    stoppedDL: "stopped",
    stoppedUP: "stopped",
    checkingDL: "checking",
    checkingUP: "checking",
    error: "error",
    missingFiles: "missing files",
  };
  return labels[state] ?? state;
}

export function slskdStateLabel(state: string | number | null | undefined): string {
  if (state == null) return "—";
  if (typeof state === "string") return state.trim() || "—";
  const flags: [number, string][] = [
    [1, "Requested"],
    [2, "Queued"],
    [4, "Initializing"],
    [8, "InProgress"],
    [16, "Completed"],
    [32, "Succeeded"],
    [64, "Cancelled"],
    [128, "TimedOut"],
    [256, "Errored"],
    [512, "Rejected"],
    [1024, "Aborted"],
    [2048, "Locally"],
    [4096, "Remotely"],
  ];
  const parts = flags.filter(([bit]) => (state & bit) === bit).map(([, label]) => label);
  return parts.length ? parts.join(" · ") : "None";
}
