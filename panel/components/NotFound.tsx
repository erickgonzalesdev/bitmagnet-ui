export function NotFound({ path, onNavigate }: { path: string; onNavigate: (href: string) => void }) {
  return (
    <div className="notice">
      <p className="mono">{path}</p>
      <button type="button" className="inline-btn" onClick={() => onNavigate("/")}>
        Go to search
      </button>
    </div>
  );
}
