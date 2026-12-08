// GET /api/logout -> clears the session
import { COOKIE, cookieHeader } from "../_lib/auth.js";

export async function onRequestGet({ request }) {
  return new Response(null, {
    status: 302,
    headers: { Location: new URL("/denied.html?e=out", request.url).toString(), "Set-Cookie": cookieHeader(COOKIE, "", 0), "Cache-Control": "no-store" },
  });
}
