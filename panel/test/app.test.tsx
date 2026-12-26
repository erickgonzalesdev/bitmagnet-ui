import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { PanelApp } from "../components/PanelApp";

const item = {
  id: "1",
  infoHash: "a".repeat(40),
  contentType: "movie",
  title: "The Matrix",
  seeders: 42,
  leechers: 3,
  publishedAt: "2024-01-02T00:00:00Z",
  videoResolution: "V1080P",
  videoSource: "BluRay",
  videoCodec: "x264",
  releaseGroup: "GROUP",
  languages: [{ id: "en", name: "English" }],
  content: {
    title: "The Matrix",
    releaseYear: 1999,
    overview: "A hacker learns the truth.",
    voteAverage: 8.2,
    metadataSource: { key: "tmdb", name: "TMDB" },
    externalLinks: [{ url: "https://www.themoviedb.org/movie/603" }],
  },
  torrent: {
    name: "The.Matrix.1999.1080p.BluRay.x264-GROUP",
    size: 8 * 1024 ** 3,
    seeders: 42,
    leechers: 3,
    filesCount: 2,
    singleFile: false,
    fileType: "video",
    sources: [{ key: "tpb", name: "TPB" }],
    tagNames: ["classic"],
    magnetUri: "magnet:?xt=urn:btih:" + "a".repeat(40),
  },
};

function response(data: unknown) {
  return Promise.resolve(new Response(JSON.stringify({ data }), { status: 200 }));
}

const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  if (url === "/api/config") {
    return Promise.resolve(new Response(JSON.stringify({ version: "dev", upstream: "http://bitmagnet:3333" }), { status: 200 }));
  }
  const body = JSON.parse(String(init?.body)) as { query: string };
  if (body.query.includes("TorrentFiles")) {
    return response({ torrent: { files: { totalCount: 1, items: [{ infoHash: item.infoHash, index: 0, path: "movie.mkv", extension: "mkv", fileType: "video", size: 1024 }] } } });
  }
  if (body.query.includes("QueueJobs")) {
    return response({ queue: { jobs: { totalCount: 1, items: [{ id: "j1", queue: "process", status: "succeeded", priority: 0, retries: 0, maxRetries: 3, runAfter: null, ranAt: null, error: null, createdAt: "2024-01-02T00:00:00Z", updatedAt: "2024-01-02T00:00:01Z" }], aggregations: {} } } });
  }
  if (body.query.includes("Status")) {
    return response({ version: "dev", health: { status: "healthy", checks: [{ key: "db", status: "healthy", timestamp: "2024-01-02T00:00:00Z", error: null }] }, workers: { listAll: { workers: [{ key: "worker-1", started: true }] } } });
  }
  return response({
    torrentContent: {
      search: {
        totalCount: 1,
        totalCountIsEstimate: false,
        hasNextPage: false,
        items: [item],
        aggregations: { contentType: [{ value: "movie", label: "Movies", count: 1, isEstimate: false }] },
      },
    },
  });
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

describe("panel app", () => {
  it("renders search results and navigation", async () => {
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/?q=matrix");
    render(<PanelApp />);
    expect(await screen.findByText("The Matrix")).toBeTruthy();
    expect(screen.getByText("The.Matrix.1999.1080p.BluRay.x264-GROUP")).toBeTruthy();
    expect(await screen.findByText("http://bitmagnet:3333 · vdev")).toBeTruthy();
  });

  it("renders status and torrent routes", async () => {
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/status");
    const status = render(<PanelApp />);
    expect(await screen.findByText("worker-1")).toBeTruthy();
    expect(screen.getAllByText("succeeded").length).toBe(1);
    status.unmount();

    window.history.replaceState(null, "", `/t/${item.infoHash}`);
    render(<PanelApp />);
    expect(await screen.findByText("movie.mkv")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("A hacker learns the truth.")).toBeTruthy());
  });
});
