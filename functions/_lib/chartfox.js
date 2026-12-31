// ChartFox OAuth (authorization code + PKCE, public client) — every visitor connects their own ChartFox account.
// Tokens live only in the visitor's own httpOnly cookies; nothing is stored on the server.
export const API = "https://api.chartfox.org";
export const CLIENT_ID = "01a2cd74-ce5e-77a9-998d-e973e99eba48";
export const SCOPE = "airports:view charts:index charts:view charts:files";
const A = (env) => env.CHARTFOX_AUTH_URL || "https://api.chartfox.org/oauth/authorize";
const T = (env) => env.CHARTFOX_TOKEN_URL || "https://api.chartfox.org/oauth/token";
export const clientId = (env) => env.CHARTFOX_CLIENT_ID || CLIENT_ID;
export const redirectUri = (url) => url.origin + "/api/chartfox/callback";

export function cookies(request) {
  const o = {};
  for (const p of (request.headers.get("Cookie") || "").split(/;\s*/)) { const i = p.indexOf("="); if (i > 0) o[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1)); }
  return o;
}
const setC = (n, v, max) => `${n}=${encodeURIComponent(v)}; Path=/api/chartfox; HttpOnly; Secure; SameSite=Lax; Max-Age=${max}`;
export const clearC = () => ["cf_a", "cf_r", "cf_e", "cf_p"].map((n) => setC(n, "", 0));
export function tokenCookies(t) {
  const out = [setC("cf_a", t.access_token, 60 * 60 * 24 * 30), setC("cf_e", String(Math.floor(Date.now() / 1000) + (t.expires_in || 3600)), 60 * 60 * 24 * 30)];
  if (t.refresh_token) out.push(setC("cf_r", t.refresh_token, 60 * 60 * 24 * 90));
  return out;
}
export const pkceCookie = (v) => setC("cf_p", v, 600);

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const rand = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
export const challenge = async (v) => b64u(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)));

export function authorizeUrl(env, url, state, ch) {
  const u = new URL(A(env));
  u.search = new URLSearchParams({ response_type: "code", client_id: clientId(env), redirect_uri: redirectUri(url), scope: SCOPE, state, code_challenge: ch, code_challenge_method: "S256" }).toString();
  return u.toString();
}
async function tokenPost(env, body) {
  const r = await fetch(T(env), { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ client_id: clientId(env), ...body }) });
  if (!r.ok) return null;
  const j = await r.json();
  return j.access_token ? j : null;
}
export const exchange = (env, url, code, verifier) => tokenPost(env, { grant_type: "authorization_code", code, redirect_uri: redirectUri(url), code_verifier: verifier });
export const refresh = (env, rt) => tokenPost(env, { grant_type: "refresh_token", refresh_token: rt });

// -> { token, set:[Set-Cookie...] } or null when the visitor has not connected (or the connection was revoked)
export async function getToken(request, env, force = false) {
  const c = cookies(request);
  const fresh = c.cf_a && Number(c.cf_e || 0) > Date.now() / 1000 + 30;
  if (fresh && !force) return { token: c.cf_a, set: [] };
  if (!c.cf_r) return null;
  const t = await refresh(env, c.cf_r);
  if (!t) return null;
  if (!t.refresh_token) t.refresh_token = c.cf_r;
  return { token: t.access_token, set: tokenCookies(t) };
}
