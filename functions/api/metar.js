// Cloudflare Pages Function: GET /api/metar?ids=EDDH,EDDM,...
// Same METAR source as ATCISS (aviationweather.gov). Cached for 30 s per airport list (Cache API),
// so the upstream is hit at most about twice a minute per list however many people have the board open.
const UPSTREAM = "https://aviationweather.gov/api/data/metar";
const TTL = 30;
const ICAO = /^[A-Z0-9]{4}$/;

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const ids = [...new Set((url.searchParams.get("ids") || "").toUpperCase().split(",").map((x) => x.trim()).filter((x) => ICAO.test(x)))].sort();
  if (!ids.length || ids.length > 60) return new Response("bad ids", { status: 400, headers: { "Cache-Control": "no-store" } });

  const cache = caches.default;
  const key = new Request(new URL("/api/metar?ids=" + ids.join(","), url).toString());
  let res = await cache.match(key);
  if (res) return res;

  let up;
  try {
    up = await fetch(`${UPSTREAM}?ids=${ids.join(",")}&format=json`, {
      headers: { "User-Agent": "metar-board/1.0", "Accept": "application/json" },
      cf: { cacheTtl: TTL, cacheEverything: true },
    });
  } catch (e) {
    return new Response("upstream unreachable", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  if (up.status === 204) { // no station found: valid, empty answer
    res = new Response("[]", { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${TTL}` } });
    context.waitUntil(cache.put(key, res.clone()));
    return res;
  }
  if (!up.ok) return new Response("upstream " + up.status, { status: 502, headers: { "Cache-Control": "no-store" } });

  let out;
  try {
    const j = JSON.parse((await up.text()).slice(0, 1000000));
    if (!Array.isArray(j)) throw 0;
    out = j.filter((m) => m && m.icaoId && m.rawOb).map((m) => ({ icaoId: m.icaoId, rawOb: m.rawOb, altim: m.altim ?? null, reportTime: m.reportTime ?? null }));
  } catch {
    return new Response("upstream not JSON", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  res = new Response(JSON.stringify(out), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${TTL}` },
  });
  context.waitUntil(cache.put(key, res.clone()));
  return res;
}
