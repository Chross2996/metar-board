// Cloudflare Pages Function: GET /api/edrd
// Proxies the ATCISS TopSky area feed (JSON) and caches it for 60 s, so the upstream is hit
// at most about once a minute however many people have the board open.
const UPSTREAM = "https://atciss.vatsim-germany.org/api/areas/topsky";
const TTL = 60;

export async function onRequestGet(context) {
  const cache = caches.default;
  const key = new Request(new URL("/api/edrd", context.request.url).toString());

  let res = await cache.match(key);
  if (res) return res;

  let up;
  try {
    up = await fetch(UPSTREAM, {
      headers: { "User-Agent": "metar-board (https://metar-board.pages.dev)", "Accept": "application/json" },
      cf: { cacheTtl: TTL, cacheEverything: true },
    });
  } catch (e) {
    return new Response("upstream unreachable", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  if (!up.ok) return new Response("upstream " + up.status, { status: 502, headers: { "Cache-Control": "no-store" } });

  const body = (await up.text()).slice(0, 500000);
  try { const j = JSON.parse(body); if (!j || !Array.isArray(j.areas)) throw 0; }
  catch { return new Response("upstream not JSON: " + up.status + " " + (up.headers.get("content-type")||"") + " :: " + body.slice(0, 300), { status: 502, headers: { "Cache-Control": "no-store" } }); }

  res = new Response(body, {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${TTL}` },
  });
  context.waitUntil(cache.put(key, res.clone()));
  return res;
}
