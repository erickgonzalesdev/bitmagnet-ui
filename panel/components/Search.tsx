"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  CONTENT_TYPES,
  FACET_DEFS,
  SEARCH_SOURCES,
  SORT_OPTIONS,
  booksSearchUrl,
  contentTypeLabel,
  facetAggregations,
  facetRelevant,
  facetValueLabel,
  formatBytes,
  formatDate,
  formatResolution,
  jellyfinSearchUrl,
  languageLabel,
  parseBookSearch,
  parseDiscover,
  parseSearch,
  prowlarrSearchUrl,
  searchUrl,
  type Client,
  type ConfigProviders,
  type FacetKey,
  type FacetValue,
  type SearchResult,
  type SearchState,
  type SearchSource,
  type SortField,
} from "@bitmagnet/api";
import { Busy, Button, Empty, ErrorMessage, Input, Select } from "@bitmagnet/ui";
import { BooksView } from "./BooksView";
import { JellyfinView } from "./JellyfinView";
import { ProwlarrSearch } from "./ProwlarrSearch";

const TYPE_ORDER = [...CONTENT_TYPES, "null"];

function BitmagnetSearch({
  client,
  search,
  navigate,
  qbittorrent,
}: {
  client: Client;
  search: string;
  navigate: (url: string, opts?: { replace?: boolean }) => void;
  qbittorrent: boolean;
}) {
  const view = parseSearch(search);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState(view.q);
  const [copied, setCopied] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [queued, setQueued] = useState<Record<string, "adding" | "queued">>({});
  const [refresh, setRefresh] = useState(0);
  const requestId = useRef(0);

  useEffect(() => {
    setDraft(view.q);
  }, [view.q]);

  useEffect(() => {
    void refresh;
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    void client.search(view).then((res) => {
      if (id !== requestId.current) return;
      if (res.ok) setResult(res.data);
      else setError(res.error.message);
      setLoading(false);
    });
  }, [client, search, refresh]);

  const contentTypeTabs = (result?.aggregations.contentType ?? [])
    .map((agg) => {
      const value = agg.value === null ? "null" : String(agg.value);
      return {
        value,
        label: contentTypeLabel(value === "null" ? null : value, true),
        count: agg.count,
        isEstimate: agg.isEstimate,
      };
    })
    .sort((a, b) => TYPE_ORDER.indexOf(a.value) - TYPE_ORDER.indexOf(b.value));

  const facetGroups = FACET_DEFS.filter((def) => facetRelevant(def.key, view.type)).map((def) => ({
    ...def,
    open: view.open.includes(def.key),
    selectedCount: view.filters[def.key]?.length ?? 0,
    aggs: result ? facetAggregations(result, def.key) : [],
  }));

  function base(): SearchState {
    return {
      ...view,
      open: [...view.open],
      filters: Object.fromEntries(
        Object.entries(view.filters).map(([key, values]) => [key, [...(values ?? [])]]),
      ),
    };
  }

  function go(next: SearchState) {
    navigate(searchUrl(next));
  }

  function submitQuery(event: FormEvent) {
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
    setDraft("");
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

  async function copyMagnet(uri: string) {
    try {
      await navigator.clipboard.writeText(uri);
      setCopied(uri);
      setTimeout(() => setCopied((current) => (current === uri ? null : current)), 1500);
    } catch {
      // clipboard needs a secure context; the detail page exposes the magnet link itself
    }
  }

  async function queueMagnet(infoHash: string, magnetUri: string) {
    setQueued((state) => ({ ...state, [infoHash]: "adding" }));
    setActionError(null);
    const res = await client.addTorrent({ urls: magnetUri });
    setQueued((state) => ({ ...state, [infoHash]: res.ok ? "queued" : "adding" }));
    if (!res.ok) setActionError(res.error.message);
  }

  function resultsCountText() {
    if (result) {
      return `${result.totalCountIsEstimate ? "~" : ""}${result.totalCount} ${
        result.totalCount === 1 ? "result" : "results"
      } · page ${view.page}`;
    }
    if (loading) return "loading…";
    return "";
  }

  function queueLabel(infoHash: string): string {
    if (queued[infoHash] === "adding") return "adding…";
    if (queued[infoHash] === "queued") return "queued";
    return "add to qbit";
  }

  function renderResults() {
    if (error) {
      return (
        <div className="notice" role="alert">
          <ErrorMessage>{error}</ErrorMessage>
          <button type="button" className="inline-btn" onClick={() => setRefresh((value) => value + 1)}>
            retry
          </button>
        </div>
      );
    }
    if (!result) return <Busy />;
    if (result.items.length === 0) {
      return <Empty>No results{view.q ? ` for “${view.q}”` : ""}.</Empty>;
    }
    return (
      <>
        <ul className="results">
          {result.items.map((item) => (
            <li className="result" key={item.infoHash}>
              <div className="result-main">
                <a className="result-title" href={`/t/${item.infoHash}`} data-nav="">
                  {item.title}
                </a>
                <div className="result-actions">
                  <button type="button" className="inline-btn" onClick={() => copyMagnet(item.torrent.magnetUri)}>
                    {copied === item.torrent.magnetUri ? "copied" : "copy magnet"}
                  </button>
                  {qbittorrent ? (
                    <button
                      type="button"
                      className="inline-btn"
                      disabled={queued[item.infoHash] === "adding"}
                      onClick={() => queueMagnet(item.infoHash, item.torrent.magnetUri)}
                    >
                      {queueLabel(item.infoHash)}
                    </button>
                  ) : null}
                </div>
              </div>
              {item.title === item.torrent.name ? null : <p className="result-name">{item.torrent.name}</p>}
              <div className="result-meta">
                <span className="chip strong">{contentTypeLabel(item.contentType)}</span>
                {item.videoResolution ? <span className="chip">{formatResolution(item.videoResolution)}</span> : null}
                {item.videoSource ? <span className="chip">{item.videoSource}</span> : null}
                {item.videoCodec ? <span className="chip">{item.videoCodec}</span> : null}
                {item.content?.releaseYear ? <span>{item.content.releaseYear}</span> : null}
                {item.languages?.length ? (
                  <span>
                    {item.languages.map((language) => language.name || languageLabel(language.id)).join(", ")}
                  </span>
                ) : null}
                <span>{formatBytes(item.torrent.size)}</span>
                <span>
                  ↑{item.seeders ?? 0} ↓{item.leechers ?? 0}
                </span>
                <span>{formatDate(item.publishedAt)}</span>
                {item.torrent.sources.map((source) => (
                  <span className="chip" key={source.key}>
                    {source.name || source.key}
                  </span>
                ))}
                {item.torrent.tagNames.slice(0, 4).map((tag) => (
                  <span className="chip" key={tag}>
                    {tag}
                  </span>
                ))}
              </div>
            </li>
          ))}
        </ul>
        <div className="pager">
          <button
            type="button"
            className="inline-btn"
            disabled={view.page <= 1 || loading}
            onClick={() => setPage(view.page - 1)}
          >
            ← prev
          </button>
          <span className="muted">page {view.page}</span>
          <button
            type="button"
            className="inline-btn"
            disabled={loading || !result.hasNextPage}
            onClick={() => setPage(view.page + 1)}
          >
            next →
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="search-head">
        <form className="searchbar" onSubmit={submitQuery}>
          <Input
            data-search-input=""
            className="font-mono"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder='Search torrents — "phrase", | or, ! not, prefix*, .after'
            aria-label="Search torrents"
          />
          <Button type="submit" variant="default">
            search
          </Button>
          {view.q ? (
            <Button variant="quiet" onClick={clearQuery}>
              clear
            </Button>
          ) : null}
        </form>

        <div className="tabs" role="tablist" aria-label="Content type">
          <button
            type="button"
            className={view.type === "" ? "tab here" : "tab"}
            aria-pressed={view.type === ""}
            onClick={() => setType("")}
          >
            All
          </button>
          {contentTypeTabs.map((tab) => (
            <button
              key={tab.value}
              type="button"
              className={view.type === tab.value ? "tab here" : "tab"}
              aria-pressed={view.type === tab.value}
              onClick={() => setType(tab.value)}
            >
              {tab.label}
              <span className="count">
                {tab.isEstimate ? "~" : ""}
                {tab.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {actionError ? (
        <div className="notice" role="alert">
          <ErrorMessage>{actionError}</ErrorMessage>
        </div>
      ) : null}

      <div className="search-layout">
        <aside className="facets" aria-label="Filters">
          {facetGroups.map((facet) => (
            <div className="facet-group" key={facet.key}>
              <button
                type="button"
                className="facet-toggle"
                aria-expanded={facet.open}
                onClick={() => toggleFacet(facet.key)}
              >
                <span>{facet.label}</span>
                <span className="facet-arrow">
                  {facet.open ? "−" : "+"}
                  {facet.selectedCount ? ` (${facet.selectedCount})` : ""}
                </span>
              </button>
              {facet.open ? (
                <ul className="facet-values">
                  {facet.aggs.map((agg) => (
                    <li key={String(agg.value)}>
                      <button
                        type="button"
                        className="facet-value"
                        aria-pressed={isSelected(facet.key, agg.value)}
                        onClick={() => toggleFilter(facet.key, agg.value)}
                      >
                        <span className="name">
                          {isSelected(facet.key, agg.value) ? "■" : "□"}
                          {facetValueLabel(facet.key, agg)}
                        </span>
                        <span className="count">
                          {agg.isEstimate ? "~" : ""}
                          {agg.count}
                        </span>
                      </button>
                    </li>
                  ))}
                  {facet.aggs.length === 0 ? (
                    <li className="facet-empty">{loading ? "loading…" : "no values"}</li>
                  ) : null}
                </ul>
              ) : null}
            </div>
          ))}
        </aside>

        <section className="results-pane" aria-busy={loading}>
          <div className="results-bar">
            <span className="results-count">{resultsCountText()}</span>
            <div className="results-controls">
              <Select
                aria-label="Order by"
                value={view.sort}
                onChange={(event) => setSort(event.target.value as SortField)}
              >
                {SORT_OPTIONS.filter((option) => option.value !== "relevance" || view.q).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
              <button type="button" className="inline-btn" onClick={toggleDirection} aria-label="Toggle sort direction">
                {view.desc ? "↓ desc" : "↑ asc"}
              </button>
            </div>
          </div>

          {renderResults()}
        </section>
      </div>
    </>
  );
}

export function Search({
  client,
  search,
  navigate,
  providers,
}: {
  client: Client;
  search: string;
  navigate: (url: string, opts?: { replace?: boolean }) => void;
  providers?: ConfigProviders;
}) {
  const view = parseDiscover(search);

  function switchSource(source: SearchSource) {
    if (source === "bitmagnet") {
      const params = new URLSearchParams(search);
      params.delete("source");
      params.delete("media");
      params.delete("format");
      params.delete("language");
      const query = params.toString();
      navigate(query ? `/?${query}` : "/");
      return;
    }
    if (source === "prowlarr") {
      navigate(
        prowlarrSearchUrl({
          q: view.q,
          media: view.source === "prowlarr" ? view.media : "all",
        }),
      );
      return;
    }
    if (source === "books") {
      const bookView = parseBookSearch(search);
      navigate(booksSearchUrl({ q: view.q, format: bookView.format, language: bookView.language }));
      return;
    }
    navigate(jellyfinSearchUrl(view.q));
  }

  function renderSource() {
    if (view.source === "prowlarr") {
      return (
        <ProwlarrSearch
          client={client}
          search={search}
          navigate={navigate}
          configured={providers?.prowlarr.configured ?? false}
          qbittorrent={providers?.qbittorrent.configured ?? false}
        />
      );
    }
    if (view.source === "books") {
      return <BooksView client={client} search={search} navigate={navigate} providers={providers} />;
    }
    if (view.source === "jellyfin") {
      return (
        <JellyfinView
          client={client}
          search={search}
          navigate={navigate}
          configured={providers?.jellyfin.configured ?? false}
        />
      );
    }
    return (
      <BitmagnetSearch
        client={client}
        search={search}
        navigate={navigate}
        qbittorrent={providers?.qbittorrent.configured ?? false}
      />
    );
  }

  return (
    <>
      <div className="tabs source-tabs" role="tablist" aria-label="Search source">
        {SEARCH_SOURCES.map((source) => (
          <button
            key={source.value}
            type="button"
            className={view.source === source.value ? "tab here" : "tab"}
            aria-pressed={view.source === source.value}
            onClick={() => switchSource(source.value)}
          >
            {source.label}
          </button>
        ))}
      </div>
      {renderSource()}
    </>
  );
}
