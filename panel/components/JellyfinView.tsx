"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  jellyfinSearchUrl,
  parseDiscover,
  type Client,
  type JellyfinItem,
  type JellyfinStatus,
} from "@bitmagnet/api";
import { Busy, Button, Empty, ErrorMessage, Input } from "@bitmagnet/ui";

function isAudio(item: JellyfinItem): boolean {
  return item.type.toLowerCase() === "audio";
}

function isPlayable(item: JellyfinItem): boolean {
  return ["movie", "episode", "musicvideo", "audio"].includes(item.type.toLowerCase());
}

function itemSubtitle(item: JellyfinItem): string {
  if (isAudio(item)) {
    const parts = [item.artists?.join(", "), item.album].filter(Boolean);
    return parts.join(" · ");
  }
  const parts: string[] = [];
  if (item.seriesName) {
    const episode =
      item.seasonNumber != null && item.indexNumber != null
        ? `S${String(item.seasonNumber).padStart(2, "0")}E${String(item.indexNumber).padStart(2, "0")}`
        : null;
    parts.push(episode ? `${item.seriesName} ${episode}` : item.seriesName);
  }
  if (item.productionYear) parts.push(String(item.productionYear));
  if (item.genres?.length) parts.push(item.genres.slice(0, 3).join(", "));
  return parts.join(" · ");
}

export function JellyfinView({
  client,
  search,
  navigate,
  configured,
}: {
  client: Client;
  search: string;
  navigate: (url: string, opts?: { replace?: boolean }) => void;
  configured: boolean;
}) {
  const view = parseDiscover(search);
  const [draft, setDraft] = useState(view.q);
  const [status, setStatus] = useState<JellyfinStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusRefresh, setStatusRefresh] = useState(0);
  const [items, setItems] = useState<JellyfinItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    setDraft(view.q);
  }, [view.q]);

  useEffect(() => {
    if (!configured) return;
    let active = true;
    setStatusError(null);
    void client.fetchJellyfinStatus().then((res) => {
      if (!active) return;
      if (res.ok) setStatus(res.data);
      else setStatusError(res.error.message);
    });
    return () => {
      active = false;
    };
  }, [client, configured, statusRefresh]);

  useEffect(() => {
    if (!configured || !view.q) {
      setItems(null);
      setError(null);
      setLoading(false);
      return;
    }
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    void client.searchJellyfin({ q: view.q, limit: 50 }).then((res) => {
      if (id !== requestId.current) return;
      if (res.ok) {
        setItems(res.data);
        setSelectedId((current) =>
          current && res.data.some((item) => item.id === current) ? current : (res.data[0]?.id ?? null),
        );
      } else {
        setError(res.error.message);
      }
      setLoading(false);
    });
  }, [client, configured, view.q, refresh]);

  function submit(event: FormEvent) {
    event.preventDefault();
    navigate(jellyfinSearchUrl(draft));
  }

  if (!configured) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Jellyfin</h1>
            <p className="page-sub">Browse and play your Jellyfin library.</p>
          </div>
        </div>
        <div className="notice">
          <p>Jellyfin is not configured.</p>
          <p className="muted">Configure the Jellyfin URL and API key in Settings.</p>
        </div>
      </>
    );
  }

  const selected = items ? (items.find((item) => item.id === selectedId) ?? null) : null;

  function summaryText(): string {
    if (loading) return "Searching Jellyfin…";
    if (items) return `${items.length} item${items.length === 1 ? "" : "s"}`;
    if (view.q) return "";
    return "Search your Jellyfin library.";
  }

  function renderResults() {
    if (error) {
      return (
        <div className="notice" role="alert">
          <ErrorMessage>{error}</ErrorMessage>
          <button type="button" className="inline-btn" onClick={() => setRefresh((value) => value + 1)}>
            Retry
          </button>
        </div>
      );
    }
    if (!view.q) {
      return <Empty>Search movies, shows, and music on Jellyfin.</Empty>;
    }
    if (loading && !items) {
      return <Busy />;
    }
    if (items && items.length === 0) {
      return <Empty>No Jellyfin items for “{view.q}”.</Empty>;
    }
    if (!items) {
      return null;
    }
    return (
      <ul className="jellyfin-list">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={selectedId === item.id ? "jellyfin-row here" : "jellyfin-row"}
              aria-pressed={selectedId === item.id}
              data-nav=""
              onClick={() => setSelectedId(item.id)}
            >
              <img
                className="jellyfin-thumb"
                src={`/api/jellyfin/images/${encodeURIComponent(item.id)}?max_width=200`}
                alt=""
                loading="lazy"
              />
              <span className="jellyfin-row-body">
                <span className="result-title">{item.name}</span>
                <span className="result-meta">
                  <span className="chip">{item.type}</span>
                  {itemSubtitle(item) ? <span>{itemSubtitle(item)}</span> : null}
                </span>
                {item.overview ? <span className="result-name line-clamp">{item.overview}</span> : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
    );
  }

  function renderPlayer() {
    if (!selected) {
      return <Empty>Select an item to play it.</Empty>;
    }
    let media: React.ReactNode = null;
    if (isPlayable(selected)) {
      if (isAudio(selected)) {
        media = (
          <div className="player-box">
            <img
              className="player-art"
              src={`/api/jellyfin/images/${encodeURIComponent(selected.id)}?max_width=480`}
              alt=""
            />
            <audio controls key={selected.id} src={`/api/jellyfin/stream/audio/${encodeURIComponent(selected.id)}`}>
              <track kind="captions" />
            </audio>
          </div>
        );
      } else {
        media = (
          <video
            className="player-video"
            controls
            key={selected.id}
            src={`/api/jellyfin/stream/video/${encodeURIComponent(selected.id)}`}
            poster={`/api/jellyfin/images/${encodeURIComponent(selected.id)}?max_width=720`}
          >
            <track kind="captions" />
          </video>
        );
      }
    } else {
      media = <p className="muted">This item type cannot be played in the browser.</p>;
    }
    return (
      <>
        <h2 className="detail-title">{selected.name}</h2>
        <div className="result-meta detail-meta">
          <span className="chip strong">{selected.type}</span>
          {itemSubtitle(selected) ? <span>{itemSubtitle(selected)}</span> : null}
        </div>
        {media}
        {selected.overview ? <p className="overview">{selected.overview}</p> : null}
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Jellyfin</h1>
          <p className="page-sub">Browse and play your Jellyfin library.</p>
        </div>
      </div>

      <div className="search-head">
        <form className="searchbar" onSubmit={submit}>
          <Input
            data-search-input=""
            className="font-mono"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Search Jellyfin movies, shows, music"
            aria-label="Search Jellyfin"
          />
          <Button type="submit" variant="primary">
            Search
          </Button>
          {view.q ? (
            <Button variant="quiet" onClick={() => navigate(jellyfinSearchUrl(""))}>
              Clear
            </Button>
          ) : null}
        </form>
      </div>

      {statusError ? (
        <div className="notice" role="alert">
          <ErrorMessage>{statusError}</ErrorMessage>
          <button type="button" className="inline-btn" onClick={() => setStatusRefresh((value) => value + 1)}>
            Retry
          </button>
        </div>
      ) : null}

      <div className="stats-row">
        <span className="chip strong">Jellyfin</span>
        {status?.ServerName ? <span>{status.ServerName}</span> : null}
        {status?.Version ? <span className="muted">v{status.Version}</span> : null}
        {items ? <span className="muted">{items.length} items</span> : null}
      </div>

      <div className="jellyfin-layout">
        <section className="results-pane jellyfin-results" aria-busy={loading}>
          <div className="results-bar">
            <span className="results-count">{summaryText()}</span>
          </div>
          {renderResults()}
        </section>

        <aside className="jellyfin-player">{renderPlayer()}</aside>
      </div>
    </>
  );
}
