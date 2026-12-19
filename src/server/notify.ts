/**
 * Alertes e-mail au gestionnaire : nouvelle demande d'essai, demande d'abonnement.
 * Appelées après la réponse (next/server `after`) pour ne pas ralentir l'utilisateur.
 */
import "server-only";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { adminEvents, organizations } from "@/db/schema";
import { formatIsoDate } from "@/lib/dates";
import { euros, planByKey, yearlyCents, type BillingCycle } from "@/lib/offer";
import { adminRecipients, sendMail, simpleMail } from "./mail";
import { notifyAdmins, safely } from "./notifications";

const TZ_LABELS: Record<string, string> = {
  "Europe/Paris": "Métropole",
  "America/Guadeloupe": "Guadeloupe",
  "America/Martinique": "Martinique",
  "America/Cayenne": "Guyane",
  "Indian/Reunion": "La Réunion",
  "Indian/Mayotte": "Mayotte",
};

async function orgOwner(orgId: string) {
  const db = await getDb();
  const rows = (await db.execute(sql`
    select o.name, o.timezone, o.trial_ends_on, u.id as user_id, u.full_name, u.email, u.phone
    from organizations o
    join memberships m on m.org_id = o.id and m.role = 'proprietaire'
    join users u on u.id = m.user_id
    where o.id = ${orgId}
    order by m.created_at limit 1`)) as unknown as {
    rows: { name: string; timezone: string; trial_ends_on: string | null; user_id: string; full_name: string; email: string; phone: string | null }[];
  };
  return rows.rows[0] ?? null;
}

async function toAdmins(subject: string, html: string, replyTo: { email: string; name: string }) {
  const to = adminRecipients();
  if (to.length === 0) console.warn("[mail] aucun destinataire (ADMIN_NOTIFY_EMAIL)");
  await Promise.all(to.map((email) => sendMail({ to: email, subject, html, replyTo })));
}

export async function notifyNewSignup(orgId: string, origin: string) {
  const o = await orgOwner(orgId);
  if (!o) return;
  const html = simpleMail({
    title: `Nouvelle demande d'essai : ${o.name}`,
    intro: "Un climaticien vient de créer son espace. Il attend votre validation pour démarrer ses 14 jours d'essai.",
    rows: [
      ["Entreprise", o.name],
      ["Contact", o.full_name],
      ["Téléphone", o.phone],
      ["E-mail", o.email],
      ["Zone", TZ_LABELS[o.timezone] ?? o.timezone],
    ],
    button: { label: "Voir et valider la demande", href: `${origin}/admin/${orgId}` },
  });
  await toAdmins(`Nouvelle demande d'essai : ${o.name}`, html, { email: o.email, name: o.full_name });
  await safely(() =>
    notifyAdmins({
      type: "admin_inscription",
      exclude: o.user_id,
      title: `Nouvelle demande d'essai : ${o.name}`,
      body: [o.full_name, o.phone, TZ_LABELS[o.timezone] ?? o.timezone].filter(Boolean).join(" · "),
      url: `/admin/${orgId}`,
      dedupeKey: `inscription:${orgId}`,
    }),
  );
}

/** « Je veux continuer » : enregistré une fois (date), journalisé à chaque clic. */
/** Formule souhaitée, lisible (« Pro, annuel, 4 utilisateurs »). */
export function describeChoice(c: SubscriptionChoice): string {
  const plan = planByKey(c.plan);
  if (!plan) return "";
  const price = c.billing === "annuel" ? `${euros(yearlyCents(plan))} € HT par an` : `${euros(plan.monthlyCents)} € HT par mois`;
  return `${plan.name}, ${c.billing} (${price}), ${c.users} utilisateur${c.users > 1 ? "s" : ""}`;
}

export type SubscriptionChoice = { plan: string; billing: BillingCycle; users: number };

export async function requestSubscription(orgId: string, userName: string, choice?: SubscriptionChoice): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx
      .update(organizations)
      .set({ subscribeRequestedAt: sql`coalesce(${organizations.subscribeRequestedAt}, now())` })
      .where(eq(organizations.id, orgId));
    await tx.insert(adminEvents).values({ orgId, adminUserId: null, action: "demande d'abonnement", detail: [`par ${userName}`, choice ? describeChoice(choice) : null].filter(Boolean).join(" : ") });
  });
}

export async function notifySubscriptionRequest(orgId: string, userName: string, origin: string, choice?: SubscriptionChoice): Promise<void> {
  const o = await orgOwner(orgId);
  if (!o) return;
  const html = simpleMail({
    title: `${o.name} veut continuer avec ClimTerrain`,
    intro: `${userName} a cliqué sur « Je veux continuer après l'essai ». Rappelez-le pour convenir de l'abonnement.`,
    rows: [
      ["Entreprise", o.name],
      ["Contact", o.full_name],
      ["Téléphone", o.phone],
      ["E-mail", o.email],
      ["Formule souhaitée", choice ? describeChoice(choice) : null],
      ["Fin d'essai", o.trial_ends_on ? formatIsoDate(o.trial_ends_on, "long") : null],
    ],
    button: { label: "Ouvrir la fiche", href: `${origin}/admin/${orgId}` },
  });
  await toAdmins(`Demande d'abonnement : ${o.name}`, html, { email: o.email, name: o.full_name });
  await safely(() =>
    notifyAdmins({
      type: "admin_demande_abonnement",
      title: `${o.name} veut s'abonner`,
      body: [userName, choice ? describeChoice(choice) : null, o.phone].filter(Boolean).join(" · "),
      url: `/admin/${orgId}`,
      dedupeKey: `demande_abonnement:${orgId}:${new Date().toISOString().slice(0, 10)}`,
    }),
  );
}
