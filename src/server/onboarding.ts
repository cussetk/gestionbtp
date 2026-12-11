/**
 * Prise en main : avancement de chaque entreprise (détecté dans ses données), carte « Premiers pas »,
 * e-mails d'accompagnement de l'essai et suivi du gestionnaire.
 */
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { getDb, withTenant, type Tx } from "@/db";
import { organizations } from "@/db/schema";
import { checkCompliance } from "@/lib/compliance";
import { localDate } from "@/lib/dates";
import { assertCan } from "@/lib/permissions";
import { buildProgress, dueMail, trialDay, type MailKey, type Progress, type StepKey, type StepState } from "@/lib/onboarding";
import { onboardingMail } from "@/lib/onboarding-mail";
import { adminRecipients, sendMail, type Mail } from "./mail";
import { loadBundle } from "./settings";
import type { Ctx } from "./clients";

type Row = Record<StepKey, string | null>;

/** Date de la première fois où chaque étape a été faite (null : pas encore). Filtré sur l'entreprise courante même sans RLS. */
async function stepDates(tx: Tx): Promise<Omit<Row, "entreprise" | "equipe">> {
  const res = (await tx.execute(sql`
    select
      (select min(created_at)::text from clients where org_id = app_current_org() and deleted_at is null) as clients,
      (select min(created_at)::text from catalog_items where org_id = app_current_org() and deleted_at is null) as prix,
      (select min(finalized_at)::text from documents where org_id = app_current_org() and type = 'devis' and status <> 'brouillon' and imported_at is null and deleted_at is null) as devis,
      (select min(coalesce(responded_at, updated_at))::text from documents where org_id = app_current_org() and type = 'devis' and status = 'accepte' and imported_at is null and deleted_at is null) as signature,
      (select min(finalized_at)::text from documents where org_id = app_current_org() and type = 'facture' and status <> 'brouillon' and imported_at is null and deleted_at is null) as facture,
      (select min(created_at)::text from document_payments where org_id = app_current_org() and cancelled_at is null) as reglement,
      (select min(created_at)::text from interventions where org_id = app_current_org() and deleted_at is null) as intervention,
      (select min(created_at)::text from maintenance_contracts where org_id = app_current_org() and deleted_at is null) as contrat`)) as unknown as {
    rows: Omit<Row, "entreprise" | "equipe">[];
  };
  return res.rows[0];
}

/** Comptes et invitations ne sont pas lisibles par le rôle de l'entreprise : lus avec un filtre explicite. */
async function teamDate(orgId: string): Promise<string | null> {
  const db = await getDb();
  const res = (await db.execute(sql`
    select least(
      (select min(created_at) from memberships where org_id = ${orgId} and role <> 'proprietaire'),
      (select min(created_at) from invitations where org_id = ${orgId} and revoked_at is null)
    )::text as equipe`)) as unknown as { rows: { equipe: string | null }[] };
  return res.rows[0]?.equipe ?? null;
}

/** Avancement d'une entreprise (sans contrôle de droits : appelants ci-dessous). */
export async function orgProgress(orgId: string): Promise<Progress> {
  const team = await teamDate(orgId);
  return withTenant(orgId, async (tx) => {
    const bundle = await loadBundle(tx, orgId);
    const blocking = checkCompliance({
      org: bundle.org,
      settings: bundle.settings,
      activeTaxRates: bundle.taxRates.filter((r) => r.active).length,
      hasLogo: !!bundle.logo,
    }).filter((i) => i.level === "bloquant");
    const dates = await stepDates(tx);
    const states: Partial<Record<StepKey, StepState>> = { entreprise: { done: blocking.length === 0, doneAt: null } };
    for (const [k, v] of Object.entries({ ...dates, equipe: team }) as [StepKey, string | null][]) states[k] = { done: !!v, doneAt: v ? v.slice(0, 10) : null };
    return buildProgress(states);
  });
}

export type OnboardingCard = { progress: Progress; hidden: boolean };

/** Carte « Premiers pas » : pour qui gère l'entreprise. */
export async function getOnboarding(ctx: Ctx): Promise<OnboardingCard | null> {
  if (!ctx.permissions.includes("reglages.gerer")) return null;
  const [progress, [org]] = await Promise.all([
    orgProgress(ctx.orgId),
    withTenant(ctx.orgId, (tx) => tx.select({ hiddenAt: organizations.onboardingHiddenAt }).from(organizations).where(eq(organizations.id, ctx.orgId))),
  ]);
  return { progress, hidden: !!org?.hiddenAt };
}

export async function setOnboardingHidden(ctx: Ctx, hidden: boolean): Promise<void> {
  assertCan(ctx, "reglages.gerer");
  await withTenant(ctx.orgId, (tx) =>
    tx
      .update(organizations)
      .set({ onboardingHiddenAt: hidden ? new Date() : null })
      .where(eq(organizations.id, ctx.orgId)),
  );
}

// ─── Désinscription des conseils par e-mail ───────────────────────────────

function secret(): string | null {
  return process.env.CRON_SECRET || null;
}

export function stopToken(orgId: string): string | null {
  const s = secret();
  return s ? createHmac("sha256", s).update(`conseils:${orgId}`).digest("base64url") : null;
}

export function checkStopToken(orgId: string, token: string): boolean {
  const expected = stopToken(orgId);
  if (!expected || expected.length !== token.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(token));
}

/** Lien de désinscription vérifié : plus aucun conseil par e-mail pour cette entreprise. */
export async function stopOnboardingEmails(orgId: string, token: string): Promise<{ name: string } | null> {
  if (!/^[0-9a-f-]{36}$/.test(orgId) || !checkStopToken(orgId, token)) return null;
  const db = await getDb();
  const [org] = await db
    .update(organizations)
    .set({ onboardingEmailsStoppedAt: sql`coalesce(${organizations.onboardingEmailsStoppedAt}, now())` })
    .where(eq(organizations.id, orgId))
    .returning({ name: organizations.name });
  return org ?? null;
}

// ─── Envoi quotidien ──────────────────────────────────────────────────────

type TrialOrg = {
  id: string;
  name: string;
  timezone: string;
  trial_ends_on: string;
  onboarding_emails: Record<string, string>;
  subscribed: boolean;
  full_name: string;
  email: string;
};

export type MailRunResult = { checked: number; sent: { org: string; mail: MailKey }[]; failed: number };

/**
 * Appelé une fois par jour : pour chaque entreprise en essai, envoie au plus un e-mail
 * (le plus récent dû), adapté à son avancement, et le note pour ne jamais le renvoyer.
 */
export async function runOnboardingMails(opts: { appUrl: string; now?: Date; send?: (m: Mail) => Promise<boolean>; orgId?: string }): Promise<MailRunResult> {
  const send = opts.send ?? ((m: Mail) => sendMail(m));
  const now = opts.now ?? new Date();
  const db = await getDb();
  const res = (await db.execute(sql`
    select o.id, o.name, o.timezone, o.trial_ends_on::text as trial_ends_on, o.onboarding_emails,
           o.subscribe_requested_at is not null as subscribed, u.full_name, u.email
    from organizations o
    join lateral (
      select u.full_name, u.email from memberships m join users u on u.id = m.user_id
      where m.org_id = o.id and m.role = 'proprietaire' order by m.created_at limit 1
    ) u on true
    where o.plan = 'essai' and o.status = 'active' and o.trial_ends_on is not null
      and o.onboarding_emails_stopped_at is null
      ${opts.orgId ? sql`and o.id = ${opts.orgId}` : sql``}`)) as unknown as { rows: TrialOrg[] };

  const admins = adminRecipients();
  const result: MailRunResult = { checked: res.rows.length, sent: [], failed: 0 };
  for (const o of res.rows) {
    const day = trialDay(o.trial_ends_on, localDate(o.timezone, now));
    const { send: key, skip } = dueMail(day, o.onboarding_emails ?? {}, { subscribed: o.subscribed });
    const marks: Record<string, string> = Object.fromEntries(skip.map((k) => [k, `saute:${now.toISOString()}`]));
    if (key) {
      const progress = await orgProgress(o.id);
      const token = stopToken(o.id);
      const mail = onboardingMail(key, progress, {
        firstName: o.full_name.split(" ")[0],
        orgName: o.name,
        trialEndsOn: o.trial_ends_on,
        appUrl: opts.appUrl,
        stopUrl: token ? `${opts.appUrl}/conseils/arreter?o=${o.id}&t=${token}` : null,
      });
      const ok = await send({ to: o.email, subject: mail.subject, html: mail.html, ...(admins[0] ? { replyTo: { email: admins[0], name: "Kévin, ClimTerrain" } } : {}) });
      if (ok) {
        marks[key] = now.toISOString();
        result.sent.push({ org: o.name, mail: key });
      } else result.failed++;
    }
    if (Object.keys(marks).length) {
      await db
        .update(organizations)
        .set({ onboardingEmails: sql`${organizations.onboardingEmails} || ${JSON.stringify(marks)}::jsonb` })
        .where(and(eq(organizations.id, o.id)));
    }
  }
  return result;
}

// ─── Suivi du gestionnaire ────────────────────────────────────────────────

export type AdminProgress = { done: number; total: number; next: string | null; nextKey: StepKey | null };

/** Avancement de plusieurs entreprises (liste du gestionnaire), quelques-unes à la fois. */
export async function progressForOrgs(orgIds: string[]): Promise<Map<string, AdminProgress>> {
  const out = new Map<string, AdminProgress>();
  for (let i = 0; i < orgIds.length; i += 4) {
    const part = orgIds.slice(i, i + 4);
    const done = await Promise.all(part.map((id) => orgProgress(id).catch(() => null)));
    part.forEach((id, j) => {
      const p = done[j];
      if (p) out.set(id, { done: p.done, total: p.total, next: p.next?.title ?? null, nextKey: p.next?.key ?? null });
    });
  }
  return out;
}
