// Cloudflare Pages Function: GET /api/tra
// vLARA reservations (JSON) have no CORS headers, so the browser cannot read them directly.
// This fetches them once and caches for 45 s (Cache API works in Pages Functions), so the feed
// is hit at most about once per 45 s however many people have the board open.
const UPSTREAM = "https://lara-backend.lusep.fi/data/reservations/edxx.json";
const TTL = 45;

export async function onRequestGet(context) {
  const cache = caches.default;
  const key = new Request(new URL("/api/tra", context.request.url).toString());

  let res = await cache.match(key);
  if (res) return res;

  let up;
  try {
    up = await fetch(UPSTREAM, {
      headers: { "User-Agent": "metar-board/1.0", "Accept": "application/json" },
      cf: { cacheTtl: TTL, cacheEverything: true },
    });
  } catch (e) {
    return new Response("upstream unreachable", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  if (!up.ok) return new Response("upstream " + up.status, { status: 502, headers: { "Cache-Control": "no-store" } });

  // keep only what the board needs (the feed also carries area polygons)
  let out;
  try {
    const j = JSON.parse((await up.text()).slice(0, 2000000));
    if (!Array.isArray(j)) throw 0;
    out = j.map((r) => ({
      start: r.start, end: r.end, status: r.status,
      areas: (Array.isArray(r.areas) ? r.areas : []).map((a) => ({ area_id: a.area_id, lower: a.lower, upper: a.upper })),
    }));
  } catch {
    return new Response("upstream not JSON", { status: 502, headers: { "Cache-Control": "no-store" } });
  }

  res = new Response(JSON.stringify(out), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${TTL}` },
  });
  context.waitUntil(cache.put(key, res.clone()));
  return res;
}
