import { getSessionContext } from "@/server/auth";
import { readSessionToken } from "@/lib/session";

/**
 * Réveil : appelé par le navigateur quand l'application revient au premier plan.
 * Démarre le serveur et, pour un utilisateur connecté, la base (mise en veille après 5 min
 * sans activité sur l'offre gratuite) pendant que l'utilisateur regarde encore son écran.
 * Sans session, la base n'est pas sollicitée (rien à réveiller pour un inconnu).
 */
export async function GET() {
  const token = await readSessionToken();
  if (token) await getSessionContext(token).catch(() => null);
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}
