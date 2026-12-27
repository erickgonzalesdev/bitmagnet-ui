"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  formatBytes,
  formatEta,
  formatPercent,
  formatSpeed,
  qbitStateLabel,
  type Client,
  type QbitTorrent,
  type TorrentsData,
} from "@bitmagnet/api";
import { Busy, Button, Empty, ErrorMessage, Input } from "@bitmagnet/ui";

type Filter = "all" | "downloading" | "seeding" | "paused" | "error";

const FILTER_LABELS: Record<Filter, string> = {
  all: "All",
  downloading: "Downloading",
  seeding: "Seeding",
  paused: "Paused",
  error: "Error",
};

function isPaused(torrent: QbitTorrent): boolean {
  return /paused|stopped/i.test(torrent.state);
}

function matchesFilter(torrent: QbitTorrent, filter: Filter): boolean {
  const state = torrent.state.toLowerCase();
  if (filter === "all") return true;
  if (filter === "downloading") {
    return state.includes("download") || state.includes("metadl") || state.includes("checking") || state === "stalled";
  }
  if (filter === "seeding") {
    return state.includes("upload") || state.includes("seeding");
  }
  if (filter === "paused") return isPaused(torrent);
  return state.includes("error") || state.includes("missing");
}

export function TorrentsView({ client, configured }: { client: Client; configured: boolean }) {
  const [data, setData] = useState<TorrentsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [busyHash, setBusyHash] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  useEffect(() => {
    if (!configured) return;
    let active = true;
    setLoading(true);
    setError(null);
    void client.fetchTorrents().then((res) => {
      if (!active) return;
      if (res.ok) setData(res.data);
      else setError(res.error.message);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [client, configured, refresh]);

  async function addTorrent(event: FormEvent) {
    event.preventDefault();
    const urls = draft.trim();
    if (!urls) return;
    setAdding(true);
    setActionError(null);
    const res = await client.addTorrent({ urls });
    setAdding(false);
    if (res.ok) {
      setDraft("");
      setRefresh((value) => value + 1);
    } else {
      setActionError(res.error.message);
    }
  }

  async function act(torrent: QbitTorrent, action: "pause" | "resume" | "delete", deleteFiles = false) {
    setBusyHash(torrent.hash);
    setActionError(null);
    const res = await client.torrentAction({
      action,
      hashes: torrent.hash,
      deleteFiles,
    });
    setBusyHash(null);
    setPendingDelete(null);
    if (res.ok) setRefresh((value) => value + 1);
    else setActionError(res.error.message);
  }

  if (!configured) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Torrents</h1>
            <p className="page-sub">Manage transfers in qBittorrent.</p>
          </div>
        </div>
        <div className="notice">
          <p>qBittorrent is not configured.</p>
          <p className="muted">Configure the qBittorrent URL and credentials in Settings.</p>
        </div>
      </>
    );
  }

  const torrents = data?.torrents ?? [];
  const visible = torrents.filter((torrent) => matchesFilter(torrent, filter));
  const counts: Record<Filter, number> = {
    all: torrents.length,
    downloading: torrents.filter((torrent) => matchesFilter(torrent, "downloading")).length,
    seeding: torrents.filter((torrent) => matchesFilter(torrent, "seeding")).length,
    paused: torrents.filter((torrent) => matchesFilter(torrent, "paused")).length,
    error: torrents.filter((torrent) => matchesFilter(torrent, "error")).length,
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Torrents</h1>
          <p className="page-sub">Manage transfers in qBittorrent.</p>
        </div>
        <button type="button" className="inline-btn" onClick={() => setRefresh((value) => value + 1)} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {actionError ? (
        <div className="notice" role="alert">
          <ErrorMessage>{actionError}</ErrorMessage>
        </div>
      ) : null}

      {error ? (
        <div className="notice" role="alert">
          <ErrorMessage>{error}</ErrorMessage>
          <button type="button" className="inline-btn" onClick={() => setRefresh((value) => value + 1)}>
            Retry
          </button>
        </div>
      ) : !data && loading ? (
        <Busy />
      ) : (
        <>
          <div className="stats-row">
            <span className="chip strong">qBittorrent {data?.version}</span>
            <span className="chip">{data?.transfer.connection_status || "unknown"}</span>
            <span>↓ {formatSpeed(data?.transfer.dl_info_speed)}</span>
            <span>↑ {formatSpeed(data?.transfer.up_info_speed)}</span>
            {data?.transfer.dl_info_data != null ? (
              <span className="muted">downloaded {formatBytes(data.transfer.dl_info_data)}</span>
            ) : null}
            {data?.transfer.up_info_data != null ? (
              <span className="muted">uploaded {formatBytes(data.transfer.up_info_data)}</span>
            ) : null}
          </div>

          <form className="searchbar add-bar" onSubmit={addTorrent}>
            <Input
              data-search-input=""
              className="font-mono"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="magnet link or .torrent URL"
              aria-label="Add torrent URL"
            />
            <Button type="submit" variant="primary" disabled={adding || !draft.trim()}>
              {adding ? "Adding…" : "Add torrent"}
            </Button>
          </form>

          <div className="tabs" role="tablist" aria-label="Torrent filter">
            {(["all", "downloading", "seeding", "paused", "error"] as Filter[]).map((value) => (
              <button
                key={value}
                type="button"
                className={filter === value ? "tab here" : "tab"}
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {FILTER_LABELS[value]}
                <span className="count">{counts[value]}</span>
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <Empty>{torrents.length === 0 ? "No torrents in qBittorrent." : "No torrents match this filter."}</Empty>
          ) : (
            <ul className="torrent-list">
              {visible.map((torrent) => {
                const paused = isPaused(torrent);
                const busy = busyHash === torrent.hash;
                return (
                  <li className="torrent-row" key={torrent.hash}>
                    <div className="torrent-main">
                      <span className="torrent-name">{torrent.name}</span>
                      <span className="torrent-percent">{formatPercent(torrent.progress)}</span>
                    </div>
                    <div className="progress" aria-hidden="true">
                      <span style={{ width: `${Math.max(0, Math.min(100, Math.round(torrent.progress * 100)))}%` }} />
                    </div>
                    <div className="result-meta">
                      <span className="chip strong">{qbitStateLabel(torrent.state)}</span>
                      <span>{formatBytes(torrent.size)}</span>
                      <span>↓ {formatSpeed(torrent.dlspeed)}</span>
                      <span>↑ {formatSpeed(torrent.upspeed)}</span>
                      <span>
                        ↑{torrent.num_seeds ?? 0} ↓{torrent.num_leechs ?? 0}
                      </span>
                      {torrent.ratio != null ? <span>ratio {torrent.ratio.toFixed(2)}</span> : null}
                      {torrent.eta != null ? <span>eta {formatEta(torrent.eta)}</span> : null}
                      {torrent.category ? <span className="chip">{torrent.category}</span> : null}
                    </div>
                    <div className="row-actions">
                      {pendingDelete === torrent.hash ? (
                        <>
                          <button
                            type="button"
                            className="inline-btn"
                            disabled={busy}
                            onClick={() => act(torrent, "delete", false)}
                          >
                            Remove torrent
                          </button>
                          <button
                            type="button"
                            className="inline-btn danger"
                            disabled={busy}
                            onClick={() => act(torrent, "delete", true)}
                          >
                            Remove + files
                          </button>
                          <button
                            type="button"
                            className="inline-btn"
                            disabled={busy}
                            onClick={() => setPendingDelete(null)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="inline-btn"
                            disabled={busy}
                            onClick={() => act(torrent, paused ? "resume" : "pause")}
                          >
                            {paused ? "Resume" : "Pause"}
                          </button>
                          <button
                            type="button"
                            className="inline-btn danger"
                            disabled={busy}
                            onClick={() => setPendingDelete(torrent.hash)}
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </>
  );
}
