export function NotFound({ path, onNavigate }: { path: string; onNavigate: (href: string) => void }) {
  return (
    <div className="notice">
      <p>not found: {path}</p>
      <button type="button" className="inline-btn" onClick={() => onNavigate("/")}>
        go to search
      </button>
    </div>
  );
}
