import { getSessionContext } from "@/server/auth";
import { readSessionToken } from "@/lib/session";
import { unreadCount } from "@/server/notifications";

/** Nombre de notifications non lues (pastille de la cloche). */
export async function GET() {
  const token = await readSessionToken();
  const s = token ? await getSessionContext(token).catch(() => null) : null;
  if (!s) return Response.json({ n: 0 }, { status: 401, headers: { "cache-control": "no-store" } });
  return Response.json({ n: await unreadCount(s.userId, s.orgId) }, { headers: { "cache-control": "no-store" } });
}
