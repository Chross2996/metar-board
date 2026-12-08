// Shared helpers for the VATSIM Connect login: signed session cookie + CID allow-list.
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const hmacKey = (secret) => crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

export const COOKIE = "mb_session";
export const STATE_COOKIE = "mb_state";
export const SESSION_MS = 7 * 24 * 3600 * 1000;

export async function sign(obj, secret) {
  const body = b64u(enc.encode(JSON.stringify(obj)));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(body));
  return body + "." + b64u(sig);
}

export async function verify(token, secret) {
  if (!token || !secret) return null;
  const [body, sig] = String(token).split(".");
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), unb64u(sig), enc.encode(body));
    if (!ok) return null;
    const o = JSON.parse(new TextDecoder().decode(unb64u(body)));
    if (!o || typeof o.exp !== "number" || o.exp < Date.now()) return null;
    return o;
  } catch { return null; }
}

export function getCookie(request, name) {
  const m = (request.headers.get("Cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : "";
}

export const cookieHeader = (name, value, maxAgeSec, path = "/") =>
  `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=Lax`;

// ALLOWED_CIDS = "1234567, 7654321". Empty list = nobody (fails closed).
export function isAllowed(env, cid) {
  const list = String(env.ALLOWED_CIDS || "").split(/[\s,;]+/).filter((x) => /^\d+$/.test(x));
  return list.includes(String(cid));
}

export const authBase = (env) => String(env.VATSIM_AUTH_BASE || "https://auth.vatsim.net").replace(/\/+$/, "");

// only same-site relative paths after login
export function safeNext(n) {
  n = String(n || "/");
  return /^\/(?![\/\\])[\w\-./?=&%]*$/.test(n) ? n : "/";
}
