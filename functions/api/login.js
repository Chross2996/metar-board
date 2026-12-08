// GET /api/login -> sends the browser to VATSIM Connect
import { STATE_COOKIE, cookieHeader, authBase, safeNext } from "../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  if (!env.VATSIM_CLIENT_ID || !env.SESSION_SECRET) return new Response("Login is not configured.", { status: 500 });
  const url = new URL(request.url);
  const state = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const next = safeNext(url.searchParams.get("next"));
  const auth = new URL(authBase(env) + "/oauth/authorize");
  auth.searchParams.set("client_id", env.VATSIM_CLIENT_ID);
  auth.searchParams.set("redirect_uri", url.origin + "/api/callback");
  auth.searchParams.set("response_type", "code");
  auth.searchParams.set("scope", "full_name");
  auth.searchParams.set("state", state);
  return new Response(null, {
    status: 302,
    headers: { Location: auth.toString(), "Set-Cookie": cookieHeader(STATE_COOKIE, state + "|" + next, 600, "/api"), "Cache-Control": "no-store" },
  });
}
