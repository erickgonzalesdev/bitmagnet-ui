"use client";

import { useEffect, useState } from "react";
import {
  contentTypeLabel,
  formatBytes,
  formatDate,
  formatResolution,
  languageLabel,
  type Client,
  type TorrentContent,
  type TorrentFile,
} from "@bitmagnet/api";
import { Busy, Empty, ErrorMessage } from "@bitmagnet/ui";

export function Torrent({ client, infoHash }: { client: Client; infoHash: string }) {
  const [item, setItem] = useState<TorrentContent | null>(null);
  const [files, setFiles] = useState<TorrentFile[]>([]);
  const [filesError, setFilesError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setFilesError(null);
    void Promise.all([client.fetchTorrent(infoHash), client.fetchTorrentFiles(infoHash)]).then(
      ([torrentRes, filesRes]) => {
        if (!active) return;
        if (torrentRes.ok) {
          setItem(torrentRes.data);
        } else {
          setError(torrentRes.error.message);
        }
        if (filesRes.ok) {
          setFiles(filesRes.data.items);
        } else {
          setFilesError(filesRes.error.message);
        }
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [client, infoHash, refresh]);

  if (loading && !item) return <Busy />;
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
  if (!item) return <Empty>Torrent not found.</Empty>;

  const content = item.content;

  return (
    <>
      <div className="detail-head">
        <h1 className="detail-title">{item.title}</h1>
        <a className="inline-btn" href="/" data-nav="">
          Back
        </a>
      </div>

      <div className="result-meta detail-meta">
        <span className="chip strong">{contentTypeLabel(item.contentType)}</span>
        {item.videoResolution ? <span className="chip">{formatResolution(item.videoResolution)}</span> : null}
        {item.videoSource ? <span className="chip">{item.videoSource}</span> : null}
        {item.videoCodec ? <span className="chip">{item.videoCodec}</span> : null}
        {item.releaseGroup ? <span className="chip">{item.releaseGroup}</span> : null}
        {content?.releaseYear ? <span>{content.releaseYear}</span> : null}
        {item.languages?.length ? (
          <span>{item.languages.map((language) => language.name || languageLabel(language.id)).join(", ")}</span>
        ) : null}
        <span>{formatBytes(item.torrent.size)}</span>
        <span>
          ↑{item.seeders ?? item.torrent.seeders ?? 0} ↓{item.leechers ?? item.torrent.leechers ?? 0}
        </span>
        {typeof item.torrent.filesCount === "number" ? <span>{item.torrent.filesCount} files</span> : null}
        {item.torrent.fileType ? <span className="chip">{item.torrent.fileType}</span> : null}
        <span>{formatDate(item.publishedAt)}</span>
      </div>

      <p className="result-name">{item.torrent.name}</p>

      <div className="magnet-details">
        <a className="inline-btn" href={item.torrent.magnetUri}>
          Open magnet
        </a>
        <code className="magnet">{item.torrent.magnetUri}</code>
      </div>

      {item.torrent.sources.length || item.torrent.tagNames.length ? (
        <div className="result-meta detail-tags">
          {item.torrent.sources.map((source) => (
            <span className="chip" key={source.key}>
              {source.name || source.key}
            </span>
          ))}
          {item.torrent.tagNames.map((tag) => (
            <span className="chip" key={tag}>
              {tag}
            </span>
          ))}
        </div>
      ) : null}

      {content ? (
        <section className="detail-block">
          <h2 className="dash-head">Metadata</h2>
          {content.title && content.title !== item.title ? <p className="overview">{content.title}</p> : null}
          {typeof content.voteAverage === "number" ? (
            <div className="dash-row">
              <span>Rating</span>
              <span>{content.voteAverage.toFixed(1)}</span>
            </div>
          ) : null}
          {content.metadataSource ? (
            <div className="dash-row">
              <span>Source</span>
              <span>{content.metadataSource.name || content.metadataSource.key}</span>
            </div>
          ) : null}
          {content.overview ? <p className="overview">{content.overview}</p> : null}
          {content.externalLinks.length ? (
            <div className="external-links">
              {content.externalLinks.map((link) => (
                <a key={link.url} className="inline-btn" href={link.url} target="_blank" rel="noreferrer">
                  {new URL(link.url).hostname.replace(/^www\./, "")}
                </a>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="detail-block">
        <h2 className="dash-head">Files {files.length ? `(${files.length})` : ""}</h2>
        {filesError ? <ErrorMessage>files: {filesError}</ErrorMessage> : null}
        {filesError === null && files.length === 0 ? <Empty>No files listed.</Empty> : null}
        {filesError === null && files.length > 0 ? (
          <ul className="file-list">
            {files.map((file) => (
              <li className="file-row" key={`${file.index}-${file.path}`}>
                <span className="file-index">{file.index}</span>
                <span className="file-path">{file.path}</span>
                <span className="file-size">{formatBytes(file.size)}</span>
                <span className="muted">{file.extension || file.fileType || ""}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </>
  );
}
