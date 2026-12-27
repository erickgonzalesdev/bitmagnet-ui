"use client";

import { useEffect, useState } from "react";
import { formatBytes, type Client, type LibraryBook } from "@bitmagnet/api";
import { Busy, Empty, ErrorMessage } from "@bitmagnet/ui";
import { openZip, type ZipReader } from "../lib/browserZip";

type Reading =
  | { kind: "pdf"; url: string }
  | { kind: "text"; text: string }
  | { kind: "epub"; srcDoc: string }
  | { kind: "cbz"; pages: string[] }
  | { kind: "unsupported"; message: string };

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;

function blobFromBytes(data: Uint8Array, type: string): Blob {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return new Blob([copy.buffer], { type });
}

function mimeFor(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const types: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    avif: "image/avif",
    bmp: "image/bmp",
    svg: "image/svg+xml",
    css: "text/css",
    xhtml: "application/xhtml+xml",
  };
  return types[ext] ?? "application/octet-stream";
}

function dirname(path: string): string {
  const index = path.lastIndexOf("/");
  return index >= 0 ? path.slice(0, index) : "";
}

function resolveZipPath(baseDir: string, href: string): string {
  const clean = href.split(/[?#]/, 1)[0] ?? "";
  let decoded = clean;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    // keep the raw href when it is not valid percent-encoding
  }
  const start = decoded.startsWith("/") ? [] : baseDir.split("/").filter(Boolean);
  for (const part of decoded.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") start.pop();
    else start.push(part);
  }
  return start.join("/");
}

async function buildEpub(zip: ZipReader, urls: string[]): Promise<string> {
  const containerPath = zip.find("META-INF/container.xml");
  if (!containerPath) throw new Error("EPUB is missing META-INF/container.xml.");
  const containerBytes = await zip.read(containerPath);
  if (!containerBytes) throw new Error("EPUB container could not be read.");
  const containerDoc = new DOMParser().parseFromString(new TextDecoder().decode(containerBytes), "application/xml");
  const rootfiles = containerDoc.getElementsByTagName("rootfile");
  let opfPath = "";
  for (const rootfile of Array.from(rootfiles)) {
    opfPath = rootfile.getAttribute("full-path") ?? "";
    if (opfPath) break;
  }
  if (!opfPath) throw new Error("EPUB package document was not found.");
  const opfBytes = await zip.read(opfPath);
  if (!opfBytes) throw new Error("EPUB package document could not be read.");
  const opfText = new TextDecoder().decode(opfBytes);
  const opfDoc = new DOMParser().parseFromString(opfText, "application/xml");
  const opfDir = dirname(opfPath);

  const manifest = new Map<string, string>();
  for (const item of Array.from(opfDoc.getElementsByTagName("item"))) {
    const id = item.getAttribute("id");
    const href = item.getAttribute("href");
    if (id && href) manifest.set(id, resolveZipPath(opfDir, href));
  }

  const styleParts: string[] = [];
  const chapterDocs: { html: string; baseDir: string }[] = [];
  const spineRefs = Array.from(opfDoc.getElementsByTagName("itemref"));
  for (const itemref of spineRefs.slice(0, 80)) {
    const idref = itemref.getAttribute("idref");
    if (!idref) continue;
    const path = manifest.get(idref);
    if (!path) continue;
    const bytes = await zip.read(path);
    if (!bytes) continue;
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), "text/html");
    const baseDir = dirname(path);
    for (const node of Array.from(doc.querySelectorAll("script, iframe, object, embed, form, meta, base"))) {
      node.remove();
    }
    for (const link of Array.from(doc.querySelectorAll("link"))) {
      const rel = (link.getAttribute("rel") ?? "").toLowerCase();
      const href = link.getAttribute("href");
      if (rel.includes("stylesheet") && href) {
        const cssBytes = await zip.read(resolveZipPath(baseDir, href));
        if (cssBytes) styleParts.push(new TextDecoder().decode(cssBytes));
      }
      link.remove();
    }
    for (const style of Array.from(doc.querySelectorAll("style"))) {
      styleParts.push(style.textContent ?? "");
      style.remove();
    }
    for (const el of Array.from(doc.body.querySelectorAll("*"))) {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on")) el.removeAttribute(attr.name);
        if ((name === "href" || name === "src") && /^\s*javascript:/i.test(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }
    }
    for (const image of Array.from(doc.body.querySelectorAll("img"))) {
      const src = image.getAttribute("src");
      if (!src || /^(https?:|data:|blob:)/i.test(src)) continue;
      const imageBytes = await zip.read(resolveZipPath(baseDir, src));
      if (imageBytes) {
        const url = URL.createObjectURL(blobFromBytes(imageBytes, mimeFor(src)));
        urls.push(url);
        image.setAttribute("src", url);
      } else {
        image.removeAttribute("src");
      }
    }
    chapterDocs.push({ html: doc.body.innerHTML, baseDir });
  }
  if (chapterDocs.length === 0) throw new Error("EPUB has no readable chapters.");

  const styles = styleParts.join("\n").replace(/<\/style/gi, "<\\/style");
  const chapters = chapterDocs
    .map((chapter) => `<section class="chapter">${chapter.html}</section>`)
    .map((html, index) => (index === 0 ? html : `<hr class="chapter-break"/>${html}`))
    .join("\n");
  return `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><style>${styles}\n${READER_CSS}</style></head><body>${chapters}</body></html>`;
}

const READER_CSS = `
body { margin: 0 auto; padding: 1.25rem; max-width: 44rem; font-family: Georgia, "Times New Roman", serif; line-height: 1.6; color: #1a1a1a; background: #fff; overflow-wrap: anywhere; }
img, svg { max-width: 100%; height: auto; }
.chapter-break { border: 0; border-top: 1px solid #ccc; margin: 2rem 0; }
`;

async function buildCbz(zip: ZipReader, urls: string[]): Promise<string[]> {
  const names = zip.names
    .filter((name) => IMAGE_EXTENSIONS.test(name) && !name.startsWith("__MACOSX/") && !(name.split("/").pop() ?? "").startsWith("."))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const pages: string[] = [];
  for (const name of names.slice(0, 400)) {
    const bytes = await zip.read(name);
    if (!bytes) continue;
    const url = URL.createObjectURL(blobFromBytes(bytes, mimeFor(name)));
    urls.push(url);
    pages.push(url);
  }
  return pages;
}

async function prepareBook(book: LibraryBook, fileUrl: string, urls: string[]): Promise<Reading> {
  const format = book.format.toLowerCase();
  if (format === "pdf") return { kind: "pdf", url: fileUrl };
  if (format === "txt") {
    const res = await fetch(fileUrl);
    if (!res.ok) throw new Error(`Could not load text file (HTTP ${res.status}).`);
    return { kind: "text", text: await res.text() };
  }
  if (format === "epub" || format === "cbz") {
    const res = await fetch(fileUrl);
    if (!res.ok) throw new Error(`Could not load book file (HTTP ${res.status}).`);
    const zip = await openZip(await res.arrayBuffer());
    if (format === "epub") return { kind: "epub", srcDoc: await buildEpub(zip, urls) };
    return { kind: "cbz", pages: await buildCbz(zip, urls) };
  }
  return {
    kind: "unsupported",
    message: `In-browser reading is not available for .${format} files. Use download to open it with your reader.`,
  };
}

export function BookReader({ client, bookId }: { client: Client; bookId: string }) {
  const [book, setBook] = useState<LibraryBook | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(0);

  useEffect(() => {
    let active = true;
    const urls: string[] = [];
    setLoading(true);
    setError(null);
    setReading(null);
    setBook(null);
    setPage(0);

    void (async () => {
      const listed = await client.fetchLibrary();
      if (!active) return;
      if (!listed.ok) {
        setError(listed.error.message);
        setLoading(false);
        return;
      }
      const found = listed.data.find((item) => item.id === bookId) ?? null;
      if (!found) {
        setBook(null);
        setLoading(false);
        return;
      }
      setBook(found);
      const fileUrl = `/api/library/${encodeURIComponent(found.id)}/file`;
      try {
        const next = await prepareBook(found, fileUrl, urls);
        if (active) setReading(next);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : String(err));
      }
      if (active) setLoading(false);
    })();

    return () => {
      active = false;
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [client, bookId]);

  if (loading) return <Busy />;
  if (error) {
    return (
      <div className="notice" role="alert">
        <ErrorMessage>{error}</ErrorMessage>
        <a className="inline-btn" href="/?source=books" data-nav="">
          Back to books
        </a>
      </div>
    );
  }
  if (!book) {
    return (
      <>
        <Empty>Book not found in your library.</Empty>
        <a className="inline-btn" href="/?source=books" data-nav="">
          Back to books
        </a>
      </>
    );
  }

  const downloadUrl = `/api/library/${encodeURIComponent(book.id)}/download`;

  function renderReading(current: Reading) {
    if (current.kind === "pdf") {
      return <iframe className="reader-frame" src={current.url} title={book?.title ?? "PDF"} />;
    }
    if (current.kind === "text") {
      return <pre className="reader-text">{current.text}</pre>;
    }
    if (current.kind === "epub") {
      return (
        <iframe
          className="reader-frame"
          srcDoc={current.srcDoc}
          sandbox=""
          title={book?.title ?? "EPUB"}
        />
      );
    }
    if (current.kind === "cbz") {
      if (current.pages.length === 0) {
        return <Empty>No readable images in this comic archive.</Empty>;
      }
      const safePage = Math.min(page, current.pages.length - 1);
      return (
        <div className="comic-reader">
          <div className="comic-controls">
            <button
              type="button"
              className="inline-btn"
              disabled={safePage <= 0}
              onClick={() => setPage(Math.max(0, safePage - 1))}
            >
              Previous
            </button>
            <span className="muted">
              Page {safePage + 1} / {current.pages.length}
            </span>
            <button
              type="button"
              className="inline-btn"
              disabled={safePage >= current.pages.length - 1}
              onClick={() => setPage(Math.min(current.pages.length - 1, safePage + 1))}
            >
              Next
            </button>
          </div>
          <img className="comic-page" src={current.pages[safePage]} alt={`Page ${safePage + 1}`} />
        </div>
      );
    }
    return (
      <div className="notice">
        <p>{current.message}</p>
      </div>
    );
  }

  return (
    <>
      <div className="detail-head">
        <div>
          <h1 className="detail-title">{book.title}</h1>
          <div className="result-meta">
            <span className="chip strong">{book.format}</span>
            {book.author ? <span>{book.author}</span> : null}
            {book.year ? <span>{book.year}</span> : null}
            <span>{formatBytes(book.size)}</span>
          </div>
        </div>
        <div className="row-actions">
          <a className="inline-btn" href="/?source=books" data-nav="">
            Back
          </a>
          <a className="inline-btn" href={downloadUrl} data-nav="">
            Download
          </a>
        </div>
      </div>

      {reading ? renderReading(reading) : <Busy>preparing reader…</Busy>}
    </>
  );
}
