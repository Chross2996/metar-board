// Password protection for the whole site. Active as soon as SITE_PASSWORD is set (before that the site stays public,
// so deploying this code cannot lock you out while you are still setting things up).
import { COOKIE, getCookie, sessionOk } from "./_lib/auth.js";

const OPEN = new Set(["/api/login", "/api/logout", "/login.html", "/login"]);

export async function onRequest(context) {
  const { request, env, next } = context;
  if (!env.SITE_PASSWORD) return next();

  const url = new URL(request.url);
  const p = url.pathname;
  if (OPEN.has(p) || p.startsWith("/fonts/")) return next();

  if (env.SESSION_SECRET && (await sessionOk(env, getCookie(request, COOKIE)))) {
    const res = await next();
    const out = new Response(res.body, res);
    out.headers.set("Cache-Control", "private, no-cache");
    return out;
  }
  if (p.startsWith("/api/")) {
    return new Response(JSON.stringify({ error: "login required" }), { status: 401, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }
  const to = new URL("/login.html", url.origin);
  to.searchParams.set("next", p + url.search);
  return Response.redirect(to.toString(), 302);
}
