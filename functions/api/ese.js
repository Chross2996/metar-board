// Cloudflare Pages Function: GET /api/ese?u=<URL of a EuroScope .ese file on GitHub>
// Reads the [POSITIONS] section and returns only the _CTR and _APP callsigns, so the board can check who is online.
// Only GitHub hosts are fetched (raw.githubusercontent.com, or a github.com blob/raw link which is converted).
const J = (o, s = 200, extra = {}) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", ...extra } });
const MAX_BYTES = 8 * 1024 * 1024;

function toRaw(u) {
  let x; try { x = new URL(u); } catch { return null; }
  if (x.protocol !== "https:") return null;
  if (x.hostname === "raw.githubusercontent.com") return x.toString();
  if (x.hostname === "github.com") {
    const m = x.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
    if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
  }
  return null;
}

export function parsePositions(text) {
  const out = new Set(); let inPos = false;
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (t.startsWith("[")) { inPos = t.toUpperCase().startsWith("[POSITIONS]"); continue; }
    if (!inPos || !t || t[0] === ";") continue;
    const cs = t.split(":")[0].trim().toUpperCase();
    if (/^[A-Z0-9_]{3,20}$/.test(cs) && /_(CTR|APP)$/.test(cs)) out.add(cs);
  }
  return [...out];
}

export async function onRequestGet({ request }) {
  const u = new URL(request.url).searchParams.get("u") || "";
  const raw = toRaw(u.trim());
  if (!raw) return J({ ok: false, error: "Only GitHub links are supported (raw.githubusercontent.com or a github.com file link)." }, 400);
  const cache = caches.default;
  const key = new Request(new URL("/api/_ese?u=" + encodeURIComponent(raw), request.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    const r = await fetch(raw, { headers: { "User-Agent": "metar-board" }, cf: { cacheTtl: 600 } });
    if (!r.ok) return J({ ok: false, error: `GitHub answered ${r.status} (private repository or wrong link?)` }, 502);
    if (Number(r.headers.get("content-length") || 0) > MAX_BYTES) return J({ ok: false, error: "file too large" }, 413);
    const text = await r.text();
    if (text.length > MAX_BYTES) return J({ ok: false, error: "file too large" }, 413);
    const pos = parsePositions(text);
    if (!pos.length) return J({ ok: false, error: "No _CTR/_APP positions found in a [POSITIONS] section." }, 422);
    const res = J({ ok: true, pos }, 200, { "Cache-Control": "public, max-age=3600" });
    await cache.put(key, res.clone());
    return res;
  } catch (e) {
    return J({ ok: false, error: "fetch failed" }, 502);
  }
}
