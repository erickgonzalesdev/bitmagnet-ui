"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  formatBitrate,
  formatBytes,
  formatDuration,
  formatSpeed,
  slskdStateLabel,
  type Client,
  type SlskdSearch,
  type SlskdTransfer,
  type SoulseekStatus,
} from "@bitmagnet/api";
import { Busy, Button, Empty, ErrorMessage, Input } from "@bitmagnet/ui";

function queryFrom(search: string): string {
  return (new URLSearchParams(search).get("q") ?? "").trim();
}

function transferProgress(transfer: SlskdTransfer): number {
  if (transfer.percentComplete != null) return Math.max(0, Math.min(100, transfer.percentComplete));
  if (transfer.size > 0) return Math.max(0, Math.min(100, (transfer.bytesTransferred ?? 0) / transfer.size * 100));
  return 0;
}

function transferActive(transfer: SlskdTransfer): boolean {
  const label = slskdStateLabel(transfer.state);
  return !/Succeeded|Cancelled|TimedOut|Errored|Rejected|Aborted/i.test(label);
}

export function SoulseekView({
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
  const q = queryFrom(search);
  const [draft, setDraft] = useState(q);
  const [status, setStatus] = useState<SoulseekStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusRefresh, setStatusRefresh] = useState(0);
  const [searchResult, setSearchResult] = useState<SlskdSearch | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchRun, setSearchRun] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [queuedFiles, setQueuedFiles] = useState<Record<string, true>>({});
  const [busyTransfer, setBusyTransfer] = useState<string | null>(null);

  useEffect(() => {
    setDraft(q);
  }, [q]);

  useEffect(() => {
    if (!configured) return;
    let active = true;
    setStatusLoading(true);
    setStatusError(null);
    void client.fetchSoulseekStatus().then((res) => {
      if (!active) return;
      if (res.ok) setStatus(res.data);
      else setStatusError(res.error.message);
      setStatusLoading(false);
    });
    return () => {
      active = false;
    };
  }, [client, configured, statusRefresh]);

  useEffect(() => {
    if (!configured || !q) {
      setSearchResult(null);
      setSearching(false);
      setSearchError(null);
      return;
    }
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setSearching(true);
    setSearchError(null);
    setSearchResult(null);
    setActionError(null);
    void client.startSoulseekSearch(q).then((res) => {
      if (!active) return;
      if (!res.ok) {
        setSearchError(res.error.message);
        setSearching(false);
        return;
      }
      setSearchResult(res.data);
      if (res.data.isComplete) {
        setSearching(false);
        return;
      }
      const searchId = res.data.id;
      const poll = async (remaining: number) => {
        if (!active) return;
        const next = await client.fetchSoulseekSearch(searchId);
        if (!active) return;
        if (!next.ok) {
          setSearchError(next.error.message);
          setSearching(false);
          return;
        }
        setSearchResult(next.data);
        if (next.data.isComplete || remaining <= 0) {
          setSearching(false);
          return;
        }
        timer = setTimeout(() => void poll(remaining - 1), 1200);
      };
      timer = setTimeout(() => void poll(30), 800);
    });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [client, configured, q, searchRun]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const query = draft.trim();
    if (!query) {
      navigate("/soulseek");
      return;
    }
    if (query === q) setSearchRun((value) => value + 1);
    else navigate(`/soulseek?q=${encodeURIComponent(query)}`);
  }

  async function download(username: string, filename: string, size: number, locked: boolean) {
    const key = `${username}:${filename}`;
    setActionError(null);
    const res = await client.downloadSoulseek({ username, files: [{ filename, size }] });
    if (res.ok) {
      setQueuedFiles((state) => ({ ...state, [key]: true }));
      setStatusRefresh((value) => value + 1);
    } else {
      setActionError(res.error.message);
    }
    void locked;
  }

  async function cancelTransfer(transfer: SlskdTransfer) {
    setBusyTransfer(transfer.id);
    setActionError(null);
    const res = await client.soulseekAction({ action: "cancel", username: transfer.username, id: transfer.id });
    setBusyTransfer(null);
    if (res.ok) setStatusRefresh((value) => value + 1);
    else setActionError(res.error.message);
  }

  async function clearCompleted() {
    setActionError(null);
    const res = await client.soulseekAction({ action: "clear_completed" });
    if (res.ok) setStatusRefresh((value) => value + 1);
    else setActionError(res.error.message);
  }

  if (!configured) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Soulseek</h1>
            <p className="page-sub">Search and download from Soulseek.</p>
          </div>
        </div>
        <div className="notice">
          <p>Soulseek is not configured.</p>
          <p className="muted">Configure the slskd URL and API key in Settings.</p>
        </div>
      </>
    );
  }

  const server = status?.server;
  const transfers = (status?.transfers ?? []).flatMap((user) =>
    (user.directories ?? []).flatMap((directory) =>
      (directory.files ?? []).map((transfer) => ({
        ...transfer,
        username: transfer.username || user.username,
      })),
    ),
  );
  const responseFiles = (searchResult?.responses ?? []).flatMap((response) =>
    (response.files ?? []).map((file) => ({
      username: response.username,
      response,
      file,
    })),
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Soulseek</h1>
          <p className="page-sub">Search and download from Soulseek.</p>
        </div>
        <button
          type="button"
          className="inline-btn"
          onClick={() => setStatusRefresh((value) => value + 1)}
          disabled={statusLoading}
        >
          {statusLoading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {statusError ? (
        <div className="notice" role="alert">
          <ErrorMessage>{statusError}</ErrorMessage>
          <button type="button" className="inline-btn" onClick={() => setStatusRefresh((value) => value + 1)}>
            Retry
          </button>
        </div>
      ) : null}

      {actionError ? (
        <div className="notice" role="alert">
          <ErrorMessage>{actionError}</ErrorMessage>
        </div>
      ) : null}

      <div className="stats-row">
        <span className="chip strong">
          {server?.isConnected ? "Connected" : server?.isLoggedIn ? "Logged in" : "Disconnected"}
        </span>
        {server?.username ? <span>{server.username}</span> : null}
        {server?.state != null ? <span className="chip">{slskdStateLabel(server.state)}</span> : null}
        <span className="muted">{transfers.length} downloads</span>
      </div>

      <div className="search-head">
        <form className="searchbar" onSubmit={submit}>
          <Input
            data-search-input=""
            className="font-mono"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Search Soulseek"
            aria-label="Search Soulseek"
          />
          <Button type="submit" variant="primary">
            Search
          </Button>
          {q ? (
            <Button variant="quiet" onClick={() => navigate("/soulseek")}>
              Clear
            </Button>
          ) : null}
        </form>
      </div>

      {searchError ? (
        <div className="notice" role="alert">
          <ErrorMessage>{searchError}</ErrorMessage>
          <button type="button" className="inline-btn" onClick={() => setSearchRun((value) => value + 1)}>
            Retry
          </button>
        </div>
      ) : null}

      <section className="detail-block">
        <h2 className="dash-head">
          Results {searchResult ? `· ${responseFiles.length} files` : ""} {searching ? "· Searching…" : ""}
        </h2>
        {!q ? (
          <Empty>Search Soulseek users for audio files.</Empty>
        ) : searching && responseFiles.length === 0 ? (
          <Busy>Searching Soulseek…</Busy>
        ) : responseFiles.length === 0 ? (
          <Empty>{searchResult?.isComplete ? `No results for “${q}”.` : "Waiting for responses…"}</Empty>
        ) : (
          <ul className="slsk-results">
            {responseFiles.map(({ username, response, file }) => {
              const key = `${username}:${file.filename}`;
              const queued = queuedFiles[key];
              return (
                <li className="slsk-row" key={key}>
                  <div className="slsk-main">
                    <span className="slsk-user">@{username}</span>
                    <span className="slsk-filename">{file.filename}</span>
                    <button
                      type="button"
                      className="inline-btn"
                      disabled={queued || file.isLocked}
                      title={file.isLocked ? "Locked file requires membership" : undefined}
                      onClick={() => download(username, file.filename, file.size, Boolean(file.isLocked))}
                    >
                      {file.isLocked ? "Locked" : queued ? "Queued" : "Download"}
                    </button>
                  </div>
                  <div className="result-meta">
                    <span>{formatBytes(file.size)}</span>
                    {file.bitRate != null ? <span>{formatBitrate(file.bitRate)}</span> : null}
                    {file.length != null ? <span>{formatDuration(file.length)}</span> : null}
                    {file.extension ? <span className="chip">{file.extension}</span> : null}
                    {response.hasFreeUploadSlot ? <span className="chip">Free slot</span> : null}
                    {response.queueLength != null ? <span className="muted">Queue {response.queueLength}</span> : null}
                    {response.uploadSpeed != null ? (
                      <span className="muted">{formatSpeed(response.uploadSpeed)}</span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="detail-block">
        <div className="section-head">
          <h2 className="dash-head">Downloads {transfers.length ? `· ${transfers.length}` : ""}</h2>
          <button type="button" className="inline-btn" onClick={clearCompleted}>
            Clear completed
          </button>
        </div>
        {transfers.length === 0 ? (
          <Empty>No Soulseek downloads.</Empty>
        ) : (
          <ul className="slsk-results">
            {transfers.map((transfer) => {
              const progress = transferProgress(transfer);
              const label = slskdStateLabel(transfer.state);
              return (
                <li className="slsk-row" key={transfer.id}>
                  <div className="slsk-main">
                    <span className="slsk-user">@{transfer.username}</span>
                    <span className="slsk-filename">{transfer.filename}</span>
                    {transferActive(transfer) ? (
                      <button
                        type="button"
                        className="inline-btn"
                        disabled={busyTransfer === transfer.id}
                        onClick={() => cancelTransfer(transfer)}
                      >
                        Cancel
                      </button>
                    ) : null}
                  </div>
                  <div className="progress" aria-hidden="true">
                    <span style={{ width: `${Math.round(progress)}%` }} />
                  </div>
                  <div className="result-meta">
                    <span className="chip strong">{label}</span>
                    <span>{Math.round(progress)}%</span>
                    <span>
                      {formatBytes(transfer.bytesTransferred ?? 0)} / {formatBytes(transfer.size)}
                    </span>
                    {transfer.averageSpeed ? <span>{formatSpeed(transfer.averageSpeed)}</span> : null}
                    {transfer.placeInQueue != null ? <span>queue {transfer.placeInQueue}</span> : null}
                    {transfer.exception ? <span className="job-error">{transfer.exception}</span> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
