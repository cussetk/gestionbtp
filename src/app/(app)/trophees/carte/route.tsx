import { ImageResponse } from "next/og";
import { getSessionContext } from "@/server/auth";
import { readSessionToken } from "@/lib/session";
import { orgTrophies } from "@/server/trophies";
import { TIER_COLORS, quarterLabel, trophyDef } from "@/lib/trophies";

/**
 * Carte de trophée à partager (image carrée 1080 px, format Instagram / WhatsApp).
 * Seul un trophée réellement obtenu par l'entreprise peut être dessiné.
 */
export async function GET(request: Request) {
  const token = await readSessionToken();
  const s = token ? await getSessionContext(token).catch(() => null) : null;
  if (!s || s.role !== "proprietaire") return new Response("Non autorisé", { status: 401 });
  const q = new URL(request.url).searchParams;
  const key = q.get("k") ?? "";
  const year = Number(q.get("y") ?? 0);
  const def = trophyDef(key);
  const owned = (await orgTrophies(s.orgId)).find((t) => t.key === key && t.year === year);
  if (!def || !owned) return new Response("Trophée introuvable", { status: 404 });
  const c = TIER_COLORS[def.tier];
  const when = def.kind === "ca" ? `Année ${year}` : year ? quarterLabel(year) : "";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#0c2433", color: "white", padding: 80, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", fontSize: 34, letterSpacing: 2, color: "#9cc7dc" }}>{s.orgName}</div>
        <div
          style={{
            marginTop: 50,
            width: 420,
            height: 420,
            borderRadius: 210,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: `linear-gradient(135deg, ${c.from}, ${c.to})`,
            boxShadow: "0 30px 80px rgba(0,0,0,0.45)",
            border: "14px solid rgba(255,255,255,0.25)",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", color: c.ink }}>
            <div style={{ display: "flex", fontSize: def.short.length > 8 ? 64 : 104, fontWeight: 800, textAlign: "center", lineHeight: 1.05 }}>{def.short}</div>
            <div style={{ display: "flex", marginTop: 10, fontSize: 30, fontWeight: 700 }}>{c.label}</div>
          </div>
        </div>
        <div style={{ display: "flex", marginTop: 56, fontSize: 56, fontWeight: 800, textAlign: "center" }}>{def.label}</div>
        <div style={{ display: "flex", marginTop: 14, fontSize: 32, color: "#b9d3e0" }}>{[def.kind === "ca" ? "avec ClimTerrain" : def.hint, when].filter(Boolean).join(" · ")}</div>
        <div style={{ display: "flex", position: "absolute", bottom: 50, fontSize: 28, color: "#7fa9bf" }}>ClimTerrain · le logiciel des climaticiens</div>
      </div>
    ),
    { width: 1080, height: 1080, headers: { "cache-control": "private, max-age=3600" } },
  );
}
