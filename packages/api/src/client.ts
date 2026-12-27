import { FILES_QUERY, QUEUE_QUERY, SEARCH_QUERY, STATUS_QUERY, searchInput } from "./queries";
import type { SearchState } from "./search";
import type {
  BookDownloadInput,
  BookDownloadResult,
  BookSearchResponse,
  Config,
  JellyfinItem,
  JellyfinStatus,
  LibraryBook,
  MediaFilter,
  ProwlarrRelease,
  QueueJobsResult,
  SearchResult,
  SettingsPatch,
  SettingsView,
  SlskdSearch,
  SoulseekStatus,
  StatusData,
  TorrentContent,
  TorrentFile,
  TorrentsData,
} from "./types";

export type ApiErrorKind = "http" | "graphql" | "network";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | undefined;

  constructor(kind: ApiErrorKind, message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
  }
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export type ClientOptions = {
  baseUrl?: string;
  fetch?: typeof fetch;
};

export type ProwlarrSearchInput = {
  q: string;
  categories?: number[];
  limit?: number;
  offset?: number;
};

export type AddTorrentInput = {
  urls: string;
  savepath?: string;
  category?: string;
};

export type TorrentActionInput = {
  action: "pause" | "resume" | "delete";
  hashes: string;
  deleteFiles?: boolean;
};

export type SoulseekActionInput =
  | { action: "cancel"; username: string; id: string }
  | { action: "clear_completed" };

export type Client = {
  search(state: SearchState): Promise<ApiResult<SearchResult>>;
  fetchTorrent(infoHash: string): Promise<ApiResult<TorrentContent | null>>;
  fetchTorrentFiles(infoHash: string): Promise<ApiResult<{ totalCount: number; items: TorrentFile[] }>>;
  fetchStatus(): Promise<ApiResult<StatusData>>;
  fetchQueue(): Promise<ApiResult<QueueJobsResult>>;
  fetchConfig(): Promise<ApiResult<Config>>;
  searchProwlarr(input: ProwlarrSearchInput): Promise<ApiResult<ProwlarrRelease[]>>;
  fetchTorrents(): Promise<ApiResult<TorrentsData>>;
  addTorrent(input: AddTorrentInput): Promise<ApiResult<{ ok: true }>>;
  torrentAction(input: TorrentActionInput): Promise<ApiResult<{ ok: true }>>;
  fetchSoulseekStatus(): Promise<ApiResult<SoulseekStatus>>;
  startSoulseekSearch(query: string): Promise<ApiResult<SlskdSearch>>;
  fetchSoulseekSearch(id: string): Promise<ApiResult<SlskdSearch>>;
  downloadSoulseek(input: {
    username: string;
    files: { filename: string; size: number }[];
  }): Promise<ApiResult<{ ok: true }>>;
  soulseekAction(input: SoulseekActionInput): Promise<ApiResult<{ ok: true }>>;
  fetchJellyfinStatus(): Promise<ApiResult<JellyfinStatus>>;
  searchJellyfin(input: { q: string; limit?: number; offset?: number }): Promise<ApiResult<JellyfinItem[]>>;
  fetchJellyfinItem(id: string): Promise<ApiResult<JellyfinItem>>;
  searchBooks(input: BookSearchStateInput): Promise<ApiResult<BookSearchResponse>>;
  downloadBook(input: BookDownloadInput): Promise<ApiResult<BookDownloadResult>>;
  fetchLibrary(): Promise<ApiResult<LibraryBook[]>>;
  removeLibraryBook(id: string): Promise<ApiResult<{ ok: true }>>;
  fetchSettings(): Promise<ApiResult<SettingsView>>;
  updateSettings(patch: SettingsPatch): Promise<ApiResult<SettingsView>>;
  resetSettings(): Promise<ApiResult<SettingsView>>;
};

export type BookSearchStateInput = {
  q: string;
  format?: string;
  language?: string;
  limit?: number;
};

function errorMessage(payload: unknown, status: number, text: string): string {
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    if (typeof record.error === "string" && record.error) return record.error;
    if (typeof record.message === "string" && record.message) return record.message;
  }
  return text.trim() || `HTTP ${status}`;
}

export function createClient(options: ClientOptions = {}): Client {
  const baseUrl = (options.baseUrl ?? "").replace(/\/$/, "");
  const fetchImpl = options.fetch ?? globalThis.fetch;

  async function request<T>(path: string, init: RequestInit = {}): Promise<ApiResult<T>> {
    try {
      const res = await fetchImpl(`${baseUrl}${path}`, init);
      const text = await res.text();
      let payload: unknown = null;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          if (!res.ok) return { ok: false, error: new ApiError("http", text || `HTTP ${res.status}`, res.status) };
          return { ok: false, error: new ApiError("http", "invalid JSON response", res.status) };
        }
      }
      if (!res.ok) {
        return {
          ok: false,
          error: new ApiError("http", errorMessage(payload, res.status, text), res.status),
        };
      }
      return { ok: true, data: payload as T };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, error: new ApiError("network", message) };
    }
  }

  function postJson<T>(path: string, body: unknown): Promise<ApiResult<T>> {
    return request<T>(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async function graphql<T>(query: string, variables: Record<string, unknown> = {}): Promise<ApiResult<T>> {
    try {
      const res = await fetchImpl(`${baseUrl}/api/graphql`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query, variables }),
      });
      const text = await res.text();
      let payload: { data?: T; error?: string; errors?: { message?: string }[] };
      try {
        payload = JSON.parse(text) as typeof payload;
      } catch {
        if (!res.ok) return { ok: false, error: new ApiError("http", text || `HTTP ${res.status}`, res.status) };
        return { ok: false, error: new ApiError("graphql", text || "invalid GraphQL response") };
      }
      const message = payload.errors?.map((err) => err.message).filter(Boolean).join("; ");
      if (!res.ok) {
        return { ok: false, error: new ApiError("http", payload.error ?? message ?? `HTTP ${res.status}`, res.status) };
      }
      if (message) return { ok: false, error: new ApiError("graphql", message) };
      if (payload.data === undefined) return { ok: false, error: new ApiError("graphql", "empty GraphQL response") };
      return { ok: true, data: payload.data };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, error: new ApiError("network", message) };
    }
  }

  return {
    async search(state) {
      const res = await graphql<{ torrentContent: { search: SearchResult } }>(SEARCH_QUERY, {
        input: searchInput(state),
      });
      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, data: res.data.torrentContent.search };
    },
    async fetchTorrent(infoHash) {
      const res = await graphql<{ torrentContent: { search: SearchResult } }>(SEARCH_QUERY, {
        input: { infoHashes: [infoHash], limit: 1, totalCount: true },
      });
      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, data: res.data.torrentContent.search.items[0] ?? null };
    },
    async fetchTorrentFiles(infoHash) {
      const res = await graphql<{ torrent: { files: { totalCount: number; items: TorrentFile[] } } }>(FILES_QUERY, {
        input: {
          infoHashes: [infoHash],
          limit: 100,
          orderBy: [{ field: "index", descending: false }],
        },
      });
      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, data: res.data.torrent.files };
    },
    fetchStatus() {
      return graphql<StatusData>(STATUS_QUERY);
    },
    async fetchQueue() {
      const res = await graphql<{ queue: { jobs: QueueJobsResult } }>(QUEUE_QUERY, {
        input: {
          limit: 25,
          totalCount: true,
          orderBy: [{ field: "created_at", descending: true }],
          facets: { status: { aggregate: true }, queue: { aggregate: true } },
        },
      });
      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, data: res.data.queue.jobs };
    },
    fetchConfig() {
      return request<Config>("/api/config");
    },
    searchProwlarr(input) {
      const params = new URLSearchParams();
      params.set("q", input.q);
      if (input.categories?.length) params.set("categories", input.categories.join(","));
      if (input.limit != null) params.set("limit", String(input.limit));
      if (input.offset != null) params.set("offset", String(input.offset));
      return request<ProwlarrRelease[]>(`/api/prowlarr/search?${params.toString()}`);
    },
    fetchTorrents() {
      return request<TorrentsData>("/api/torrents");
    },
    addTorrent(input) {
      return postJson<{ ok: true }>("/api/torrents/add", input);
    },
    torrentAction(input) {
      return postJson<{ ok: true }>("/api/torrents/action", input);
    },
    fetchSoulseekStatus() {
      return request<SoulseekStatus>("/api/soulseek/status");
    },
    startSoulseekSearch(query) {
      return postJson<SlskdSearch>("/api/soulseek/search", { query });
    },
    fetchSoulseekSearch(id) {
      return request<SlskdSearch>(`/api/soulseek/search/${encodeURIComponent(id)}`);
    },
    downloadSoulseek(input) {
      return postJson<{ ok: true }>("/api/soulseek/download", input);
    },
    soulseekAction(input) {
      return postJson<{ ok: true }>("/api/soulseek/action", input);
    },
    fetchJellyfinStatus() {
      return request<JellyfinStatus>("/api/jellyfin/status");
    },
    searchJellyfin(input) {
      const params = new URLSearchParams();
      params.set("q", input.q.trim());
      if (input.limit != null) params.set("limit", String(input.limit));
      if (input.offset != null) params.set("offset", String(input.offset));
      return request<JellyfinItem[]>(`/api/jellyfin/items?${params.toString()}`);
    },
    fetchJellyfinItem(id) {
      return request<JellyfinItem>(`/api/jellyfin/items/${encodeURIComponent(id)}`);
    },
    searchBooks(input) {
      const params = new URLSearchParams();
      params.set("q", input.q.trim());
      if (input.format) params.set("format", input.format);
      if (input.language) params.set("language", input.language);
      if (input.limit != null) params.set("limit", String(input.limit));
      return request<BookSearchResponse>(`/api/books/search?${params.toString()}`);
    },
    downloadBook(input) {
      return postJson<BookDownloadResult>("/api/books/download", input);
    },
    fetchLibrary() {
      return request<LibraryBook[]>("/api/library");
    },
    removeLibraryBook(id) {
      return request<{ ok: true }>(`/api/library/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    fetchSettings() {
      return request<SettingsView>("/api/settings");
    },
    updateSettings(patch) {
      return request<SettingsView>("/api/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
    },
    resetSettings() {
      return request<SettingsView>("/api/settings", { method: "DELETE" });
    },
  };
}

export type { MediaFilter };
