/**
 * Essai gratuit de 14 jours : démarre à la validation, se prolonge, s'arrête ; demande d'abonnement ; e-mails.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { adminEvents, organizations } from "@/db/schema";
import { getSessionContext, signUp } from "@/server/auth";
import { setOrganizationPlan, setOrganizationStatus, setTrialEnd } from "@/server/admin";
import { adminRecipients, esc, sendMail, simpleMail } from "@/server/mail";
import { notifyNewSignup, requestSubscription } from "@/server/notify";
import { addDays, localDate } from "@/lib/dates";
import { TRIAL_DAYS, trialEnd, trialState } from "@/lib/trial";
import { signUpInput } from "@/lib/validation";

const admin = { userId: "", isPlatformAdmin: true };
let orgId: string;
let token: string;
const TZ = "America/Guadeloupe";

beforeAll(async () => {
  const r = await signUp(
    signUpInput.parse({ orgName: "Froid Essai", fullName: "Jean Essai", phone: "0690 11 22 33", email: "essai@test.fr", password: "motdepasse-solide", timezone: TZ }),
    { acceptedTerms: true },
  );
  orgId = r.orgId;
  token = r.token;
  admin.userId = (await getSessionContext(token))!.userId;
}, 60_000);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("règles de l'essai", () => {
  it("14 jours après la validation, dernier jour inclus", () => {
    expect(TRIAL_DAYS).toBe(14);
    expect(trialEnd("2026-12-05")).toBe("2026-12-19");
    expect(trialState("essai", "2026-12-19", "2026-12-05")).toEqual({ kind: "running", endsOn: "2026-12-19", daysLeft: 14 });
    expect(trialState("essai", "2026-12-19", "2026-12-19")).toMatchObject({ kind: "running", daysLeft: 0 });
    expect(trialState("essai", "2026-12-19", "2026-12-20")).toEqual({ kind: "expired", endsOn: "2026-12-19" });
    expect(trialState("essai", null, "2026-12-20")).toEqual({ kind: "pending" });
    expect(trialState("pilote", "2026-12-01", "2026-12-20")).toEqual({ kind: "none" });
  });
});

describe("parcours", () => {
  it("l'inscription crée un essai en attente, sans date", async () => {
    const [o] = await (await getDb()).select().from(organizations).where(eq(organizations.id, orgId));
    expect(o).toMatchObject({ plan: "essai", status: "en_attente", trialEndsOn: null });
    expect((await getSessionContext(token))!.trial).toEqual({ kind: "pending" });
  });

  it("la validation démarre l'essai ; une seconde validation ne le relance pas", async () => {
    await setOrganizationStatus(admin, orgId, "active");
    const end = addDays(localDate(TZ), TRIAL_DAYS);
    const s = (await getSessionContext(token))!;
    expect(s.trial).toMatchObject({ kind: "running", endsOn: end, daysLeft: TRIAL_DAYS });

    await setOrganizationStatus(admin, orgId, "suspendue", "test");
    await setTrialEnd(admin, orgId, "2030-01-01");
    await setOrganizationStatus(admin, orgId, "active");
    expect((await getSessionContext(token))!.trial).toMatchObject({ endsOn: "2030-01-01" });
  });

  it("fin d'essai dépassée : l'essai est terminé ; prolonger le rouvre", async () => {
    await setTrialEnd(admin, orgId, addDays(localDate(TZ), -1));
    expect((await getSessionContext(token))!.trial.kind).toBe("expired");
    await setTrialEnd(admin, orgId, addDays(localDate(TZ), 7));
    expect((await getSessionContext(token))!.trial).toMatchObject({ kind: "running", daysLeft: 7 });
  });

  it("passer en formule payante supprime toute limite ; revenir à l'essai garde la date", async () => {
    await setOrganizationPlan(admin, orgId, "payant");
    expect((await getSessionContext(token))!.trial).toEqual({ kind: "none" });
    await expect(setTrialEnd(admin, orgId, "2031-01-01")).rejects.toThrow("pas en essai");
    await setOrganizationPlan(admin, orgId, "essai");
    expect((await getSessionContext(token))!.trial.kind).toBe("running");
  });

  it("la demande d'abonnement est enregistrée une fois et journalisée", async () => {
    await requestSubscription(orgId, "Jean Essai");
    const first = (await getSessionContext(token))!.subscribeRequestedAt;
    expect(first).toBeInstanceOf(Date);
    await requestSubscription(orgId, "Jean Essai");
    expect((await getSessionContext(token))!.subscribeRequestedAt!.getTime()).toBe(first!.getTime());
    const events = await (await getDb()).select().from(adminEvents).where(eq(adminEvents.orgId, orgId));
    expect(events.filter((e) => e.action === "demande d'abonnement")).toHaveLength(2);
  });
});

describe("e-mails", () => {
  it("sans configuration : rien n'est envoyé, sans erreur", async () => {
    vi.stubEnv("BREVO_API_KEY", "");
    const f = vi.fn();
    expect(await sendMail({ to: "a@b.fr", subject: "x", html: "y" }, f as unknown as typeof fetch)).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it("envoi par l'API Brevo ; une erreur ne lève pas", async () => {
    vi.stubEnv("BREVO_API_KEY", "cle");
    vi.stubEnv("MAIL_FROM", "contact@climterrain.fr");
    const f = vi.fn(async () => new Response("{}", { status: 201 }));
    expect(await sendMail({ to: "kevin@exemple.fr", subject: "Sujet", html: "<p>x</p>" }, f as unknown as typeof fetch)).toBe(true);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect((init.headers as Record<string, string>)["api-key"]).toBe("cle");
    expect(JSON.parse(init.body as string)).toMatchObject({ sender: { email: "contact@climterrain.fr", name: "ClimTerrain" }, to: [{ email: "kevin@exemple.fr" }], subject: "Sujet" });
    const bad = vi.fn(async () => new Response("non", { status: 401 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sendMail({ to: "k@e.fr", subject: "s", html: "h" }, bad as unknown as typeof fetch)).toBe(false);
  });

  it("alerte de nouvelle demande : au gestionnaire, avec les coordonnées et le lien de validation", async () => {
    vi.stubEnv("BREVO_API_KEY", "cle");
    vi.stubEnv("MAIL_FROM", "contact@climterrain.fr");
    vi.stubEnv("ADMIN_NOTIFY_EMAIL", "kevin@exemple.fr");
    expect(adminRecipients()).toEqual(["kevin@exemple.fr"]);
    const calls: { to: string; subject: string; html: string; replyTo: unknown }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, init) => {
      const b = JSON.parse((init as RequestInit).body as string);
      calls.push({ to: b.to[0].email, subject: b.subject, html: b.htmlContent, replyTo: b.replyTo });
      return new Response("{}", { status: 201 });
    });
    await notifyNewSignup(orgId, "https://app.exemple.fr");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ to: "kevin@exemple.fr", subject: "Nouvelle demande d'essai : Froid Essai", replyTo: { email: "essai@test.fr", name: "Jean Essai" } });
    expect(calls[0].html).toMatch(/690/);
    expect(calls[0].html).toContain("Guadeloupe");
    expect(calls[0].html).toContain(`https://app.exemple.fr/admin/${orgId}`);
  });

  it("le contenu est échappé", () => {
    expect(esc(`<b>"A&B"</b>`)).toBe("&lt;b&gt;&quot;A&amp;B&quot;&lt;/b&gt;");
    expect(simpleMail({ title: "<x>", rows: [["Nom", "<script>"], ["Vide", null]] })).not.toContain("<script>");
  });
});
