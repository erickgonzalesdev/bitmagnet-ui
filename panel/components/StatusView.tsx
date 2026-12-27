"use client";

import { useEffect, useState } from "react";
import type { Client, Config, QueueJobsResult, StatusData } from "@bitmagnet/api";
import { formatDateTime } from "@bitmagnet/api";
import { Busy, ErrorMessage } from "@bitmagnet/ui";

export function StatusView({ client }: { client: Client }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [statusData, setStatusData] = useState<StatusData | null>(null);
  const [queue, setQueue] = useState<QueueJobsResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void Promise.all([client.fetchConfig(), client.fetchStatus(), client.fetchQueue()]).then(
      ([configRes, statusRes, queueRes]) => {
        if (!active) return;
        if (!configRes.ok) setError(configRes.error.message);
        else if (!statusRes.ok) setError(statusRes.error.message);
        else if (!queueRes.ok) setError(queueRes.error.message);
        else {
          setConfig(configRes.data);
          setStatusData(statusRes.data);
          setQueue(queueRes.data);
        }
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [client, refresh]);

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
  if (!config || !statusData || !queue) {
    return <Busy />;
  }

  const workers = statusData.workers.listAll.workers;
  const started = workers.filter((worker) => worker.started).length;

  return (
    <>
      <div className="stats-row">
        <span className="chip strong">{statusData.health.status}</span>
        <span className="muted">
          workers {started}/{workers.length}
        </span>
        <span className="muted">{queue.totalCount} queue jobs</span>
        <button
          type="button"
          className="inline-btn stats-refresh"
          onClick={() => setRefresh((value) => value + 1)}
          disabled={loading}
        >
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      <div className="dash-grid">
        <section className="dash-block">
          <h2 className="dash-head">Instance</h2>
          <div className="dash-row">
            <span>UI version</span>
            <span>v{config.version}</span>
          </div>
          <div className="dash-row">
            <span>bitmagnet</span>
            <span>{statusData.version}</span>
          </div>
          <div className="dash-row">
            <span>Upstream</span>
            <span>{config.upstream}</span>
          </div>
        </section>

        <section className="dash-block">
          <h2 className="dash-head">Providers</h2>
          {(
            [
              ["prowlarr", config.providers.prowlarr],
              ["qbittorrent", config.providers.qbittorrent],
              ["soulseek", config.providers.soulseek],
              ["jellyfin", config.providers.jellyfin],
              ["annas archive", config.providers.annasArchive],
              ["libgen", config.providers.libgen],
              ["library", config.providers.library],
            ] as const
          ).map(([name, provider]) => (
            <div className="dash-row" key={name}>
              <span>{name}</span>
              <span title={provider?.url ?? undefined}>
                {provider?.configured ? "configured" : "not configured"}
              </span>
            </div>
          ))}
        </section>

        <section className="dash-block">
          <h2 className="dash-head">Health · {statusData.health.status}</h2>
          {statusData.health.checks.map((check) => (
            <div key={check.key}>
              <div className="dash-row">
                <span>
                  {check.key} · {check.status}
                </span>
                <span>{formatDateTime(check.timestamp)}</span>
              </div>
              {check.error ? <p className="check-error">{check.error}</p> : null}
            </div>
          ))}
        </section>

        <section className="dash-block">
          <h2 className="dash-head">
            Workers · {started}/{workers.length}
          </h2>
          {workers.length === 0 ? (
            <p className="muted">No workers reported</p>
          ) : (
            workers.map((worker) => (
              <div className="dash-row" key={worker.key}>
                <span>{worker.key}</span>
                <span>{worker.started ? "Started" : "Stopped"}</span>
              </div>
            ))
          )}
        </section>

        <section className="dash-block">
          <h2 className="dash-head">Queue · {queue.totalCount} jobs</h2>
          {(queue.aggregations.status ?? []).map((agg) => (
            <div className="dash-row" key={`status-${agg.value}`}>
              <span>{agg.label || agg.value}</span>
              <span>{agg.count}</span>
            </div>
          ))}
          {(queue.aggregations.queue ?? []).map((agg) => (
            <div className="dash-row" key={`queue-${agg.value}`}>
              <span>{agg.label || agg.value}</span>
              <span>{agg.count}</span>
            </div>
          ))}
        </section>

        <section className="dash-block span-all">
          <h2 className="dash-head">Recent jobs</h2>
          {queue.items.length === 0 ? (
            <p className="muted">No queue jobs</p>
          ) : (
            <ul className="job-list">
              {queue.items.map((job) => (
                <li className="job-row" key={job.id}>
                  <span className="chip strong">{job.status}</span>
                  <span className="job-queue">{job.queue}</span>
                  <span className="muted">
                    attempts {job.retries}/{job.maxRetries} · priority {job.priority}
                  </span>
                  <span className="muted">{formatDateTime(job.createdAt)}</span>
                  {job.error ? <span className="job-error">{job.error}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
