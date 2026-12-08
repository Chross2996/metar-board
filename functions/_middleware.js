// Protects the whole site with VATSIM Connect. Active as soon as SESSION_SECRET is set (before that the site stays public,
// so deploying this code cannot lock you out while you are still setting things up).
import { COOKIE, getCookie, verify, isAllowed } from "./_lib/auth.js";

const OPEN = new Set(["/api/login", "/api/callback", "/api/logout", "/denied.html", "/denied"]);

export async function onRequest(context) {
  const { request, env, next } = context;
  if (!env.SESSION_SECRET) return next();

  const url = new URL(request.url);
  const p = url.pathname;
  if (OPEN.has(p) || p.startsWith("/fonts/")) return next();

  const s = await verify(getCookie(request, COOKIE), env.SESSION_SECRET);
  if (s && isAllowed(env, s.cid)) {             // allow-list is checked on every request: removing a CID locks it out at once
    const res = await next();
    const out = new Response(res.body, res);
    out.headers.set("Cache-Control", "private, no-cache");
    return out;
  }
  if (p.startsWith("/api/")) {
    return new Response(JSON.stringify({ error: "login required" }), { status: 401, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }
  const to = new URL("/api/login", url.origin);
  to.searchParams.set("next", p + url.search);
  return Response.redirect(to.toString(), 302);
}
