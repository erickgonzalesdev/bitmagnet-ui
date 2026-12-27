"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  BOOK_FORMATS,
  BOOK_LANGUAGES,
  booksSearchUrl,
  formatBytes,
  formatDateTime,
  parseBookSearch,
  type BookResult,
  type Client,
  type ConfigProviders,
  type LibraryBook,
} from "@bitmagnet/api";
import { Busy, Button, Empty, ErrorMessage, Input, Select } from "@bitmagnet/ui";

type BookSearchData = { items: BookResult[]; errors: { source: string; message: string }[] };

function searchCountLabel(loading: boolean, result: BookSearchData | null, q: string): string | null {
  if (loading) return "Searching book sources…";
  if (result) return `${result.items.length} book${result.items.length === 1 ? "" : "s"}`;
  if (q) return null;
  return "Enter a query to search books.";
}

function BookSearchResults({
  result,
  view,
  downloading,
  save,
}: {
  result: BookSearchData;
  view: { q: string };
  downloading: string | null;
  save: (book: BookResult) => void;
}) {
  let itemsNode: ReactNode;
  if (result.items.length === 0) {
    itemsNode = <Empty>No books for “{view.q}”.</Empty>;
  } else {
    itemsNode = (
      <ul className="results">
        {result.items.map((book) => {
          const busy = downloading === book.md5;
          return (
            <li className="result" key={book.id}>
              <div className="result-main">
                <span className="result-title">{book.title}</span>
                <div className="result-actions row-actions">
                  <button
                    type="button"
                    className="inline-btn"
                    disabled={busy || !book.md5}
                    onClick={() => save(book)}
                  >
                    {busy ? "Saving…" : "Save to library"}
                  </button>
                  {book.url ? (
                    <a className="inline-btn" href={book.url} target="_blank" rel="noreferrer">
                      Details
                    </a>
                  ) : null}
                </div>
              </div>
              <div className="result-meta">
                <span className="chip strong">{book.source}</span>
                {book.format ? <span className="chip">{book.format}</span> : null}
                {book.author ? <span>{book.author}</span> : null}
                {book.publisher ? <span>{book.publisher}</span> : null}
                {book.year ? <span>{book.year}</span> : null}
                {book.language ? <span>{book.language}</span> : null}
                {book.size ? <span>{book.size}</span> : null}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <>
      {result.errors.length > 0 ? (
        <div className="notice" role="status">
          {result.errors.map((item) => (
            <span className="muted" key={item.source}>
              {item.source}: {item.message}
            </span>
          ))}
        </div>
      ) : null}
      {itemsNode}
    </>
  );
}

function LibraryList({
  library,
  pendingDelete,
  setPendingDelete,
  remove,
}: {
  library: LibraryBook[];
  pendingDelete: string | null;
  setPendingDelete: (id: string | null) => void;
  remove: (id: string) => void;
}) {
  return (
    <ul className="book-list">
      {library.map((book) => (
        <li className="book-row" key={book.id}>
          <div className="book-main">
            <a className="result-title" href={`/reader/${encodeURIComponent(book.id)}`} data-nav="">
              {book.title}
            </a>
            <div className="row-actions">
              <a className="inline-btn" href={`/api/library/${encodeURIComponent(book.id)}/download`} data-nav="">
                Download
              </a>
              {pendingDelete === book.id ? (
                <>
                  <button type="button" className="inline-btn danger" onClick={() => remove(book.id)}>
                    Confirm delete
                  </button>
                  <button type="button" className="inline-btn" onClick={() => setPendingDelete(null)}>
                    Cancel
                  </button>
                </>
              ) : (
                <button type="button" className="inline-btn danger" onClick={() => setPendingDelete(book.id)}>
                  Delete
                </button>
              )}
            </div>
          </div>
          <div className="result-meta">
            <span className="chip strong">{book.format}</span>
            {book.author ? <span>{book.author}</span> : null}
            {book.year ? <span>{book.year}</span> : null}
            {book.language ? <span>{book.language}</span> : null}
            <span>{formatBytes(book.size)}</span>
            {book.addedAt ? <span>{formatDateTime(new Date(book.addedAt * 1000).toISOString())}</span> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function BooksView({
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
  const view = parseBookSearch(search);
  const booksConfigured =
    (providers?.annasArchive.configured ?? false) || (providers?.libgen.configured ?? false);
  const libraryConfigured = providers?.library.configured ?? false;

  const [draft, setDraft] = useState(view.q);
  const [format, setFormat] = useState(view.format);
  const [language, setLanguage] = useState(view.language);
  const [result, setResult] = useState<BookSearchData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const requestId = useRef(0);

  const [library, setLibrary] = useState<LibraryBook[] | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [libraryRefresh, setLibraryRefresh] = useState(0);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  useEffect(() => {
    setDraft(view.q);
    setFormat(view.format);
    setLanguage(view.language);
  }, [view.q, view.format, view.language]);

  useEffect(() => {
    if (!booksConfigured || !view.q) {
      setResult(null);
      setError(null);
      setLoading(false);
      return;
    }
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    setActionError(null);
    setNotice(null);
    void client
      .searchBooks({ q: view.q, format: view.format || undefined, language: view.language || undefined, limit: 40 })
      .then((res) => {
        if (id !== requestId.current) return;
        if (res.ok) setResult(res.data);
        else setError(res.error.message);
        setLoading(false);
      });
  }, [client, booksConfigured, view.q, view.format, view.language, refresh]);

  useEffect(() => {
    if (!libraryConfigured) return;
    let active = true;
    setLibraryLoading(true);
    setLibraryError(null);
    void client.fetchLibrary().then((res) => {
      if (!active) return;
      if (res.ok) setLibrary(res.data);
      else setLibraryError(res.error.message);
      setLibraryLoading(false);
    });
    return () => {
      active = false;
    };
  }, [client, libraryConfigured, libraryRefresh]);

  function submit(event: FormEvent) {
    event.preventDefault();
    navigate(booksSearchUrl({ q: draft, format, language }));
  }

  function changeFormat(next: string) {
    setFormat(next);
    if (view.q) navigate(booksSearchUrl({ q: view.q, format: next, language }));
  }

  function changeLanguage(next: string) {
    setLanguage(next);
    if (view.q) navigate(booksSearchUrl({ q: view.q, format, language: next }));
  }

  async function save(book: BookResult) {
    setDownloading(book.md5);
    setActionError(null);
    setNotice(null);
    const res = await client.downloadBook({
      source: book.source,
      md5: book.md5,
      title: book.title,
      author: book.author ?? undefined,
      format: book.format ?? undefined,
      language: book.language ?? undefined,
      year: book.year ?? undefined,
    });
    setDownloading(null);
    if (res.ok) {
      setNotice(
        res.data.duplicate
          ? `Already in library: ${res.data.book.title}`
          : `Saved to library: ${res.data.book.title}`,
      );
      setLibraryRefresh((value) => value + 1);
    } else {
      setActionError(res.error.message);
    }
  }

  async function remove(id: string) {
    setActionError(null);
    const res = await client.removeLibraryBook(id);
    setPendingDelete(null);
    if (res.ok) setLibraryRefresh((value) => value + 1);
    else setActionError(res.error.message);
  }

  let searchBody: ReactNode = null;
  if (error) {
    searchBody = (
      <div className="notice" role="alert">
        <ErrorMessage>{error}</ErrorMessage>
        <button type="button" className="inline-btn" onClick={() => setRefresh((value) => value + 1)}>
          Retry
        </button>
      </div>
    );
  } else if (view.q) {
    if (loading && result === null) {
      searchBody = <Busy />;
    } else if (result) {
      searchBody = (
        <BookSearchResults result={result} view={view} downloading={downloading} save={(book) => void save(book)} />
      );
    }
  } else {
    searchBody = <Empty>Search Anna’s Archive and LibGen from one place.</Empty>;
  }

  let libraryBody: ReactNode;
  if (!libraryConfigured) {
    libraryBody = (
      <div className="notice">
        <p>Book library is not configured.</p>
        <p className="muted">Configure a books directory in Settings to store and read downloaded books.</p>
      </div>
    );
  } else if (libraryError) {
    libraryBody = (
      <div className="notice" role="alert">
        <ErrorMessage>{libraryError}</ErrorMessage>
      </div>
    );
  } else if (library === null || (libraryLoading && library.length === 0)) {
    libraryBody = <Busy />;
  } else if (library.length === 0) {
    libraryBody = <Empty>No books in your library yet.</Empty>;
  } else {
    libraryBody = (
      <LibraryList
        library={library}
        pendingDelete={pendingDelete}
        setPendingDelete={setPendingDelete}
        remove={(id) => void remove(id)}
      />
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Books</h1>
          <p className="page-sub">Find books and manage your library.</p>
        </div>
      </div>

      <div className="search-head">
        <form className="searchbar" onSubmit={submit}>
          <Input
            data-search-input=""
            className="font-mono"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Search books and articles"
            aria-label="Search books"
          />
          <Select aria-label="Book format" value={format} onChange={(event) => changeFormat(event.target.value)}>
            {BOOK_FORMATS.map((value) => (
              <option key={value || "any"} value={value}>
                {value || "Any format"}
              </option>
            ))}
          </Select>
          <Select aria-label="Book language" value={language} onChange={(event) => changeLanguage(event.target.value)}>
            {BOOK_LANGUAGES.map((value) => (
              <option key={value || "any"} value={value}>
                {value || "Any language"}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="primary">
            Search
          </Button>
          {view.q ? (
            <Button
              variant="quiet"
              onClick={() => navigate(booksSearchUrl({ q: "", format: view.format, language: view.language }))}
            >
              Clear
            </Button>
          ) : null}
        </form>
      </div>

      {actionError ? (
        <div className="notice" role="alert">
          <ErrorMessage>{actionError}</ErrorMessage>
        </div>
      ) : null}
      {notice ? (
        <div className="notice" role="status">
          <span>{notice}</span>
        </div>
      ) : null}

      <section className="results-pane" aria-busy={loading}>
        <h2 className="dash-head">Book search</h2>
        {booksConfigured ? (
          <>
            <div className="results-bar">
              <span className="results-count">{searchCountLabel(loading, result, view.q)}</span>
            </div>
            {searchBody}
          </>
        ) : (
          <div className="notice">
            <p>Anna’s Archive and LibGen are not configured.</p>
            <p className="muted">Configure Anna’s Archive or LibGen in Settings.</p>
          </div>
        )}
      </section>

      <section className="detail-block">
        <div className="section-head">
          <h2 className="dash-head">Book library {library?.length ? `· ${library.length}` : ""}</h2>
          <button
            type="button"
            className="inline-btn"
            disabled={libraryLoading}
            onClick={() => setLibraryRefresh((value) => value + 1)}
          >
            {libraryLoading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        {libraryBody}
      </section>
    </>
  );
}
