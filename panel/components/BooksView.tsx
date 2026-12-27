"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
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
  const [result, setResult] = useState<{ items: BookResult[]; errors: { source: string; message: string }[] } | null>(
    null,
  );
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
          ? `already in library: ${res.data.book.title}`
          : `saved to library: ${res.data.book.title}`,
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

  return (
    <>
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
                {value || "any format"}
              </option>
            ))}
          </Select>
          <Select aria-label="Book language" value={language} onChange={(event) => changeLanguage(event.target.value)}>
            {BOOK_LANGUAGES.map((value) => (
              <option key={value || "any"} value={value}>
                {value || "any language"}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="default">
            search
          </Button>
          {view.q ? (
            <Button
              variant="quiet"
              onClick={() => navigate(booksSearchUrl({ q: "", format: view.format, language: view.language }))}
            >
              clear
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
        {!booksConfigured ? (
          <div className="notice">
            <p>Anna’s Archive and LibGen are not configured.</p>
            <p className="muted">
              Set ANNAS_ARCHIVE_URL (optional ANNAS_ARCHIVE_API_KEY) or LIBGEN_URL on the Rust server.
            </p>
          </div>
        ) : (
          <>
            <div className="results-bar">
              <span className="results-count">
                {loading
                  ? "searching book sources…"
                  : result
                    ? `${result.items.length} book${result.items.length === 1 ? "" : "s"}`
                    : view.q
                      ? null
                      : "Enter a query to search books."}
              </span>
            </div>
            {error ? (
              <div className="notice" role="alert">
                <ErrorMessage>{error}</ErrorMessage>
                <button type="button" className="inline-btn" onClick={() => setRefresh((value) => value + 1)}>
                  retry
                </button>
              </div>
            ) : !view.q ? (
              <Empty>Search Anna’s Archive and LibGen from one place.</Empty>
            ) : loading && !result ? (
              <Busy />
            ) : result ? (
              <>
                {result.errors.length ? (
                  <div className="notice" role="status">
                    {result.errors.map((item) => (
                      <span className="muted" key={item.source}>
                        {item.source}: {item.message}
                      </span>
                    ))}
                  </div>
                ) : null}
                {result.items.length === 0 ? (
                  <Empty>No books for “{view.q}”.</Empty>
                ) : (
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
                                {busy ? "saving…" : "save to library"}
                              </button>
                              {book.url ? (
                                <a className="inline-btn" href={book.url} target="_blank" rel="noreferrer">
                                  details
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
                )}
              </>
            ) : null}
          </>
        )}
      </section>

      <section className="detail-block">
        <div className="page-head">
          <h2 className="dash-head">Book library {library?.length ? `· ${library.length}` : ""}</h2>
          <button
            type="button"
            className="inline-btn"
            disabled={libraryLoading}
            onClick={() => setLibraryRefresh((value) => value + 1)}
          >
            {libraryLoading ? "refreshing…" : "refresh"}
          </button>
        </div>
        {!libraryConfigured ? (
          <div className="notice">
            <p>Book library is not configured.</p>
            <p className="muted">Set BOOKS_DIR on the Rust server to store and read downloaded books.</p>
          </div>
        ) : libraryError ? (
          <div className="notice" role="alert">
            <ErrorMessage>{libraryError}</ErrorMessage>
          </div>
        ) : library === null || (libraryLoading && library.length === 0) ? (
          <Busy />
        ) : library.length === 0 ? (
          <Empty>No books in your library yet.</Empty>
        ) : (
          <ul className="book-list">
            {library.map((book) => (
              <li className="book-row" key={book.id}>
                <div className="book-main">
                  <a className="result-title" href={`/reader/${encodeURIComponent(book.id)}`} data-nav="">
                    {book.title}
                  </a>
                  <div className="row-actions">
                    <a
                      className="inline-btn"
                      href={`/api/library/${encodeURIComponent(book.id)}/download`}
                      data-nav=""
                    >
                      download
                    </a>
                    {pendingDelete === book.id ? (
                      <>
                        <button type="button" className="inline-btn danger" onClick={() => remove(book.id)}>
                          confirm delete
                        </button>
                        <button type="button" className="inline-btn" onClick={() => setPendingDelete(null)}>
                          cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="inline-btn danger"
                        onClick={() => setPendingDelete(book.id)}
                      >
                        delete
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
        )}
      </section>
    </>
  );
}
