export function normalizePath(path: string): string {
  if (!path || path === "/") return "/";
  const withLeading = path.startsWith("/") ? path : `/${path}`;
  const trimmed = withLeading.replace(/\/+$/, "");
  return trimmed || "/";
}

export function parentPath(path: string): string {
  const normalized = normalizePath(path);
  const parts = normalized.split("/").filter(Boolean);
  if (!parts.length) return "/";
  parts.pop();
  return parts.length ? `/${parts.join("/")}` : "/";
}

export function isPathWithin(path: string, root: string): boolean {
  const current = normalizePath(path);
  const base = normalizePath(root);
  return current === base || current.startsWith(`${base}/`);
}

export function pushPath(path: string): string {
  const next = normalizePath(path);
  if (typeof window !== "undefined" && window.location.pathname !== next) {
    window.history.pushState({}, "", next);
  }
  return next;
}
