// Cloudflare Pages Function: GET /api/notam?loc=EDDH,EDHL
// Same NOTAM source as ATCISS (notams.blip-radar.org). Returns only the critical ones
// (runway closed, aerodrome closed, ILS/LOC/GP/DME unserviceable), cached 10 min per airport set.
const SRC = "https://notams.blip-radar.org/api/query?loc=";
const TTL = 600;
const J = (o, s = 200, extra = {}) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", ...extra } });

function category(n) {
  const q = String(n.selectionCode || "").toUpperCase(), t = String(n.text || "").toUpperCase().replace(/\s+/g, " ");
  if (/\bTWY\b|\bTAXIWAY\b|\bAPRON\b|\bTHR\b.*\bDISPLACED\b/.test(t) && !/\bRWY\b.*\bCLSD\b/.test(t) && !/^QMR/.test(q)) return null;
  if (/^QFA.C$/.test(q) || /\b(AD|AERODROME|AIRPORT)\b[^.]{0,20}\b(CLSD|CLOSED)\b/.test(t)) return "AD";
  if (/^QMR.C$/.test(q) || /\bRWY\s*\d{2}[LRC]?(\s*\/\s*\d{2}[LRC]?)?\s+(CLSD|CLOSED)\b/.test(t)) return "RWY";
  if (/^QI[A-Z](AS|AU|AK|XX)$/.test(q) || /^QN[A-Z](AS|AU)$/.test(q) && /\bDME\b/.test(t) ||
      /\b(ILS|LOC|LLZ|GP|GS|GLIDE ?PATH|LOCALIZER)\b[^.]{0,60}\b(U\/S|UNSERVICEABLE|NOT AVBL|UNAVBL|OUT OF SERVICE)\b/.test(t)) return "ILS";
  return null;
}

export async function onRequestGet({ request }) {
  const u = new URL(request.url);
  const ids = [...new Set((u.searchParams.get("loc") || "").toUpperCase().split(",").filter((s) => /^[A-Z0-9]{4}$/.test(s)))].sort().slice(0, 40);
  if (!ids.length) return J({ ok: false, error: "no airports" }, 400);
  const cache = caches.default;
  const key = new Request(new URL("/api/_notam_" + ids.join("-"), request.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    const r = await fetch(SRC + ids.join(","), { headers: { Accept: "application/json" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const src = await r.json();
    if (!Array.isArray(src)) throw new Error("bad feed");
    const now = Date.now(), out = [];
    for (const n of src) {
      if (n.canceled || n.type === "C" || n.supersededBy) continue;
      const end = n.effectiveEnd ? Date.parse(n.effectiveEnd) : null;
      if (end && end < now) continue;
      const cat = category(n); if (!cat) continue;
      for (const loc of n.locations || []) if (ids.includes(loc))
        out.push({ id: n.id, loc, cat, text: String(n.text || "").replace(/\s+/g, " ").trim().slice(0, 300), start: Date.parse(n.effectiveStart), end, schedule: n.schedule || null });
    }
    const res = J({ ok: true, at: now, notams: out }, 200, { "Cache-Control": `public, max-age=${TTL}` });
    await cache.put(key, res.clone());
    return res;
  } catch (e) {
    return J({ ok: false, error: "source unavailable" }, 502);
  }
}
