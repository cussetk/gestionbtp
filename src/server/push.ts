/**
 * Notifications sur le téléphone (Web Push, norme des navigateurs) : l'envoi passe par le
 * service du téléphone (Apple, Google, Mozilla), sans prestataire ni frais.
 * Sans VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY, rien n'est envoyé (la cloche fonctionne quand même).
 */
import "server-only";
import webpush from "web-push";
import { eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { pushSubscriptions } from "@/db/schema";

export type PushPayload = { title: string; body?: string | null; url?: string | null; tag?: string; id?: string };
type Sender = (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string) => Promise<{ statusCode: number }>;

let testSender: Sender | null = null;
/** Tests : remplace l'envoi réel. */
export function setPushSenderForTests(s: Sender | null) {
  testSender = s;
}

export function vapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY?.trim() || null;
}

export function pushConfigured(): boolean {
  return !!testSender || !!(vapidPublicKey() && process.env.VAPID_PRIVATE_KEY);
}

let configured = false;
function sender(): Sender | null {
  if (testSender) return testSender;
  const pub = vapidPublicKey();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!pub || !priv) return null;
  if (!configured) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT?.trim() || `mailto:${process.env.MAIL_FROM ?? "contact@climterrain.fr"}`, pub, priv);
    configured = true;
  }
  return (sub, payload) => webpush.sendNotification(sub, payload, { TTL: 60 * 60 * 24, urgency: "normal" });
}

/**
 * Envoie à tous les appareils de ces personnes. Un appareil qui n'existe plus (désinstallé,
 * permission retirée) est oublié. Renvoie les personnes jointes sur au moins un appareil.
 */
export async function pushToUsers(userIds: string[], payload: PushPayload): Promise<Set<string>> {
  const send = sender();
  const reached = new Set<string>();
  if (!send || userIds.length === 0) return reached;
  const db = await getDb();
  const subs = await db.select().from(pushSubscriptions).where(inArray(pushSubscriptions.userId, [...new Set(userIds)]));
  const body = JSON.stringify(payload);
  const gone: string[] = [];
  await Promise.all(
    subs.map(async (s) => {
      try {
        await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body);
        reached.add(s.userId);
        await db.update(pushSubscriptions).set({ failures: 0, lastSuccessAt: new Date() }).where(eq(pushSubscriptions.id, s.id));
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) gone.push(s.id);
        else {
          console.error("[push] échec", status, (e as Error).message?.slice(0, 200));
          await db
            .update(pushSubscriptions)
            .set({ failures: sql`${pushSubscriptions.failures} + 1` })
            .where(eq(pushSubscriptions.id, s.id));
        }
      }
    }),
  );
  if (gone.length) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, gone));
  // Appareils en échec répété (plus de 10 envois ratés d'affilée) : retirés.
  await db.delete(pushSubscriptions).where(sql`${pushSubscriptions.failures} > 10`);
  return reached;
}
