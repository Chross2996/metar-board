import { clearC } from "../../_lib/chartfox.js";
export async function onRequestGet({ request }) {
  const back = new URL(request.url).searchParams.get("back") || "/charts.html";
  const res = new Response(null, { status: 302, headers: { Location: /^\/[A-Za-z0-9_./?=&%-]*$/.test(back) ? back : "/charts.html", "Cache-Control": "no-store" } });
  for (const s of clearC()) res.headers.append("Set-Cookie", s);
  return res;
}
