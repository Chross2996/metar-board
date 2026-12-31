// GET /api/chartfox/login?back=/charts.html -> sends the visitor to ChartFox to connect their own account
import { authorizeUrl, challenge, rand, pkceCookie } from "../../_lib/chartfox.js";
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const back = (url.searchParams.get("back") || "/charts.html");
  const safeBack = /^\/[A-Za-z0-9_./?=&%-]*$/.test(back) ? back : "/charts.html";
  const state = rand(16), verifier = rand(48);
  const res = new Response(null, { status: 302, headers: { Location: authorizeUrl(env, url, state, await challenge(verifier)), "Cache-Control": "no-store" } });
  res.headers.append("Set-Cookie", pkceCookie(JSON.stringify({ s: state, v: verifier, b: safeBack })));
  return res;
}
