// GET /api/callback -> VATSIM Connect sends the user back here with ?code=...&state=...
import { COOKIE, STATE_COOKIE, SESSION_MS, sign, getCookie, cookieHeader, authBase, isAllowed, safeNext } from "../_lib/auth.js";

const go = (url, to, cookies = []) => {
  const h = new Headers({ Location: new URL(to, url.origin).toString(), "Cache-Control": "no-store" });
  for (const c of cookies) h.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers: h });
};
const clearState = cookieHeader(STATE_COOKIE, "", 0, "/api");

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  if (!env.VATSIM_CLIENT_ID || !env.VATSIM_CLIENT_SECRET || !env.SESSION_SECRET) return new Response("Login is not configured.", { status: 500 });

  const [state, next] = getCookie(request, STATE_COOKIE).split("|");
  const code = url.searchParams.get("code");
  if (!code || !state || state !== url.searchParams.get("state")) return go(url, "/denied.html?e=state", [clearState]);

  let cid = null, name = "";
  try {
    const tok = await fetch(authBase(env) + "/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code", client_id: env.VATSIM_CLIENT_ID, client_secret: env.VATSIM_CLIENT_SECRET,
        redirect_uri: url.origin + "/api/callback", code,
      }),
    });
    const tj = await tok.json();
    if (!tok.ok || !tj.access_token) throw new Error("token");
    const ur = await fetch(authBase(env) + "/api/user", { headers: { Authorization: "Bearer " + tj.access_token, Accept: "application/json" } });
    const uj = await ur.json();
    if (!ur.ok) throw new Error("user");
    const d = uj.data || uj;
    cid = d.cid ?? d.id ?? null;
    name = d.personal?.name_full || [d.personal?.name_first, d.personal?.name_last].filter(Boolean).join(" ") || "";
  } catch {
    return go(url, "/denied.html?e=login", [clearState]);
  }

  if (!cid || !isAllowed(env, cid)) return go(url, "/denied.html?e=cid", [clearState]);

  const token = await sign({ cid: String(cid), name: String(name).slice(0, 60), exp: Date.now() + SESSION_MS }, env.SESSION_SECRET);
  return go(url, safeNext(next), [cookieHeader(COOKIE, token, Math.floor(SESSION_MS / 1000)), clearState]);
}
