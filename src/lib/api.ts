export interface Config {
  version: string;
  upstream: string;
}

export async function fetchConfig(): Promise<Config> {
  const res = await fetch("/api/config");
  if (!res.ok) throw new Error(`config: HTTP ${res.status}`);
  return (await res.json()) as Config;
}

export async function gql<T>(
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  const res = await fetch("/api/graphql", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const text = await res.text();
  let payload: {
    data?: T;
    error?: string;
    errors?: { message?: string }[];
  };
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(text || `HTTP ${res.status}`);
  }
  const message = payload.errors
    ?.map((err) => err.message)
    .filter(Boolean)
    .join("; ");
  if (!res.ok) throw new Error(payload.error ?? message ?? `HTTP ${res.status}`);
  if (message) throw new Error(message);
  if (payload.data === undefined) throw new Error("empty GraphQL response");
  return payload.data;
}

export type ContentType =
  | "movie"
  | "tv_show"
  | "music"
  | "ebook"
  | "comic"
  | "audiobook"
  | "game"
  | "software"
  | "xxx";

export type FacetValue = string | number | null;

export interface Agg {
  value: FacetValue;
  label: string;
  count: number;
  isEstimate: boolean;
}

export interface Aggregations {
  contentType?: Agg[];
  torrentSource?: Agg[];
  torrentTag?: Agg[];
  torrentFileType?: Agg[];
  language?: Agg[];
  genre?: Agg[];
  releaseYear?: Agg[];
  videoResolution?: Agg[];
  videoSource?: Agg[];
}

export interface TorrentContent {
  id: string;
  infoHash: string;
  contentType: ContentType | null;
  title: string;
  seeders: number | null;
  leechers: number | null;
  publishedAt: string;
  videoResolution: string | null;
  videoSource: string | null;
  videoCodec: string | null;
  releaseGroup: string | null;
  languages: { id: string; name: string }[] | null;
  content: {
    title: string;
    releaseYear: number | null;
    overview: string | null;
    voteAverage: number | null;
    metadataSource: { key: string; name: string };
    externalLinks: { url: string }[];
  } | null;
  torrent: {
    name: string;
    size: number;
    seeders: number | null;
    leechers: number | null;
    filesCount: number | null;
    singleFile: boolean | null;
    fileType: string | null;
    sources: { key: string; name: string }[];
    tagNames: string[];
    magnetUri: string;
  };
}

export interface TorrentFile {
  infoHash: string;
  index: number;
  path: string;
  extension: string | null;
  fileType: string | null;
  size: number;
}

export interface SearchResult {
  totalCount: number;
  totalCountIsEstimate: boolean;
  hasNextPage: boolean | null;
  items: TorrentContent[];
  aggregations: Aggregations;
}

export interface QueueJob {
  id: string;
  queue: string;
  status: "pending" | "retry" | "failed" | "processed";
  priority: number;
  retries: number;
  maxRetries: number;
  runAfter: string;
  ranAt: string | null;
  error: string | null;
  createdAt: string;
}

export interface HealthCheck {
  key: string;
  status: "unknown" | "inactive" | "up" | "down";
  timestamp: string;
  error: string | null;
}

export interface StatusData {
  version: string;
  health: { status: string; checks: HealthCheck[] };
  workers: { listAll: { workers: { key: string; started: boolean }[] } };
}

export interface QueueJobsResult {
  totalCount: number;
  items: QueueJob[];
  aggregations: {
    queue?: { value: string; label: string; count: number }[];
    status?: { value: string; label: string; count: number }[];
  };
}

export const PAGE_SIZE = 20;

export const SEARCH_QUERY = `query TorrentContentSearch($input: TorrentContentSearchQueryInput!) {
  torrentContent {
    search(input: $input) {
      totalCount
      totalCountIsEstimate
      hasNextPage
      items {
        id
        infoHash
        contentType
        title
        seeders
        leechers
        publishedAt
        videoResolution
        videoSource
        videoCodec
        releaseGroup
        languages { id name }
        content {
          title
          releaseYear
          overview
          voteAverage
          metadataSource { key name }
          externalLinks { url }
        }
        torrent {
          name
          size
          seeders
          leechers
          filesCount
          singleFile
          fileType
          sources { key name }
          tagNames
          magnetUri
        }
      }
      aggregations {
        contentType { value label count isEstimate }
        torrentSource { value label count isEstimate }
        torrentTag { value label count isEstimate }
        torrentFileType { value label count isEstimate }
        language { value label count isEstimate }
        genre { value label count isEstimate }
        releaseYear { value label count isEstimate }
        videoResolution { value label count isEstimate }
        videoSource { value label count isEstimate }
      }
    }
  }
}`;

export const FILES_QUERY = `query TorrentFiles($input: TorrentFilesQueryInput!) {
  torrent {
    files(input: $input) {
      totalCount
      items { infoHash index path extension fileType size }
    }
  }
}`;

export const STATUS_QUERY = `query Status {
  version
  health { status checks { key status timestamp error } }
  workers { listAll { workers { key started } } }
}`;

export const QUEUE_QUERY = `query QueueJobs($input: QueueJobsQueryInput!) {
  queue {
    jobs(input: $input) {
      totalCount
      items { id queue status priority retries maxRetries runAfter ranAt error createdAt }
      aggregations {
        queue { value label count }
        status { value label count }
      }
    }
  }
}`;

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

function graphqlFacets(state: SearchState): Record<string, unknown> {
  const facets: Record<string, unknown> = {
    contentType: state.type
      ? { aggregate: true, filter: [state.type === "null" ? null : state.type] }
      : { aggregate: true },
  };
  for (const def of FACET_DEFS) {
    if (!facetRelevant(def.key, state.type)) continue;
    const filter = state.filters[def.key] ?? [];
    if (!state.open.includes(def.key) && !filter.length) continue;
    facets[def.key] = {
      aggregate: true,
      ...(filter.length ? { filter, logic: "or" } : {}),
    };
  }
  return facets;
}

export async function searchTorrents(state: SearchState): Promise<SearchResult> {
  const data = await gql<{ torrentContent: { search: SearchResult } }>(
    SEARCH_QUERY,
    {
      input: {
        queryString: state.q || undefined,
        limit: PAGE_SIZE,
        page: state.page,
        totalCount: true,
        hasNextPage: true,
        orderBy: [{ field: state.sort, descending: state.desc }],
        facets: graphqlFacets(state),
      },
    },
  );
  return data.torrentContent.search;
}

export async function fetchTorrent(infoHash: string): Promise<TorrentContent | null> {
  const data = await gql<{ torrentContent: { search: SearchResult } }>(
    SEARCH_QUERY,
    {
      input: { infoHashes: [infoHash], limit: 1, totalCount: true },
    },
  );
  return data.torrentContent.search.items[0] ?? null;
}

export async function fetchTorrentFiles(
  infoHash: string,
): Promise<{ totalCount: number; items: TorrentFile[] }> {
  const data = await gql<{
    torrent: { files: { totalCount: number; items: TorrentFile[] } };
  }>(FILES_QUERY, {
    input: {
      infoHashes: [infoHash],
      limit: 100,
      orderBy: [{ field: "index", descending: false }],
    },
  });
  return data.torrent.files;
}

export async function fetchStatus(): Promise<StatusData> {
  return gql<StatusData>(STATUS_QUERY);
}

export async function fetchQueue(): Promise<QueueJobsResult> {
  const data = await gql<{ queue: { jobs: QueueJobsResult } }>(QUEUE_QUERY, {
    input: {
      limit: 25,
      totalCount: true,
      orderBy: [{ field: "created_at", descending: true }],
      facets: { status: { aggregate: true }, queue: { aggregate: true } },
    },
  });
  return data.queue.jobs;
}

const languageNames =
  typeof Intl !== "undefined" && "DisplayNames" in Intl
    ? new Intl.DisplayNames(["en"], { type: "language" })
    : null;

export function languageLabel(code: string): string {
  try {
    return languageNames?.of(code) ?? code;
  } catch {
    return code;
  }
}

export function contentTypeLabel(
  value: string | null | undefined,
  plural = false,
): string {
  const entry = CONTENT_TYPE_LABELS[value ?? "null"];
  if (!entry) return value ?? "Unknown";
  return plural ? entry[1] : entry[0];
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
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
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

export function facetAggregations(
  result: SearchResult,
  key: FacetKey,
): Agg[] {
  const list = (result.aggregations as Record<string, Agg[] | undefined>)[key] ?? [];
  return [...list].sort((a, b) => b.count - a.count);
}
