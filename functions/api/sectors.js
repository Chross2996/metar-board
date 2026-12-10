// Cloudflare Pages Function: GET /api/sectors
// Sector outlines from the VATGlasses data set (Germany) as plain polylines for the WX map.
// Source: https://github.com/vatglasses-project/vatglasses-data (data/ed.json). Cached for a day.
const SRC = "https://raw.githubusercontent.com/vatglasses-project/vatglasses-data/main/data/ed.json";
const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", ...h } });

// "491000" = 49°10'00" ; "0115800" = 011°58'00"
const dms = (s) => { const n = s.length === 6 ? 2 : 3; return +s.slice(0, n) + (+s.slice(n, n + 2)) / 60 + (+s.slice(n + 2)) / 3600; };

export function toLines(data) {
  const seen = new Set(), lines = [];
  for (const a of data.airspace || []) for (const s of a.sectors || []) {
    const pts = [];
    for (const p of s.points || []) {
      if (!Array.isArray(p) || !/^\d{6}$/.test(p[0]) || !/^\d{7}$/.test(p[1])) continue;
      const q = [Math.round(dms(p[0]) * 1e4) / 1e4, Math.round(dms(p[1]) * 1e4) / 1e4];
      const last = pts[pts.length - 1];
      if (!last || last[0] !== q[0] || last[1] !== q[1]) pts.push(q);        // the data repeats every point twice
    }
    if (pts.length < 3) continue;
    const key = pts.map((q) => q.join(",")).join(";");
    if (seen.has(key)) continue;                                              // same outline at another altitude band
    seen.add(key); lines.push(pts);
  }
  return lines;
}

export function toAirports(data) {
  const out = [];
  for (const [icao, a] of Object.entries(data.airports || {})) {
    const c = a && a.coord;
    if (!Array.isArray(c) || !isFinite(c[0]) || !isFinite(c[1])) continue;
    if (!Array.isArray(a.topdown) || !a.topdown.length) continue;               // only airports with a top-down definition
    out.push([icao, Math.round(c[0] * 1e4) / 1e4, Math.round(c[1] * 1e4) / 1e4, a.callsign || ""]);
  }
  return out;
}

export async function onRequestGet({ request }) {
  const cache = caches.default;
  const key = new Request(new URL("/api/_sectors2", request.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    const r = await fetch(SRC, { headers: { "User-Agent": "metar-board" }, cf: { cacheTtl: 3600 } });
    if (!r.ok) return J({ ok: false, error: `source answered ${r.status}` }, 502);
    const data = await r.json();
    const lines = toLines(data), airports = toAirports(data);
    if (!lines.length) return J({ ok: false, error: "no sectors found" }, 502);
    const res = J({ ok: true, lines, airports }, 200, { "Cache-Control": "public, max-age=86400" });
    await cache.put(key, res.clone());
    return res;
  } catch (e) {
    return J({ ok: false, error: "fetch failed" }, 502);
  }
}
