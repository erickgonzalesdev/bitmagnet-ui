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
