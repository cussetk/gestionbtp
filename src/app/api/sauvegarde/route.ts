import { backupConfig, runDailyBackup } from "@/server/backup";

/** Appelé chaque nuit par le cron Vercel (vercel.json), avec le secret CRON_SECRET. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Non autorisé", { status: 401 });
  }
  const config = backupConfig();
  if (!config) {
    console.error("[sauvegarde] NEON_API_KEY ou NEON_PROJECT_ID manquant : aucune sauvegarde faite");
    return Response.json({ ok: false, reason: "non configurée" }, { status: 503 });
  }
  try {
    const result = await runDailyBackup(config);
    console.log("[sauvegarde]", JSON.stringify(result));
    return Response.json({ ok: true, ...result });
  } catch (e) {
    console.error("[sauvegarde] échec", e);
    return Response.json({ ok: false, reason: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
