import { redirect } from "next/navigation";
import { getSessionContext } from "@/server/auth";
import { readSessionToken } from "@/lib/session";
import { openNotification } from "@/server/notifications";

/** Ouverture d'une notification (cloche, téléphone, e-mail) : marquée lue, puis la bonne page. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = await readSessionToken();
  const s = token ? await getSessionContext(token).catch(() => null) : null;
  if (!s) redirect("/connexion");
  const url = await openNotification(s.userId, id);
  redirect(url && url.startsWith("/") && !url.startsWith("//") ? url : "/notifications");
}
