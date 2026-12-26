import { FILES_QUERY, QUEUE_QUERY, SEARCH_QUERY, STATUS_QUERY, searchInput } from "./queries";
import type { SearchState } from "./search";
import type { Config, QueueJobsResult, SearchResult, StatusData, TorrentContent, TorrentFile } from "./types";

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

export type Client = {
  search(state: SearchState): Promise<ApiResult<SearchResult>>;
  fetchTorrent(infoHash: string): Promise<ApiResult<TorrentContent | null>>;
  fetchTorrentFiles(infoHash: string): Promise<ApiResult<{ totalCount: number; items: TorrentFile[] }>>;
  fetchStatus(): Promise<ApiResult<StatusData>>;
  fetchQueue(): Promise<ApiResult<QueueJobsResult>>;
  fetchConfig(): Promise<ApiResult<Config>>;
};

export function createClient(options: ClientOptions = {}): Client {
  const baseUrl = (options.baseUrl ?? "").replace(/\/$/, "");
  const request = options.fetch ?? globalThis.fetch;

  async function graphql<T>(query: string, variables: Record<string, unknown> = {}): Promise<ApiResult<T>> {
    try {
      const res = await request(`${baseUrl}/api/graphql`, {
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
    async fetchConfig() {
      try {
        const res = await request(`${baseUrl}/api/config`);
        if (!res.ok) return { ok: false, error: new ApiError("http", `config: HTTP ${res.status}`, res.status) };
        return { ok: true, data: (await res.json()) as Config };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { ok: false, error: new ApiError("network", message) };
      }
    },
  };
}
