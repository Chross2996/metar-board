// GET /api/chartfox/callback?code&state -> exchanges the code (PKCE) and stores the visitor's own tokens in cookies
import { cookies, exchange, tokenCookies, clearC } from "../../_lib/chartfox.js";
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url), c = cookies(request);
  let p = null; try { p = JSON.parse(c.cf_p || ""); } catch {}
  const back = p && /^\/[A-Za-z0-9_./?=&%-]*$/.test(p.b || "") ? p.b : "/charts.html";
  const fail = (why) => new Response(null, { status: 302, headers: { Location: back + (back.includes("?") ? "&" : "?") + "chartfox=" + why, "Cache-Control": "no-store" } });
  if (url.searchParams.get("error")) return fail("denied");
  if (!p || !url.searchParams.get("code") || url.searchParams.get("state") !== p.s) return fail("state");
  const t = await exchange(env, url, url.searchParams.get("code"), p.v);
  if (!t) return fail("token");
  const res = new Response(null, { status: 302, headers: { Location: back, "Cache-Control": "no-store" } });
  for (const s of tokenCookies(t)) res.headers.append("Set-Cookie", s);
  res.headers.append("Set-Cookie", clearC()[3]);
  return res;
}
