/**
 * Abonnements des entreprises clientes.
 *
 *  - Paiement en ligne avec Stripe (carte ou prélèvement SEPA, selon les moyens activés dans le
 *    tableau de bord Stripe) : la page de paiement Stripe encaisse, Stripe émet les factures et
 *    relance les échecs de paiement ; ses notifications (webhook) mettent l'abonnement à jour ici.
 *  - Abonnement « manuel » (virement, tarif négocié) saisi par le gestionnaire.
 *
 * Clés attendues (Vercel) : STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET ; TVA : STRIPE_TAX_RATE_ID
 * (taux créé dans Stripe) ou STRIPE_AUTOMATIC_TAX=1 (Stripe Tax). Sans clé, le client garde le
 * parcours « Je veux continuer » et le gestionnaire le rappelle.
 */
import "server-only";
import { notifyAdmins, safely } from "./notifications";
import Stripe from "stripe";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { adminEvents, billingEvents, memberships, organizations, subscriptionHistory, subscriptions, users } from "@/db/schema";
import { addDays, localDate } from "@/lib/dates";
import { eurosShort, isLive, mrrOf, subscriptionAmountCents } from "@/lib/billing";
import { planByKey, type BillingCycle } from "@/lib/offer";

export class BillingError extends Error {}

let client: Stripe | null = null;

export function stripeConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY;
}

export function getStripe(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) throw new BillingError("Le paiement en ligne n'est pas encore activé.");
  client ??= new Stripe(process.env.STRIPE_SECRET_KEY);
  return client;
}

/** Pour les tests : remplace le client Stripe. */
export function setStripeForTests(s: Stripe | null) {
  client = s;
}

export type SubscriptionRow = typeof subscriptions.$inferSelect;

export async function orgSubscription(orgId: string): Promise<SubscriptionRow | null> {
  const db = await getDb();
  const [s] = await db.select().from(subscriptions).where(eq(subscriptions.orgId, orgId));
  return s ?? null;
}

export async function orgBillingEvents(orgId: string, limit = 24) {
  const db = await getDb();
  return db.select().from(billingEvents).where(eq(billingEvents.orgId, orgId)).orderBy(desc(billingEvents.occurredAt)).limit(limit);
}

// ─── Mise à jour de l'abonnement et de l'accès ────────────────────────────

type Upsert = {
  orgId: string;
  provider: "stripe" | "manuel";
  status: string;
  planKey: string;
  cycle: BillingCycle;
  users: number;
  amountCents: number;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  currentPeriodEnd?: Date | null;
  cancelAtPeriodEnd?: boolean;
  note?: string | null;
};

/**
 * Enregistre l'état de l'abonnement, l'historique du MRR et l'accès de l'entreprise :
 * abonnement en cours → formule « payant » ; résilié ou impayé → l'accès s'arrête à la fin de la
 * période payée (même écran qu'un essai terminé, pour se réabonner). Les données sont gardées.
 */
export async function upsertSubscription(u: Upsert): Promise<void> {
  const db = await getDb();
  const mrr = isLive(u.status) ? mrrOf(u.amountCents, u.cycle) : 0;
  await db.transaction(async (tx) => {
    const [org] = await tx.select({ tz: organizations.timezone, plan: organizations.plan }).from(organizations).where(eq(organizations.id, u.orgId)).for("update");
    if (!org) throw new BillingError("Entreprise introuvable");
    const [prev] = await tx.select().from(subscriptions).where(eq(subscriptions.orgId, u.orgId)).for("update");
    const now = new Date();
    const values = {
      provider: u.provider,
      status: u.status,
      planKey: u.planKey,
      cycle: u.cycle,
      users: u.users,
      amountCents: u.amountCents,
      mrrCents: mrrOf(u.amountCents, u.cycle),
      stripeCustomerId: u.stripeCustomerId ?? prev?.stripeCustomerId ?? null,
      stripeSubscriptionId: u.stripeSubscriptionId ?? prev?.stripeSubscriptionId ?? null,
      currentPeriodEnd: u.currentPeriodEnd ?? null,
      cancelAtPeriodEnd: u.cancelAtPeriodEnd ?? false,
      canceledAt: u.status === "canceled" ? (prev?.canceledAt ?? now) : null,
      pastDueSince: u.status === "past_due" || u.status === "unpaid" ? (prev?.pastDueSince ?? now) : null,
      note: u.note === undefined ? (prev?.note ?? null) : u.note,
    };
    const restarted = !prev || (prev.status === "canceled" && u.status !== "canceled");
    await tx
      .insert(subscriptions)
      .values({ orgId: u.orgId, ...values, startedAt: now })
      .onConflictDoUpdate({ target: subscriptions.orgId, set: restarted ? { ...values, startedAt: now } : values });
    // Historique : seulement quand le MRR ou le statut change
    if (!prev || prev.status !== u.status || (isLive(prev.status) ? prev.mrrCents : 0) !== mrr || prev.planKey !== u.planKey) {
      await tx.insert(subscriptionHistory).values({ orgId: u.orgId, status: u.status, mrrCents: mrr, planKey: u.planKey, at: now });
    }
    const today = localDate(org.tz);
    if (isLive(u.status) || u.status === "incomplete") {
      if (isLive(u.status)) await tx.update(organizations).set({ plan: "payant" }).where(eq(organizations.id, u.orgId));
    } else if (u.status === "canceled" || u.status === "unpaid" || u.status === "incomplete_expired") {
      // Accès jusqu'à la fin de la période payée, puis écran « Se réabonner ».
      const end = u.status === "canceled" && u.currentPeriodEnd ? localDate(org.tz, u.currentPeriodEnd) : addDays(today, -1);
      if (org.plan === "payant") await tx.update(organizations).set({ plan: "essai", trialEndsOn: end < today ? addDays(today, -1) : end }).where(eq(organizations.id, u.orgId));
    }
  });
}

function cycleOf(interval: string | undefined): BillingCycle {
  return interval === "year" ? "annuel" : "mensuel";
}

/** Abonnement Stripe → abonnement ClimTerrain (l'entreprise est dans les métadonnées). */
export async function applyStripeSubscription(sub: Stripe.Subscription, orgIdHint?: string | null): Promise<string | null> {
  const db = await getDb();
  let orgId = (sub.metadata?.orgId as string | undefined) ?? orgIdHint ?? null;
  if (!orgId) {
    const [byId] = await db.select({ orgId: subscriptions.orgId }).from(subscriptions).where(eq(subscriptions.stripeSubscriptionId, sub.id));
    orgId = byId?.orgId ?? null;
  }
  if (!orgId) return null;
  const item = sub.items?.data?.[0];
  const unit = item?.price?.unit_amount ?? 0;
  const qty = item?.quantity ?? 1;
  const periodEnd = item?.current_period_end ? new Date(item.current_period_end * 1000) : null;
  const planKey = (sub.metadata?.planKey as string | undefined) ?? "pro";
  await upsertSubscription({
    orgId,
    provider: "stripe",
    status: sub.status,
    planKey: planByKey(planKey) ? planKey : "pro",
    cycle: cycleOf(item?.price?.recurring?.interval),
    users: Number(sub.metadata?.users ?? 1) || 1,
    amountCents: unit * qty,
    stripeCustomerId: typeof sub.customer === "string" ? sub.customer : sub.customer?.id,
    stripeSubscriptionId: sub.id,
    currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: !!sub.cancel_at_period_end,
  });
  return orgId;
}

// ─── Paiement en ligne ────────────────────────────────────────────────────

/** Ouvre la page de paiement Stripe pour la formule choisie. */
export async function startCheckout(
  who: { orgId: string; userId: string },
  choice: { planKey: string; cycle: BillingCycle; users: number },
  origin: string,
): Promise<string> {
  const plan = planByKey(choice.planKey);
  if (!plan) throw new BillingError("Formule inconnue.");
  const seats = Math.min(50, Math.max(1, Math.round(choice.users)));
  const stripe = getStripe();
  const db = await getDb();
  const [owner] = await db
    .select({ email: users.email, name: organizations.name })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(and(eq(memberships.orgId, who.orgId), eq(memberships.userId, who.userId)));
  if (!owner) throw new BillingError("Compte introuvable.");
  const existing = await orgSubscription(who.orgId);
  if (existing && isLive(existing.status) && existing.provider === "stripe") throw new BillingError("Un abonnement est déjà en cours : gérez-le depuis « Mon abonnement ».");
  const amount = subscriptionAmountCents(plan.key, choice.cycle, seats);
  const meta = { orgId: who.orgId, planKey: plan.key, cycle: choice.cycle, users: String(seats) };
  const taxRate = process.env.STRIPE_TAX_RATE_ID;
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    locale: "fr",
    client_reference_id: who.orgId,
    ...(existing?.stripeCustomerId ? { customer: existing.stripeCustomerId } : { customer_email: owner.email }),
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "eur",
          unit_amount: amount,
          tax_behavior: "exclusive",
          recurring: { interval: choice.cycle === "annuel" ? "year" : "month" },
          product_data: { name: `ClimTerrain ${plan.name}`, description: `${seats} utilisateur${seats > 1 ? "s" : ""}, ${owner.name}` },
        },
        ...(taxRate ? { tax_rates: [taxRate] } : {}),
      },
    ],
    ...(process.env.STRIPE_AUTOMATIC_TAX === "1" ? { automatic_tax: { enabled: true } } : {}),
    billing_address_collection: "required",
    tax_id_collection: { enabled: true },
    metadata: meta,
    subscription_data: { metadata: meta },
    success_url: `${origin}/abonnement/merci?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/abonnement?paiement=annule`,
  });
  if (!session.url) throw new BillingError("Stripe n'a pas renvoyé de page de paiement.");
  return session.url;
}

/** Retour de la page de paiement : applique l'abonnement sans attendre la notification Stripe. */
export async function confirmCheckout(sessionId: string, orgId: string): Promise<SubscriptionRow | null> {
  const stripe = getStripe();
  const s = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["subscription"] });
  if (s.client_reference_id !== orgId) throw new BillingError("Ce paiement ne concerne pas votre entreprise.");
  if (s.subscription && typeof s.subscription !== "string") await applyStripeSubscription(s.subscription, orgId);
  return orgSubscription(orgId);
}

/** Espace client Stripe : factures, moyen de paiement, changement de formule, résiliation. */
export async function billingPortalUrl(orgId: string, origin: string): Promise<string> {
  const sub = await orgSubscription(orgId);
  if (!sub?.stripeCustomerId) throw new BillingError("Aucun abonnement payé en ligne.");
  const portal = await getStripe().billingPortal.sessions.create({ customer: sub.stripeCustomerId, return_url: `${origin}/reglages/abonnement`, locale: "fr" });
  return portal.url;
}

/** Notification Stripe : chaque événement n'est traité qu'une fois. */
export async function handleStripeEvent(event: Stripe.Event): Promise<"ok" | "deja_traite" | "ignore"> {
  const db = await getDb();
  let orgId: string | null = null;
  let amount: number | null = null;
  let detail: string | null = null;
  let url: string | null = null;
  switch (event.type) {
    case "checkout.session.completed": {
      const s = event.data.object as Stripe.Checkout.Session;
      orgId = s.client_reference_id ?? null;
      if (s.subscription) {
        const sub = typeof s.subscription === "string" ? await getStripe().subscriptions.retrieve(s.subscription) : s.subscription;
        orgId = (await applyStripeSubscription(sub, orgId)) ?? orgId;
      }
      break;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      orgId = await applyStripeSubscription(event.data.object as Stripe.Subscription);
      break;
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const inv = event.data.object as Stripe.Invoice;
      const subId = inv.parent?.subscription_details?.subscription;
      const sid = typeof subId === "string" ? subId : subId?.id;
      if (sid) {
        const [row] = await db.select({ orgId: subscriptions.orgId }).from(subscriptions).where(eq(subscriptions.stripeSubscriptionId, sid));
        orgId = row?.orgId ?? (inv.parent?.subscription_details?.metadata?.orgId as string | undefined) ?? null;
      }
      amount = event.type === "invoice.paid" ? inv.amount_paid : inv.amount_due;
      detail = inv.number ?? null;
      url = inv.hosted_invoice_url ?? null;
      if (orgId && event.type === "invoice.paid") {
        await db.update(subscriptions).set({ pastDueSince: null }).where(and(eq(subscriptions.orgId, orgId), sql`${subscriptions.status} not in ('past_due', 'unpaid')`));
      }
      break;
    }
    default:
      return "ignore";
  }
  const [rec] = await db
    .insert(billingEvents)
    .values({ provider: "stripe", eventId: event.id, type: event.type, orgId, amountCents: amount, detail, url, occurredAt: new Date((event.created ?? Date.now() / 1000) * 1000) })
    .onConflictDoNothing()
    .returning({ id: billingEvents.id });
  if (rec && orgId) await notifyBilling(event, orgId, amount);
  return rec ? "ok" : "deja_traite";
}

/** Gestionnaire : paiement reçu, paiement refusé, nouvel abonnement, résiliation. */
async function notifyBilling(event: Stripe.Event, orgId: string, amount: number | null): Promise<void> {
  const what: Record<string, (name: string) => { title: string; body?: string } | null> = {
    "invoice.paid": (n) => (amount ? { title: `Paiement reçu : ${eurosShort(amount)}`, body: n } : null),
    "invoice.payment_failed": (n) => ({ title: `Paiement refusé : ${n}`, body: amount ? `${eurosShort(amount)} non prélevés. Stripe va réessayer ; appelez le client.` : undefined }),
    "checkout.session.completed": (n) => ({ title: `Nouvel abonné : ${n}`, body: "Abonnement payé en ligne." }),
    "customer.subscription.deleted": (n) => ({ title: `Résiliation : ${n}`, body: "L'abonnement est terminé." }),
  };
  const make = what[event.type];
  if (!make) return;
  await safely(async () => {
    const db = await getDb();
    const [o] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, orgId));
    const m = make(o?.name ?? "client");
    if (m) await notifyAdmins({ type: "admin_paiement", title: m.title, body: m.body ?? null, url: `/admin/${orgId}`, dedupeKey: `stripe:${event.id}` });
  });
}

// ─── Abonnement manuel (gestionnaire) ─────────────────────────────────────

export async function setManualSubscription(
  adminUserId: string,
  orgId: string,
  input: { planKey: string; cycle: BillingCycle; users: number; amountCents: number | null; note: string | null },
): Promise<void> {
  if (!planByKey(input.planKey)) throw new BillingError("Formule inconnue.");
  const current = await orgSubscription(orgId);
  if (current?.provider === "stripe" && isLive(current.status)) throw new BillingError("Cette entreprise paie en ligne : modifiez son abonnement dans Stripe.");
  const amount = input.amountCents ?? subscriptionAmountCents(input.planKey, input.cycle, input.users);
  await upsertSubscription({ orgId, provider: "manuel", status: "active", planKey: input.planKey, cycle: input.cycle, users: input.users, amountCents: amount, note: input.note });
  const db = await getDb();
  await db.insert(adminEvents).values({
    orgId,
    adminUserId,
    action: "abonnement_manuel",
    detail: `${planByKey(input.planKey)!.name}, ${input.cycle}, ${input.users} utilisateur(s), ${(amount / 100).toFixed(2)} € HT${input.note ? ` (${input.note})` : ""}`,
  });
}

export async function stopManualSubscription(adminUserId: string, orgId: string, reason: string | null): Promise<void> {
  const current = await orgSubscription(orgId);
  if (!current) throw new BillingError("Aucun abonnement.");
  if (current.provider === "stripe") throw new BillingError("Abonnement payé en ligne : résiliez-le dans Stripe ou laissez le client le faire.");
  await upsertSubscription({ ...current, provider: "manuel", status: "canceled", cycle: current.cycle as BillingCycle, note: reason ?? current.note });
  const db = await getDb();
  await db.insert(adminEvents).values({ orgId, adminUserId, action: "abonnement_arrete", detail: reason });
}

/** Paiement reçu hors Stripe (virement…) : compte dans l'encaissé. */
export async function recordManualPayment(adminUserId: string, orgId: string, amountCents: number, on: string, note: string | null): Promise<void> {
  if (!(amountCents > 0)) throw new BillingError("Montant invalide.");
  const db = await getDb();
  await db.insert(billingEvents).values({
    provider: "manuel",
    eventId: crypto.randomUUID(),
    type: "paiement_manuel",
    orgId,
    amountCents,
    detail: note,
    occurredAt: new Date(`${on}T12:00:00Z`),
  });
  await db.insert(adminEvents).values({ orgId, adminUserId, action: "paiement_enregistre", detail: `${(amountCents / 100).toFixed(2)} €${note ? ` (${note})` : ""}` });
}

/** Abonnements de toutes les entreprises (gestionnaire). */
export async function allSubscriptions() {
  const db = await getDb();
  return db
    .select({ sub: subscriptions, orgName: organizations.name, orgStatus: organizations.status })
    .from(subscriptions)
    .innerJoin(organizations, eq(organizations.id, subscriptions.orgId))
    .orderBy(desc(subscriptions.mrrCents));
}

export async function subscriptionsFor(orgIds: string[]) {
  if (!orgIds.length) return new Map<string, SubscriptionRow>();
  const db = await getDb();
  const rows = await db.select().from(subscriptions).where(inArray(subscriptions.orgId, orgIds));
  return new Map(rows.map((r) => [r.orgId, r]));
}
