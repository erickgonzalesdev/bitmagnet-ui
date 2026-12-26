function origin() {
  return (process.env.PANEL_API_ORIGIN || "http://127.0.0.1:8080").replace(/\/$/, "");
}

export async function proxy(request: Request): Promise<Response> {
  try {
    const incoming = new URL(request.url);
    const allowed = incoming.pathname === "/up" || incoming.pathname.startsWith("/api/");
    if (!allowed) return new Response("Not found", { status: 404 });
    const upstream = new URL(origin());
    upstream.pathname = incoming.pathname;
    upstream.search = incoming.search;
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.delete("connection");
    headers.delete("content-length");
    headers.delete("accept-encoding");
    const init: RequestInit = { method: request.method, headers, redirect: "manual" };
    if (request.method !== "GET" && request.method !== "HEAD") init.body = await request.arrayBuffer();
    const response = await fetch(upstream, init);
    const out = new Headers(response.headers);
    out.delete("content-encoding");
    out.delete("content-length");
    out.delete("transfer-encoding");
    return new Response(request.method === "HEAD" ? null : response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: out,
    });
  } catch {
    return Response.json({ error: "bitmagnet upstream is unreachable" }, { status: 502 });
  }
}
