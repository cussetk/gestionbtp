import { runDueAnnouncements } from "@/server/announcements";
import { runOnboardingMails } from "@/server/onboarding";

/**
 * Appelé chaque jour par le cron Vercel (vercel.json), avec le secret CRON_SECRET :
 * envoie au plus un e-mail d'accompagnement par entreprise en essai.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Non autorisé", { status: 401 });
  }
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const appUrl = process.env.APP_URL || (prod ? `https://${prod}` : new URL(request.url).origin);
  try {
    const result = { ...(await runOnboardingMails({ appUrl })), annonces: await runDueAnnouncements() };
    console.log("[accompagnement]", JSON.stringify(result));
    return Response.json({ ok: true, ...result });
  } catch (e) {
    console.error("[accompagnement] échec", e);
    return Response.json({ ok: false }, { status: 500 });
  }
}
