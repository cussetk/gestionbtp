import { runDailyNotifications } from "@/server/notifications";
import { runDueAnnouncements } from "@/server/announcements";

/**
 * Tâche du soir, appelée plusieurs fois par jour par Vercel (vercel.json) avec CRON_SECRET :
 * chaque entreprise est traitée quand il est entre 16 h et 20 h chez elle (Antilles, Guyane,
 * métropole, océan Indien), une seule fois par jour.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Non autorisé", { status: 401 });
  }
  try {
    const announcements = await runDueAnnouncements();
    const result = { ...(await runDailyNotifications()), announcements };
    console.log("[notifications]", JSON.stringify(result));
    return Response.json({ ok: true, ...result });
  } catch (e) {
    console.error("[notifications] échec", e);
    return Response.json({ ok: false }, { status: 500 });
  }
}
