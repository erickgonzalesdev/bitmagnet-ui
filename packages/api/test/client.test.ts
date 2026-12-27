import { describe, expect, it, vi } from "vitest";
import { createClient } from "../src/client";
import { parseSearch } from "../src/search";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("api client", () => {
  it("posts search queries and unwraps results", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const client = createClient({
      fetch: async (url, init) => {
        calls.push({ url: String(url), init });
        return jsonResponse({
          data: { torrentContent: { search: { totalCount: 1, totalCountIsEstimate: false, hasNextPage: false, items: [], aggregations: {} } } },
        });
      },
    });
    const res = await client.search(parseSearch("?q=test&type=movie"));
    expect(res.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("/api/graphql");
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.query).toContain("TorrentContentSearch");
    expect(body.variables.input.queryString).toBe("test");
    expect(body.variables.input.facets.contentType.filter).toEqual(["movie"]);
  });

  it("surfaces graphql and http errors", async () => {
    const client = createClient({
      fetch: async () => jsonResponse({ errors: [{ message: "boom" }] }),
    });
    const res = await client.fetchStatus();
    if (res.ok) throw new Error("expected failure");
    expect(res.error.message).toBe("boom");

    const httpClient = createClient({
      fetch: async () => jsonResponse({ error: "upstream unreachable" }, 502),
    });
    const httpRes = await httpClient.fetchConfig();
    if (httpRes.ok) throw new Error("expected failure");
    expect(httpRes.error.kind).toBe("http");
    expect(httpRes.error.status).toBe(502);
  });

  it("catches network errors", async () => {
    const client = createClient({
      fetch: vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    });
    const res = await client.fetchQueue();
    if (res.ok) throw new Error("expected failure");
    expect(res.error.kind).toBe("network");
  });
});

describe("provider api client", () => {
  it("builds prowlarr search queries and posts qBittorrent actions", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const client = createClient({
      fetch: async (url, init) => {
        calls.push({ url: String(url), init });
        return jsonResponse(url.toString().startsWith("/api/prowlarr")
          ? [{ title: "Release", indexer: "Demo" }]
          : { ok: true });
      },
    });

    const search = await client.searchProwlarr({ q: "matrix", categories: [2000, 5000], limit: 10 });
    expect(search.ok).toBe(true);
    expect(calls[0].url).toBe("/api/prowlarr/search?q=matrix&categories=2000%2C5000&limit=10");

    await client.addTorrent({ urls: "magnet:?xt=urn:btih:abc", category: "movies" });
    expect(calls[1].url).toBe("/api/torrents/add");
    expect(JSON.parse(String(calls[1].init?.body))).toMatchObject({
      urls: "magnet:?xt=urn:btih:abc",
      category: "movies",
    });

    await client.torrentAction({ action: "delete", hashes: "abc", deleteFiles: true });
    expect(calls[2].url).toBe("/api/torrents/action");
    expect(JSON.parse(String(calls[2].init?.body))).toEqual({
      action: "delete",
      hashes: "abc",
      deleteFiles: true,
    });
  });

  it("implements soulseek endpoints", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const client = createClient({
      fetch: async (url, init) => {
        calls.push({ url: String(url), init });
        if (url.toString().includes("/search")) {
          return jsonResponse({ id: "search-1", isComplete: true, responses: [] });
        }
        return jsonResponse({ ok: true });
      },
    });
    const started = await client.startSoulseekSearch("album");
    expect(started.ok).toBe(true);
    expect(calls[0].url).toBe("/api/soulseek/search");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ query: "album" });

    const fetched = await client.fetchSoulseekSearch("search-1");
    expect(fetched.ok).toBe(true);
    expect(calls[1].url).toBe("/api/soulseek/search/search-1");

    await client.downloadSoulseek({ username: "peer", files: [{ filename: "a.flac", size: 10 }] });
    expect(calls[2].url).toBe("/api/soulseek/download");

    await client.soulseekAction({ action: "cancel", username: "peer", id: "t1" });
    expect(calls[3].url).toBe("/api/soulseek/action");
  });

  it("implements books, library, and jellyfin endpoints", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const client = createClient({
      fetch: async (url, init) => {
        calls.push({ url: String(url), init });
        if (url.toString().startsWith("/api/books/search")) {
          return jsonResponse({ items: [{ id: "a:b", source: "annas", md5: "a".repeat(32), title: "Book" }], errors: [] });
        }
        if (url.toString() === "/api/books/download") {
          return jsonResponse({
            book: { id: "b1", title: "Book", format: "epub", filename: "b1.epub", size: 1, addedAt: 1 },
            duplicate: false,
          });
        }
        if (url.toString() === "/api/library") {
          return jsonResponse([{ id: "b1", title: "Book", format: "epub", filename: "b1.epub", size: 1, addedAt: 1 }]);
        }
        if (url.toString() === "/api/jellyfin/items?q=matrix&limit=5") {
          return jsonResponse([{ id: "m1", name: "Matrix", type: "Movie" }]);
        }
        if (url.toString() === "/api/jellyfin/status") {
          return jsonResponse({ ServerName: "Home", Version: "10.10.0" });
        }
        return jsonResponse({ ok: true });
      },
    });

    const books = await client.searchBooks({ q: "dune", format: "epub", language: "English", limit: 10 });
    expect(books.ok).toBe(true);
    expect(calls[0].url).toBe("/api/books/search?q=dune&format=epub&language=English&limit=10");

    const saved = await client.downloadBook({
      source: "annas",
      md5: "a".repeat(32),
      title: "Book",
      format: "epub",
    });
    expect(saved.ok).toBe(true);
    expect(calls[1].url).toBe("/api/books/download");
    expect(JSON.parse(String(calls[1].init?.body))).toMatchObject({ source: "annas", format: "epub" });

    const library = await client.fetchLibrary();
    expect(library.ok).toBe(true);
    expect(calls[2].url).toBe("/api/library");

    const removed = await client.removeLibraryBook("b1");
    expect(removed.ok).toBe(true);
    expect(calls[3].url).toBe("/api/library/b1");
    expect(calls[3].init?.method).toBe("DELETE");

    const status = await client.fetchJellyfinStatus();
    expect(status.ok).toBe(true);
    expect(calls[4].url).toBe("/api/jellyfin/status");

    const items = await client.searchJellyfin({ q: "matrix", limit: 5 });
    expect(items.ok).toBe(true);
    expect(calls[5].url).toBe("/api/jellyfin/items?q=matrix&limit=5");
  });

  it("reads, updates, and resets settings", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const client = createClient({
      fetch: async (url, init) => {
        calls.push({ url: String(url), init });
        return jsonResponse({ bitmagnetUrl: "http://127.0.0.1:3333", storedOverrides: true });
      },
    });

    const fetched = await client.fetchSettings();
    expect(fetched.ok).toBe(true);
    expect(calls[0].url).toBe("/api/settings");

    const saved = await client.updateSettings({
      prowlarrUrl: "http://prowlarr:9696",
      prowlarrApiKey: "secret",
      clearSecrets: ["qbittorrentPassword"],
    });
    expect(saved.ok).toBe(true);
    expect(calls[1].url).toBe("/api/settings");
    expect(calls[1].init?.method).toBe("PUT");
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({
      prowlarrUrl: "http://prowlarr:9696",
      prowlarrApiKey: "secret",
      clearSecrets: ["qbittorrentPassword"],
    });

    const reset = await client.resetSettings();
    expect(reset.ok).toBe(true);
    expect(calls[2].url).toBe("/api/settings");
    expect(calls[2].init?.method).toBe("DELETE");
  });
});
