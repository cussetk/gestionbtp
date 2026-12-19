import { getSessionContext } from "@/server/auth";
import { after } from "next/server";
import { readSessionToken } from "@/lib/session";
import { runDueAnnouncements } from "@/server/announcements";

/**
 * Réveil : appelé par le navigateur quand l'application revient au premier plan.
 * Démarre le serveur et, pour un utilisateur connecté, la base (mise en veille après 5 min
 * sans activité sur l'offre gratuite) pendant que l'utilisateur regarde encore son écran.
 * Sans session, la base n'est pas sollicitée (rien à réveiller pour un inconnu).
 */
export async function GET() {
  const token = await readSessionToken();
  const session = token ? await getSessionContext(token).catch(() => null) : null;
  // Annonces programmées : parties dès la première visite après l'heure prévue.
  if (session) after(() => runDueAnnouncements(new Date(), { throttle: true }).then(() => undefined).catch(() => undefined));
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}
