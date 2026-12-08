// Shared helpers for the password login: signed session cookie bound to the current password.
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const hmacKey = (secret) => crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

export const COOKIE = "mb_session";
export const SESSION_MS = 30 * 24 * 3600 * 1000;

const hmac = async (secret, text) => b64u(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(text)));

// stamp that changes when the password changes (keyed with SESSION_SECRET, so a stolen cookie reveals nothing about the password)
export const passStamp = async (env) => (await hmac(env.SESSION_SECRET, "pw:" + env.SITE_PASSWORD)).slice(0, 22);

// compare without leaking where the strings differ
export async function passwordOk(env, given) {
  const [a, b] = await Promise.all([hmac(env.SESSION_SECRET, "cmp:" + String(given)), hmac(env.SESSION_SECRET, "cmp:" + env.SITE_PASSWORD)]);
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

export async function makeSession(env) {
  const body = b64u(enc.encode(JSON.stringify({ exp: Date.now() + SESSION_MS, pv: await passStamp(env) })));
  return body + "." + (await hmac(env.SESSION_SECRET, body));
}

export async function sessionOk(env, token) {
  if (!token) return false;
  const [body, sig] = String(token).split(".");
  if (!body || !sig) return false;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(env.SESSION_SECRET), unb64u(sig), enc.encode(body));
    if (!ok) return false;
    const o = JSON.parse(new TextDecoder().decode(unb64u(body)));
    return !!o && typeof o.exp === "number" && o.exp > Date.now() && o.pv === (await passStamp(env));   // changing the password logs everyone out
  } catch { return false; }
}

export function getCookie(request, name) {
  const m = (request.headers.get("Cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : "";
}

export const cookieHeader = (name, value, maxAgeSec) =>
  `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=Lax`;

// only same-site relative paths after login
export function safeNext(n) {
  n = String(n || "/");
  return /^\/(?![\/\\])[\w\-./?=&%]*$/.test(n) ? n : "/";
}
