export function NotFound({ path, onNavigate }: { path: string; onNavigate: (href: string) => void }) {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Not found</h1>
          <p className="page-sub">No page matches this path.</p>
        </div>
      </div>
      <div className="notice">
        <p className="mono">{path}</p>
        <button type="button" className="inline-btn" onClick={() => onNavigate("/")}>
          Go to search
        </button>
      </div>
    </>
  );
}
