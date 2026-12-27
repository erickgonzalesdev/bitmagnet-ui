"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  MEDIA_FILTERS,
  PROWLARR_CATEGORIES,
  formatBytes,
  formatDate,
  parseDiscover,
  prowlarrSearchUrl,
  type Client,
  type MediaFilter,
  type ProwlarrRelease,
} from "@bitmagnet/api";
import { Busy, Button, Empty, ErrorMessage, Input } from "@bitmagnet/ui";

type ActionState = "adding" | "queued" | "error";

function actionLabel(state: ActionState | undefined): string {
  if (state === "adding") return "Adding…";
  if (state === "queued") return "Queued";
  return "Add to qBit";
}

export function ProwlarrSearch({
  client,
  search,
  navigate,
  configured,
  qbittorrent,
}: {
  client: Client;
  search: string;
  navigate: (url: string, opts?: { replace?: boolean }) => void;
  configured: boolean;
  qbittorrent: boolean;
}) {
  const view = parseDiscover(search);
  const [draft, setDraft] = useState(view.q);
  const [result, setResult] = useState<ProwlarrRelease[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionState, setActionState] = useState<Record<string, ActionState>>({});
  const [refresh, setRefresh] = useState(0);
  const requestId = useRef(0);

  useEffect(() => {
    setDraft(view.q);
  }, [view.q]);

  useEffect(() => {
    if (!configured || !view.q) {
      setResult(null);
      setError(null);
      setLoading(false);
      return;
    }
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    setActionError(null);
    void client
      .searchProwlarr({ q: view.q, categories: PROWLARR_CATEGORIES[view.media], limit: 50 })
      .then((res) => {
        if (id !== requestId.current) return;
        if (res.ok) setResult(res.data);
        else setError(res.error.message);
        setLoading(false);
      });
  }, [client, configured, view.q, view.media, refresh]);

  function submit(event: FormEvent) {
    event.preventDefault();
    navigate(prowlarrSearchUrl({ q: draft, media: view.media }));
  }

  function setMedia(media: MediaFilter) {
    navigate(prowlarrSearchUrl({ q: view.q, media }));
  }

  async function queue(release: ProwlarrRelease, key: string) {
    const url = release.magnetUrl || release.downloadUrl;
    if (!url) return;
    setActionState((state) => ({ ...state, [key]: "adding" }));
    const res = await client.addTorrent({ urls: url });
    setActionState((state) => ({ ...state, [key]: res.ok ? "queued" : "error" }));
    if (res.ok) {
      setActionError(null);
      setRefresh((value) => value + 1);
    } else {
      setActionError(res.error.message);
    }
  }

  if (!configured) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Prowlarr</h1>
            <p className="page-sub">Search releases across your indexers.</p>
          </div>
        </div>
        <div className="notice">
          <p>Prowlarr is not configured.</p>
          <p className="muted">Configure the Prowlarr URL and API key in Settings.</p>
        </div>
      </>
    );
  }

  let countLabel: string | null = null;
  if (loading) countLabel = "Searching indexers…";
  else if (result) countLabel = `${result.length} release${result.length === 1 ? "" : "s"}`;
  else if (view.q.length === 0) countLabel = "Enter a query to search Prowlarr indexers.";

  let body: ReactNode = null;
  if (error) {
    body = (
      <div className="notice" role="alert">
        <ErrorMessage>{error}</ErrorMessage>
        <button type="button" className="inline-btn" onClick={() => setRefresh((value) => value + 1)}>
          Retry
        </button>
      </div>
    );
  } else if (view.q.length === 0) {
    body = <Empty>Search across your Prowlarr indexers.</Empty>;
  } else if (loading && result === null) {
    body = <Busy />;
  } else if (result && result.length === 0) {
    body = <Empty>No releases for “{view.q}”.</Empty>;
  } else if (result) {
    body = (
      <ul className="results">
        {result.map((release, index) => {
          const key = String(release.guid || release.downloadUrl || `${release.indexer || "release"}-${index}`);
          const url = release.magnetUrl || release.downloadUrl || null;
          const usenet = (release.protocol || "").toLowerCase() === "usenet";
          const state = actionState[key];
          return (
            <li className="result" key={key}>
              <div className="result-main">
                <a
                  className="result-title"
                  href={release.infoUrl || url || "#"}
                  target="_blank"
                  rel="noreferrer"
                >
                  {release.title || "(untitled release)"}
                </a>
                <div className="result-actions">
                  {qbittorrent && url && !usenet ? (
                    <button
                      type="button"
                      className="inline-btn"
                      disabled={state === "adding"}
                      onClick={() => queue(release, key)}
                    >
                      {actionLabel(state)}
                    </button>
                  ) : null}
                  {url ? (
                    <a className="inline-btn" href={url} target="_blank" rel="noreferrer">
                      Open
                    </a>
                  ) : null}
                </div>
              </div>
              <div className="result-meta">
                {release.indexer ? <span className="chip strong">{release.indexer}</span> : null}
                {release.protocol ? <span className="chip">{release.protocol}</span> : null}
                {release.size == null ? null : <span>{formatBytes(release.size)}</span>}
                {release.seeders == null ? null : (
                  <span>
                    ↑{release.seeders} ↓{release.leechers ?? 0}
                  </span>
                )}
                {release.publishDate ? <span>{formatDate(release.publishDate)}</span> : null}
                {(release.categories ?? []).slice(0, 4).map((category) => (
                  <span className="chip" key={category.id}>
                    {category.name || category.id}
                  </span>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Prowlarr</h1>
          <p className="page-sub">Search releases across your indexers.</p>
        </div>
      </div>

      <div className="search-head">
        <form className="searchbar" onSubmit={submit}>
          <Input
            data-search-input=""
            className="font-mono"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Search Prowlarr indexers"
            aria-label="Search Prowlarr"
          />
          <Button type="submit" variant="primary">
            Search
          </Button>
          {view.q ? (
            <Button variant="quiet" onClick={() => navigate(prowlarrSearchUrl({ q: "", media: view.media }))}>
              Clear
            </Button>
          ) : null}
        </form>

        <div className="tabs" role="tablist" aria-label="Media type">
          {MEDIA_FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              className={view.media === filter.value ? "tab here" : "tab"}
              aria-pressed={view.media === filter.value}
              onClick={() => setMedia(filter.value)}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>

      <section className="results-pane" aria-busy={loading}>
        {actionError ? (
          <div className="notice" role="alert">
            <ErrorMessage>{actionError}</ErrorMessage>
          </div>
        ) : null}

        <div className="results-bar">
          <span className="results-count">{countLabel}</span>
        </div>

        {body}
      </section>
    </>
  );
}
