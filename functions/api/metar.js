// Cloudflare Pages Function: GET /api/metar?ids=EDDH,EDDM,...
// Same approach as ATCISS: ONE bulk download of aviationweather.gov's metars.cache.csv.gz (all stations),
// refreshed at most once per 60 s, kept in the Cache API; visitors only ever read that stored copy.
// Only the German ED/ET stations are kept (small, cheap to read). Any other airport falls back to the
// per-airport AWC API, cached for 30 s. If anything fails the board falls back to VATSIM itself.
const BULK = "https://aviationweather.gov/data/cache/metars.cache.csv.gz";
const API = "https://aviationweather.gov/api/data/metar";
const UA = { "User-Agent": "metar-board/1.0" };
const TTL = 60;
const ICAO = /^[A-Z0-9]{4}$/;
const DE = /^E[DT]/;

let inflight = null;   // share one refresh between simultaneous requests in this isolate

// "072320Z AUTO ..." / "METAR EDDH 072320Z ..." / "SPECI EDDH ..." -> {rawOb:"METAR EDDH 072320Z ...", altim}
function norm(id, raw) {
  let body = String(raw || "").replace(/["\r]/g, "").trim();
  const type = /^SPECI\s/i.test(body) ? "SPECI" : "METAR";
  body = body.replace(/^(METAR|SPECI)\s+/i, "").replace(new RegExp("^" + id + "\\s+", "i"), "");
  if (!body) return null;
  let altim = null;
  const q = body.match(/\bQ(\d{4})\b/), a = body.match(/\bA(\d{4})\b/);
  if (q) altim = Number(q[1]); else if (a) altim = Math.round(Number(a[1]) / 100 * 33.8639);
  return { icaoId: id, rawOb: `${type} ${id} ${body}`, altim };
}

async function refreshBulk(cache, key) {
  const up = await fetch(BULK, { headers: UA, cf: { cacheTtl: 30, cacheEverything: true } });
  if (!up.ok || !up.body) throw new Error("bulk " + up.status);
  const text = await new Response(up.body.pipeThrough(new DecompressionStream("gzip"))).text();
  const out = {};
  for (const line of text.split("\n")) {
    const c = line.split(",");                       // METAR text has no commas; columns: raw_text,station_id,observation_time,...
    const id = c[1];
    if (!id || id.length !== 4 || !DE.test(id)) continue;
    const m = norm(id, c[0]);
    if (m && (!out[id] || String(c[2]) > out[id].t)) out[id] = { ...m, t: String(c[2]) };
  }
  if (!Object.keys(out).length) throw new Error("bulk empty");
  const res = new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${TTL}` } });
  await cache.put(key, res.clone());
  return out;
}

async function germanStations(cache, key, ctx) {
  const hit = await cache.match(key);
  if (hit) return hit.json();
  if (!inflight) inflight = refreshBulk(cache, key).finally(() => { inflight = null; });
  return inflight;
}

async function viaApi(cache, ids, url, ctx) {
  const key = new Request(new URL("/api/_metar_api?ids=" + ids.join(","), url).toString());
  const hit = await cache.match(key);
  if (hit) return hit.json();
  const up = await fetch(`${API}?ids=${ids.join(",")}&format=json`, { headers: UA, cf: { cacheTtl: 30, cacheEverything: true } });
  let out = [];
  if (up.status !== 204) {
    if (!up.ok) throw new Error("api " + up.status);
    const j = JSON.parse((await up.text()).slice(0, 1000000));
    if (!Array.isArray(j)) throw new Error("api shape");
    out = j.filter((m) => m && m.icaoId && m.rawOb).map((m) => ({ icaoId: m.icaoId, rawOb: m.rawOb, altim: m.altim ?? null }));
  }
  ctx.waitUntil(cache.put(key, new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=30" } })));
  return out;
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const ids = [...new Set((url.searchParams.get("ids") || "").toUpperCase().split(",").map((x) => x.trim()).filter((x) => ICAO.test(x)))].sort();
  if (!ids.length || ids.length > 60) return new Response("bad ids", { status: 400, headers: { "Cache-Control": "no-store" } });

  const cache = caches.default;
  const bulkKey = new Request(new URL("/api/_metar_de", url).toString());
  const de = ids.filter((x) => DE.test(x)), other = ids.filter((x) => !DE.test(x));
  try {
    const out = [];
    if (de.length) {
      const map = await germanStations(cache, bulkKey, context);
      for (const id of de) if (map[id]) out.push({ icaoId: id, rawOb: map[id].rawOb, altim: map[id].altim });
    }
    if (other.length) out.push(...(await viaApi(cache, other, url, context)));
    return new Response(JSON.stringify(out), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  } catch (e) {
    return new Response("upstream error: " + String(e && e.message || e), { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
