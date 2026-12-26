import { afterEach, describe, expect, it, vi } from "vitest";
import { proxy } from "../lib/proxy";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("upstream proxy", () => {
  it("forwards allowed paths to PANEL_API_ORIGIN", async () => {
    vi.stubEnv("PANEL_API_ORIGIN", "http://bitmagnet:3333/");
    const upstream = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", upstream);
    const res = await proxy(new Request("http://panel.local/api/graphql?x=1", { method: "POST", body: "{}" }));
    expect(res.status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(1);
    const [url, init] = upstream.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("http://bitmagnet:3333/api/graphql?x=1");
    expect(init.method).toBe("POST");
  });

  it("rejects other paths and returns 502 on upstream failure", async () => {
    vi.stubEnv("PANEL_API_ORIGIN", "http://bitmagnet:3333");
    const notAllowed = await proxy(new Request("http://panel.local/secret"));
    expect(notAllowed.status).toBe(404);

    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("down"))));
    const failed = await proxy(new Request("http://panel.local/up"));
    expect(failed.status).toBe(502);
    await expect(failed.json()).resolves.toEqual({ error: "bitmagnet upstream is unreachable" });
  });
});
