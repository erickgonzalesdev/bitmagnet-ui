import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    magnetUri: `magnet:?xt=urn:btih:${'a'.repeat(40)}`,
  },
};

type ProviderName =
  | "prowlarr"
  | "qbittorrent"
  | "soulseek"
  | "jellyfin"
  | "annasArchive"
  | "libgen"
  | "library";

let enabled: ProviderName[] = [];

function providerConfig(name: ProviderName) {
  const configured = enabled.includes(name);
  return { configured, url: configured ? `http://${name}:9999` : null };
}

function response(data: unknown) {
  return Promise.resolve(new Response(JSON.stringify({ data }), { status: 200 }));
}

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

const settingsView = {
  bitmagnetUrl: "http://bitmagnet:3333",
  prowlarrUrl: "",
  prowlarrApiKeySet: false,
  qbittorrentUrl: "",
  qbittorrentUsername: "",
  qbittorrentPasswordSet: false,
  slskdUrl: "",
  slskdApiKeySet: false,
  jellyfinUrl: "",
  jellyfinApiKeySet: false,
  jellyfinUserId: "",
  jellyfinUserName: "",
  annasArchiveUrl: "",
  annasArchiveApiKeySet: false,
  annasArchiveCookieSet: false,
  libgenUrl: "",
  libgenSearchPath: "",
  booksDir: "",
  bookSourcePriority: "annas,libgen",
  appearance: { theme: "default", colors: {}, fonts: {} },
  storedOverrides: false,
};

const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  if (url === "/api/settings") {
    const method = init?.method ?? "GET";
    if (method === "PUT") {
      const patch = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return json({
        ...settingsView,
        ...patch,
        appearance: patch.appearance ?? settingsView.appearance,
        prowlarrApiKey: undefined,
        prowlarrApiKeySet: Boolean(patch.prowlarrApiKey) || settingsView.prowlarrApiKeySet,
        storedOverrides: true,
      });
    }
    if (method === "DELETE") return json(settingsView);
    return json(settingsView);
  }
  if (url === "/api/config") {
    return json({
      version: "dev",
      upstream: "http://bitmagnet:3333",
      providers: {
        prowlarr: providerConfig("prowlarr"),
        qbittorrent: providerConfig("qbittorrent"),
        soulseek: providerConfig("soulseek"),
        jellyfin: providerConfig("jellyfin"),
        annasArchive: providerConfig("annasArchive"),
        libgen: providerConfig("libgen"),
        library: providerConfig("library"),
      },
    });
  }
  if (url === "/api/torrents") {
    return json({
      version: "v5.0.0",
      transfer: { connection_status: "connected", dl_info_speed: 2048, up_info_speed: 0 },
      torrents: [
        {
          hash: "abc123",
          name: "Example Torrent",
          size: 2048,
          progress: 0.5,
          dlspeed: 1024,
          upspeed: 0,
          state: "downloading",
          num_seeds: 4,
          num_leechers: 1,
        },
      ],
    });
  }
  if (url === "/api/torrents/add" || url === "/api/torrents/action") {
    return json({ ok: true });
  }
  if (url.startsWith("/api/prowlarr/search")) {
    return json([
      {
        title: "Matrix.1999.1080p",
        indexer: "Demo",
        protocol: "torrent",
        size: 1024,
        seeders: 7,
        leechers: 2,
        magnetUrl: "magnet:?xt=urn:btih:abc",
        categories: [{ id: 2000, name: "Movies" }],
      },
    ]);
  }
  if (url === "/api/soulseek/status") {
    return json({
      server: { state: "Connected", username: "me", isConnected: true },
      transfers: [],
    });
  }
  if (url === "/api/soulseek/search") {
    return json({
      id: "search-1",
      searchText: "album",
      isComplete: true,
      responses: [
        {
          username: "peer",
          hasFreeUploadSlot: true,
          files: [{ filename: "album.flac", size: 123, extension: "flac", bitRate: 1000 }],
        },
      ],
    });
  }
  if (url === "/api/soulseek/download" || url === "/api/soulseek/action") {
    return json({ ok: true });
  }
  if (url === "/api/jellyfin/status") {
    return json({ ServerName: "Home", Version: "10.10.0" });
  }
  if (url.startsWith("/api/jellyfin/items")) {
    return json([
      {
        id: "movie-1",
        name: "The Matrix",
        type: "Movie",
        productionYear: 1999,
        overview: "A hacker learns the truth.",
      },
      {
        id: "song-1",
        name: "Song One",
        type: "Audio",
        artists: ["Artist"],
        album: "Album",
      },
    ]);
  }
  if (url.startsWith("/api/books/search")) {
    return json({
      items: [
        {
          id: "annas:0123456789abcdef0123456789abcdef",
          source: "annas",
          md5: "0123456789abcdef0123456789abcdef",
          title: "Book One",
          author: "Jim Author",
          format: "epub",
          year: "2020",
          size: "1 MB",
          url: "https://annas.example/md5/0123456789abcdef0123456789abcdef",
        },
      ],
      errors: [],
    });
  }
  if (url === "/api/books/download") {
    return json({
      book: {
        id: "b1",
        title: "Book One",
        author: "Jim Author",
        format: "epub",
        filename: "b1.epub",
        size: 8,
        addedAt: 1700000000,
        source: "annas",
        md5: "0123456789abcdef0123456789abcdef",
        language: null,
        year: "2020",
      },
      duplicate: false,
    });
  }
  if (url === "/api/library") {
    return json([
      {
        id: "b2",
        title: "Reader Book",
        author: "Reader Author",
        format: "txt",
        filename: "b2.txt",
        size: 12,
        addedAt: 1700000001,
        source: "annas",
        md5: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        language: null,
        year: null,
      },
    ]);
  }
  if (url === "/api/library/b2/file") {
    return Promise.resolve(new Response("Hello reader", { status: 200 }));
  }
  if (url.startsWith("/api/library/")) {
    return json({ ok: true });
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
  enabled = [];
  fetchMock.mockClear();
  document.documentElement.removeAttribute("style");
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.classList.remove("dark");
});

describe("panel app", () => {
  it("renders search results and navigation", async () => {
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/?q=matrix");
    const view = render(<PanelApp />);
    expect(await screen.findByText("The Matrix")).toBeTruthy();
    expect(document.querySelector(".page-head")).toBeNull();
    expect(screen.queryByText("Search the bitmagnet torrent index.")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Search" })).toBeNull();
    const layout = view.container.querySelector(".search-layout");
    expect(layout?.firstElementChild?.classList.contains("facets")).toBe(true);
    expect(layout?.firstElementChild?.getAttribute("data-shell-region")).toBe("side");
    const head = layout?.querySelector(".results-pane .search-head");
    expect(head?.querySelector("input")).toBeTruthy();
    expect(head?.querySelector(".results-bar")).toBeNull();
    expect(head?.querySelector(".main-meta .results-count")?.textContent).toContain("Page 1");
    expect(head?.querySelector("[data-page-prev]")).toBeTruthy();
    expect(head?.querySelector("[data-page-next]")).toBeTruthy();
    expect(view.container.querySelector(".pager")).toBeNull();
    expect(screen.getByText("The.Matrix.1999.1080p.BluRay.x264-GROUP")).toBeTruthy();
    expect(await screen.findByText("vdev")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /add to qbit/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Search" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Prowlarr" })).toBeTruthy();
    expect(screen.queryByText("NORMAL")).toBeNull();
    expect(screen.queryByText(/^s\s+search$/i)).toBeNull();
  });

  it("renders status and torrent routes", async () => {
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/status");
    const status = render(<PanelApp />);
    expect(await screen.findByText("worker-1")).toBeTruthy();
    expect(screen.getAllByText("succeeded").length).toBe(1);
    expect(screen.getByText("Providers")).toBeTruthy();
    status.unmount();

    window.history.replaceState(null, "", `/t/${item.infoHash}`);
    render(<PanelApp />);
    expect(await screen.findByText("movie.mkv")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("A hacker learns the truth.")).toBeTruthy());
  });

  it("manages qBittorrent torrents", async () => {
    enabled = ["qbittorrent"];
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/torrents");
    render(<PanelApp />);
    expect(await screen.findByText("Example Torrent")).toBeTruthy();
    expect(screen.getByText("50%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/torrents/action",
        expect.objectContaining({ method: "POST" }),
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("button", { name: "Remove + files" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: "Remove torrent" })).toBeNull();
  });

  it("searches Prowlarr and sends releases to qBittorrent", async () => {
    enabled = ["prowlarr", "qbittorrent"];
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/?source=prowlarr&q=matrix");
    render(<PanelApp />);
    expect(await screen.findByText("Matrix.1999.1080p")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add to qBit" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/torrents/add",
        expect.objectContaining({ method: "POST" }),
      ),
    );
  });

  it("searches books, saves to library, and reads a text book", async () => {
    enabled = ["annasArchive", "library"];
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/?source=books&q=matrix");
    const view = render(<PanelApp />);
    expect(await screen.findByText("Book One")).toBeTruthy();
    expect(await screen.findByText("Reader Book")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save to library" }));
    await waitFor(() => expect(screen.getByText("Saved to library: Book One")).toBeTruthy());
    fireEvent.click(screen.getByRole("link", { name: "Reader Book" }));
    expect(await screen.findByText("Hello reader")).toBeTruthy();
    expect(view.container.querySelector("pre")?.textContent).toBe("Hello reader");
    expect(screen.getByRole("link", { name: "Download" }).getAttribute("href")).toBe("/api/library/b2/download");
  });

  it("searches Jellyfin and plays video and audio", async () => {
    enabled = ["jellyfin"];
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/?source=jellyfin&q=matrix");
    const view = render(<PanelApp />);
    expect((await screen.findAllByText("The Matrix")).length).toBeGreaterThan(0);
    expect(await screen.findByText("Home")).toBeTruthy();
    await waitFor(() =>
      expect(view.container.querySelector("video")?.getAttribute("src")).toBe(
        "/api/jellyfin/stream/video/movie-1",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /Song One/ }));
    await waitFor(() =>
      expect(view.container.querySelector("audio")?.getAttribute("src")).toBe(
        "/api/jellyfin/stream/audio/song-1",
      ),
    );
  });

  it("edits and resets settings", async () => {
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/settings");
    render(<PanelApp />);
    expect(await screen.findByText("Environment defaults")).toBeTruthy();
    expect(document.querySelector(".page-head")).toBeNull();
    const urlInput = await screen.findByLabelText("Prowlarr URL");
    fireEvent.change(urlInput, { target: { value: "http://prowlarr:9696" } });
    fireEvent.change(screen.getByLabelText("Prowlarr API key"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(screen.getByText(/Settings saved/)).toBeTruthy());
    const savedCall = fetchMock.mock.calls.find(
      ([url, init]) => url === "/api/settings" && init?.method === "PUT",
    );
    expect(savedCall).toBeTruthy();
    expect(JSON.parse(String(savedCall?.[1]?.body))).toEqual({
      prowlarrUrl: "http://prowlarr:9696",
      prowlarrApiKey: "secret",
    });
    expect((screen.getByLabelText("Prowlarr API key") as HTMLInputElement).value).toBe("");
    expect(screen.getAllByText(/set/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Reset to environment defaults" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm reset" }));
    await waitFor(() => expect(screen.getByText(/Settings reset/)).toBeTruthy());
    expect(
      fetchMock.mock.calls.some(([url, init]) => url === "/api/settings" && init?.method === "DELETE"),
    ).toBe(true);
  });

  it("configures theme, colors, fonts and supports the :set command", async () => {
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/settings");
    render(<PanelApp />);
    expect(await screen.findByText("Appearance")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Theme"), { target: { value: "nord" } });
    fireEvent.change(screen.getByLabelText("Background color picker"), { target: { value: "#123456" } });
    expect((screen.getByLabelText("Background") as HTMLInputElement).value).toBe("#123456");
    fireEvent.change(screen.getByLabelText("UI font"), { target: { value: "Inter" } });
    fireEvent.change(screen.getByLabelText("Base size"), { target: { value: "15px" } });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(screen.getByText(/Settings saved/)).toBeTruthy());
    const setCall = fetchMock.mock.calls.find(
      ([url, init]) => url === "/api/settings" && init?.method === "PUT",
    );
    expect(JSON.parse(String(setCall?.[1]?.body))).toEqual({
      appearance: {
        theme: "nord",
        colors: { background: "#123456" },
        fonts: { default: "Inter", size: "15px" },
      },
    });
    expect(document.documentElement.dataset.theme).toBe("nord");
    expect(document.documentElement.style.getPropertyValue("--background")).toBe("#123456");
    expect(document.documentElement.style.getPropertyValue("--font-sans")).toBe("Inter");
    expect(document.documentElement.style.fontSize).toBe("15px");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    fetchMock.mockClear();
    fireEvent.keyDown(document.body, { key: ":" });
    const command = await screen.findByLabelText("Command");
    fireEvent.change(command, { target: { value: "set colorscheme dracula" } });
    fireEvent.keyDown(command, { key: "Enter" });
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("dracula"));
    expect(document.documentElement.style.getPropertyValue("--background")).toBe("#123456");
    expect(document.documentElement.style.getPropertyValue("--font-sans")).toBe("Inter");
    const commandCall = fetchMock.mock.calls.find(
      ([url, init]) => url === "/api/settings" && init?.method === "PUT",
    );
    expect(JSON.parse(String(commandCall?.[1]?.body)).appearance.theme).toBe("dracula");
  });

  it("shows Soulseek results and downloads files", async () => {
    enabled = ["soulseek"];
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/soulseek?q=album");
    render(<PanelApp />);
    expect(await screen.findByText("album.flac")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/soulseek/download",
        expect.objectContaining({ method: "POST" }),
      ),
    );
  });
});
