// POST /api/login (form: password, next) -> sets the session cookie
import { COOKIE, SESSION_MS, makeSession, passwordOk, cookieHeader, safeNext } from "../_lib/auth.js";

const MAX_TRIES = 8, WINDOW_S = 900;   // per IP and data center, 15 minutes

const go = (url, to, extra = {}) => new Response(null, { status: 303, headers: { Location: new URL(to, url.origin).toString(), "Cache-Control": "no-store", ...extra } });

export async function onRequestPost({ request, env }) {
  const url = new URL(request.url);
  if (!env.SITE_PASSWORD || !env.SESSION_SECRET) return new Response("Login is not configured.", { status: 500 });

  let form; try { form = await request.formData(); } catch { return go(url, "/login.html?e=bad"); }
  const next = safeNext(form.get("next"));
  const back = (e) => go(url, "/login.html?e=" + e + (next !== "/" ? "&next=" + encodeURIComponent(next) : ""));

  // simple brute-force brake (Cache API counter)
  const cache = caches.default;
  const ip = request.headers.get("CF-Connecting-IP") || "x";
  const key = new Request(new URL("/api/_rl/" + encodeURIComponent(ip), url).toString());
  const hit = await cache.match(key);
  const tries = hit ? Number(await hit.text()) || 0 : 0;
  if (tries >= MAX_TRIES) return back("wait");

  if (!(await passwordOk(env, form.get("password") || ""))) {
    await cache.put(key, new Response(String(tries + 1), { headers: { "Cache-Control": `public, max-age=${WINDOW_S}` } }));
    await new Promise((r) => setTimeout(r, 700));
    return back("bad");
  }
  await cache.delete(key);
  return go(url, next, { "Set-Cookie": cookieHeader(COOKIE, await makeSession(env), Math.floor(SESSION_MS / 1000)) });
}
