<script lang="ts">
  import { Input } from "$lib/components/ui/input";
  import { Button } from "$lib/components/ui/button";
  import {
    FACET_DEFS,
    SORT_OPTIONS,
    contentTypeLabel,
    facetAggregations,
    facetRelevant,
    facetValueLabel,
    formatBytes,
    formatDate,
    formatResolution,
    languageLabel,
    parseSearch,
    searchTorrents,
    searchUrl,
    type FacetKey,
    type FacetValue,
    type SearchResult,
    type SearchState,
    type SortField,
  } from "$lib/api";

  let {
    search,
    navigate,
  }: {
    search: string;
    navigate: (url: string, opts?: { replace?: boolean }) => void;
  } = $props();

  const view = $derived(parseSearch(search));

  let result = $state<SearchResult | null>(null);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let draft = $state("");
  let copied = $state<string | null>(null);
  let refresh = $state(0);
  let requestId = 0;

  $effect(() => {
    draft = view.q;
  });

  $effect(() => {
    void refresh;
    const current = view;
    const id = ++requestId;
    loading = true;
    error = null;
    searchTorrents(current)
      .then((next) => {
        if (id !== requestId) return;
        result = next;
        loading = false;
      })
      .catch((err) => {
        if (id !== requestId) return;
        error = err instanceof Error ? err.message : String(err);
        loading = false;
      });
  });

  const contentTypeTabs = $derived.by(() => {
    const order = [
      "movie",
      "tv_show",
      "music",
      "ebook",
      "comic",
      "audiobook",
      "software",
      "game",
      "xxx",
      "null",
    ];
    return (result?.aggregations.contentType ?? [])
      .map((agg) => {
        const value = agg.value === null ? "null" : String(agg.value);
        return {
          value,
          label: contentTypeLabel(value === "null" ? null : value, true),
          count: agg.count,
          isEstimate: agg.isEstimate,
        };
      })
      .sort((a, b) => order.indexOf(a.value) - order.indexOf(b.value));
  });

  const facetGroups = $derived(
    FACET_DEFS.filter((def) => facetRelevant(def.key, view.type)).map((def) => ({
      ...def,
      open: view.open.includes(def.key),
      selectedCount: view.filters[def.key]?.length ?? 0,
      aggs: result ? facetAggregations(result, def.key) : [],
    })),
  );

  function base(): SearchState {
    return {
      ...view,
      open: [...view.open],
      filters: Object.fromEntries(
        Object.entries(view.filters).map(([key, values]) => [
          key,
          [...(values ?? [])],
        ]),
      ),
    };
  }

  function go(next: SearchState) {
    navigate(searchUrl(next));
  }

  function submitQuery(event: SubmitEvent) {
    event.preventDefault();
    const q = draft.trim();
    const next = base();
    next.q = q;
    next.page = 1;
    if (q && q !== view.q) {
      next.sort = "relevance";
      next.desc = true;
    } else if (!q && view.sort === "relevance") {
      next.sort = "published_at";
      next.desc = true;
    }
    go(next);
  }

  function clearQuery() {
    draft = "";
    const next = base();
    next.q = "";
    next.page = 1;
    if (next.sort === "relevance") {
      next.sort = "published_at";
      next.desc = true;
    }
    go(next);
  }

  function setType(type: string) {
    const next = base();
    next.type = type;
    next.page = 1;
    for (const def of FACET_DEFS) {
      if (!facetRelevant(def.key, type)) delete next.filters[def.key];
    }
    next.open = next.open.filter((key) => facetRelevant(key, type));
    go(next);
  }

  function toggleFacet(key: FacetKey) {
    const next = base();
    if (next.open.includes(key)) {
      next.open = next.open.filter((item) => item !== key);
      delete next.filters[key];
    } else {
      next.open = [...next.open, key];
    }
    go(next);
  }

  function toggleFilter(key: FacetKey, value: FacetValue) {
    const next = base();
    const current = next.filters[key] ?? [];
    const updated = current.some((item) => item === value)
      ? current.filter((item) => item !== value)
      : [...current, value];
    if (updated.length) next.filters[key] = updated;
    else delete next.filters[key];
    if (!next.open.includes(key)) next.open = [...next.open, key];
    next.page = 1;
    go(next);
  }

  function isSelected(key: FacetKey, value: FacetValue): boolean {
    return (view.filters[key] ?? []).some((item) => item === value);
  }

  function setSort(field: SortField) {
    const next = base();
    next.sort = field;
    next.desc = field !== "name";
    next.page = 1;
    go(next);
  }

  function toggleDirection() {
    const next = base();
    next.desc = !next.desc;
    next.page = 1;
    go(next);
  }

  function setPage(page: number) {
    const next = base();
    next.page = page;
    go(next);
    window.scrollTo({ top: 0 });
  }

  function retry() {
    refresh++;
  }

  async function copyMagnet(uri: string) {
    try {
      await navigator.clipboard.writeText(uri);
      copied = uri;
      setTimeout(() => {
        if (copied === uri) copied = null;
      }, 1500);
    } catch {
      // clipboard needs a secure context; the detail page exposes the magnet link itself
    }
  }
</script>

<div class="search-head">
  <form class="searchbar" onsubmit={submitQuery}>
    <Input
      data-search-input
      bind:value={draft}
      class="font-mono"
      placeholder='Search torrents — "phrase", | or, ! not, prefix*, .after'
      aria-label="Search torrents"
    />
    <Button type="submit" variant="outline" size="sm">search</Button>
    {#if view.q}
      <Button type="button" variant="ghost" size="sm" onclick={clearQuery}>
        clear
      </Button>
    {/if}
  </form>

  <div class="tabs" role="tablist" aria-label="Content type">
    <button
      class={["tab", view.type === "" && "here"]}
      aria-pressed={view.type === ""}
      onclick={() => setType("")}
    >
      All
    </button>
    {#each contentTypeTabs as tab (tab.value)}
      <button
        class={["tab", view.type === tab.value && "here"]}
        aria-pressed={view.type === tab.value}
        onclick={() => setType(tab.value)}
      >
        {tab.label}
        <span class="count">{tab.isEstimate ? "~" : ""}{tab.count}</span>
      </button>
    {/each}
  </div>
</div>

<div class="search-layout">
  <aside class="facets" aria-label="Filters">
    {#each facetGroups as facet (facet.key)}
      <div class="facet-group">
        <button
          class="facet-toggle"
          aria-expanded={facet.open}
          onclick={() => toggleFacet(facet.key)}
        >
          <span>{facet.label}</span>
          <span class="facet-arrow">
            {facet.open ? "−" : "+"}{facet.selectedCount
              ? ` (${facet.selectedCount})`
              : ""}
          </span>
        </button>
        {#if facet.open}
          <ul class="facet-values">
            {#each facet.aggs as agg (String(agg.value))}
              <li>
                <button
                  class="facet-value"
                  aria-pressed={isSelected(facet.key, agg.value)}
                  onclick={() => toggleFilter(facet.key, agg.value)}
                >
                  <span class="name">
                    {isSelected(facet.key, agg.value) ? "■" : "□"}
                    {facetValueLabel(facet.key, agg)}
                  </span>
                  <span class="count">{agg.isEstimate ? "~" : ""}{agg.count}</span>
                </button>
              </li>
            {/each}
            {#if facet.aggs.length === 0}
              <li class="facet-empty">{loading ? "loading…" : "no values"}</li>
            {/if}
          </ul>
        {/if}
      </div>
    {/each}
  </aside>

  <section class="results-pane" aria-busy={loading}>
    <div class="results-bar">
      <span class="results-count">
        {#if result}
          {result.totalCountIsEstimate ? "~" : ""}{result.totalCount}
          {result.totalCount === 1 ? "result" : "results"} · page {view.page}
        {:else if loading}
          loading…
        {/if}
      </span>
      <div class="results-controls">
        <select
          class="field"
          aria-label="Order by"
          value={view.sort}
          onchange={(event) => setSort(event.currentTarget.value as SortField)}
        >
          {#each SORT_OPTIONS.filter((option) => option.value !== "relevance" || view.q) as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
        <button
          class="inline-btn"
          onclick={toggleDirection}
          aria-label="Toggle sort direction"
        >
          {view.desc ? "↓ desc" : "↑ asc"}
        </button>
      </div>
    </div>

    {#if error}
      <div class="notice" role="alert">
        <p>{error}</p>
        <button class="inline-btn" onclick={retry}>retry</button>
      </div>
    {:else if !result}
      <p class="muted">loading…</p>
    {:else if result.items.length === 0}
      <p class="muted">No results{view.q ? ` for “${view.q}”` : ""}.</p>
    {:else}
      <ul class="results">
        {#each result.items as item (item.infoHash)}
          <li class="result">
            <div class="result-main">
              <a class="result-title" href="/t/{item.infoHash}">{item.title}</a>
              <div class="result-actions">
                <button
                  class="inline-btn"
                  onclick={() => copyMagnet(item.torrent.magnetUri)}
                >
                  {copied === item.torrent.magnetUri ? "copied" : "copy magnet"}
                </button>
              </div>
            </div>
            {#if item.title !== item.torrent.name}
              <p class="result-name">{item.torrent.name}</p>
            {/if}
            <div class="result-meta">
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
              {#each item.torrent.sources as source (source.key)}
                <span class="chip">{source.name || source.key}</span>
              {/each}
              {#each item.torrent.tagNames.slice(0, 4) as tag (tag)}
                <span class="chip">{tag}</span>
              {/each}
            </div>
          </li>
        {/each}
      </ul>
      <div class="pager">
        <button
          class="inline-btn"
          disabled={view.page <= 1 || loading}
          onclick={() => setPage(view.page - 1)}
        >
          ← prev
        </button>
        <span class="muted">page {view.page}</span>
        <button
          class="inline-btn"
          disabled={loading || !result.hasNextPage}
          onclick={() => setPage(view.page + 1)}
        >
          next →
        </button>
      </div>
    {/if}
  </section>
</div>
