// Cloudflare Pages Function: GET /api/tra
// The TopSky TRA feed has no CORS headers, so the browser cannot read it directly.
// This fetches it once and caches it for 45 s (Cache API works in Pages Functions), so the feed
// is hit at most about once per 45 s however many people have the board open.
const UPSTREAM = "https://lara-backend.lusep.fi/topsky/edxx.txt";
const TTL = 45;

export async function onRequestGet(context) {
  const cache = caches.default;
  const key = new Request(new URL("/api/tra", context.request.url).toString());

  let res = await cache.match(key);
  if (res) return res;

  let up;
  try {
    up = await fetch(UPSTREAM, {
      headers: { "User-Agent": "metar-board (https://metar-board.pages.dev)" },
      cf: { cacheTtl: TTL, cacheEverything: true },
    });
  } catch (e) {
    return new Response("upstream unreachable", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  if (!up.ok) return new Response("upstream " + up.status, { status: 502, headers: { "Cache-Control": "no-store" } });

  const body = (await up.text()).slice(0, 200000);
  res = new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": `public, max-age=${TTL}` },
  });
  context.waitUntil(cache.put(key, res.clone()));
  return res;
}
