<script lang="ts">
  import {
    contentTypeLabel,
    fetchTorrent,
    fetchTorrentFiles,
    formatBytes,
    formatDate,
    formatResolution,
    languageLabel,
    type TorrentContent,
    type TorrentFile,
  } from "$lib/api";

  let { infoHash }: { infoHash: string } = $props();

  let item = $state<TorrentContent | null>(null);
  let files = $state<{ totalCount: number; items: TorrentFile[] } | null>(null);
  let error = $state<string | null>(null);
  let loading = $state(false);
  let refresh = $state(0);
  let copied = $state(false);

  $effect(() => {
    void refresh;
    const hash = infoHash;
    let active = true;
    loading = true;
    error = null;
    item = null;
    files = null;
    Promise.all([fetchTorrent(hash), fetchTorrentFiles(hash)])
      .then(([nextItem, nextFiles]) => {
        if (!active) return;
        item = nextItem;
        files = nextFiles;
        loading = false;
        if (!nextItem) error = `no torrent found for ${hash}`;
      })
      .catch((err) => {
        if (!active) return;
        error = err instanceof Error ? err.message : String(err);
        loading = false;
      });
    return () => {
      active = false;
    };
  });

  async function copyMagnet(uri: string) {
    try {
      await navigator.clipboard.writeText(uri);
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      // clipboard needs a secure context; the magnet link below still works
    }
  }
</script>

<div class="detail-head">
  <a class="inline-btn" href="/">← search</a>
  {#if item}
    <div class="results-controls">
      <button
        class="inline-btn"
        onclick={() => {
          if (item) copyMagnet(item.torrent.magnetUri);
        }}
      >
        {copied ? "copied" : "copy magnet"}
      </button>
      <a class="inline-btn" href={item.torrent.magnetUri}>open magnet</a>
    </div>
  {/if}
</div>

{#if error}
  <div class="notice" role="alert">
    <p>{error}</p>
    <button class="inline-btn" onclick={() => refresh++}>retry</button>
  </div>
{:else if loading || !item}
  <p class="muted">loading…</p>
{:else}
  <h1 class="detail-title">{item.title}</h1>
  {#if item.title !== item.torrent.name}
    <p class="result-name">{item.torrent.name}</p>
  {/if}

  <div class="result-meta detail-meta">
    <span class="chip strong">{contentTypeLabel(item.contentType)}</span>
    {#if item.videoResolution}
      <span class="chip">{formatResolution(item.videoResolution)}</span>
    {/if}
    {#if item.videoSource}
      <span class="chip">{item.videoSource}</span>
    {/if}
    {#if item.videoCodec}
      <span class="chip">{item.videoCodec}</span>
    {/if}
    {#if item.releaseGroup}
      <span>{item.releaseGroup}</span>
    {/if}
    {#if item.content?.releaseYear}
      <span>{item.content.releaseYear}</span>
    {/if}
    {#if item.languages?.length}
      <span>
        {item.languages
          .map((language) => language.name || languageLabel(language.id))
          .join(", ")}
      </span>
    {/if}
    <span>{formatBytes(item.torrent.size)}</span>
    <span>↑{item.seeders ?? 0} ↓{item.leechers ?? 0}</span>
    <span>{formatDate(item.publishedAt)}</span>
    {#if item.torrent.filesCount != null}
      <span>
        {item.torrent.filesCount} {item.torrent.filesCount === 1 ? "file" : "files"}
      </span>
    {/if}
    {#each item.torrent.sources as source (source.key)}
      <span class="chip">{source.name || source.key}</span>
    {/each}
    {#each item.torrent.tagNames as tag (tag)}
      <span class="chip">{tag}</span>
    {/each}
  </div>

  <details class="magnet-details">
    <summary class="inline-btn">magnet uri</summary>
    <code class="magnet">{item.torrent.magnetUri}</code>
  </details>

  {#if item.content?.overview}
    <section class="detail-block">
      <h2 class="dash-head">overview</h2>
      <p class="overview">{item.content.overview}</p>
    </section>
  {/if}

  <section class="detail-block">
    <h2 class="dash-head">content</h2>
    <div class="dash-row">
      <span>info hash</span>
      <span class="mono">{item.infoHash}</span>
    </div>
    {#if item.content?.metadataSource}
      <div class="dash-row">
        <span>metadata</span>
        <span>{item.content.metadataSource.name || item.content.metadataSource.key}</span>
      </div>
    {/if}
    {#if item.content?.voteAverage != null}
      <div class="dash-row">
        <span>rating</span>
        <span>{item.content.voteAverage.toFixed(1)}</span>
      </div>
    {/if}
    {#if item.content?.externalLinks?.length}
      <div class="dash-row">
        <span>links</span>
        <span class="external-links">
          {#each item.content.externalLinks as link (link.url)}
            <a href={link.url} target="_blank" rel="noopener noreferrer">link</a>
          {/each}
        </span>
      </div>
    {/if}
  </section>

  <section class="detail-block">
    <h2 class="dash-head">files · {files?.totalCount ?? 0}</h2>
    {#if loading}
      <p class="muted">loading files…</p>
    {:else if !files || files.items.length === 0}
      <p class="muted">no file list available</p>
    {:else}
      <ul class="file-list">
        {#each files.items as file (file.index + ":" + file.path)}
          <li class="file-row">
            <span class="file-index">{file.index}</span>
            <span class="file-path">{file.path}</span>
            <span class="file-type muted">{file.fileType ?? file.extension ?? ""}</span>
            <span class="file-size">{formatBytes(file.size)}</span>
          </li>
        {/each}
      </ul>
      {#if files.totalCount > files.items.length}
        <p class="muted">
          showing {files.items.length} of {files.totalCount} files
        </p>
      {/if}
    {/if}
  </section>
{/if}
