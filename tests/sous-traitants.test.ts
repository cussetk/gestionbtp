/**
 * Sous-traitants dans l'équipe : avec ou sans accès au logiciel, affectables au planning,
 * attestations de vigilance et d'assurance suivies.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { consumePasswordReset, getSessionContext, signIn, signUp } from "@/server/auth";
import type { Ctx } from "@/server/clients";
import { createSubcontractor, getMember, listTeam, memberResetLink, setSubcontractorAccess, updateSubcontractor } from "@/server/team";
import { teamOptions } from "@/server/members";
import { subcontractorAlerts } from "@/lib/subcontractors";
import { signUpInput, subcontractorInput } from "@/lib/validation";

let owner: Ctx;

beforeAll(async () => {
  const { token } = await signUp(signUpInput.parse({ orgName: "Clim ST", fullName: "Patron", email: "st-patron@test.fr", password: "motdepasse-solide", timezone: "America/Guadeloupe" }));
  const s = (await getSessionContext(token))!;
  owner = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
}, 60_000);

describe("sous-traitant sans accès", () => {
  it("figure dans l'équipe et le planning, sans pouvoir se connecter", async () => {
    const { userId, token } = await createSubcontractor(
      owner,
      subcontractorInput.parse({ companyName: "Élec Caraïbes", specialty: "Électricité", phone: "0690 00 00 01", siret: "732 829 320 00074", vigilanceOn: "2026-01-10" }),
    );
    expect(token).toBeNull();
    const m = await getMember(owner, userId);
    expect(m).toMatchObject({ kind: "sous_traitant", canLogin: false, title: "Électricité", permissions: [] });
    expect(m.profile).toMatchObject({ companyName: "Élec Caraïbes", siret: "73282932000074" });
    expect((await teamOptions(owner.orgId)).map((t) => t.name)).toContain("Élec Caraïbes (sous-traitant)");
    await expect(memberResetLink(owner, userId)).rejects.toThrow(/pas accès/);

    // On lui donne l'accès plus tard : e-mail obligatoire, puis lien de mot de passe.
    await expect(setSubcontractorAccess(owner, userId, true, "")).rejects.toThrow(/e-mail/);
    const { token: link } = await setSubcontractorAccess(owner, userId, true, "elec@caraibes.fr");
    await consumePasswordReset(link!, "motdepasse-elec");
    const session = await getSessionContext((await signIn("elec@caraibes.fr", "motdepasse-elec")).token);
    expect(session?.userId).toBe(userId);

    // Accès retiré : déconnecté, et plus de connexion possible.
    await setSubcontractorAccess(owner, userId, false);
    await expect(signIn("elec@caraibes.fr", "motdepasse-elec")).rejects.toThrow(/pas accès au logiciel/);
    expect((await teamOptions(owner.orgId)).some((t) => t.id === userId)).toBe(true);
  });
});

describe("sous-traitant avec accès", () => {
  it("reçoit un lien, des droits limités, et sa fiche se met à jour", async () => {
    expect(() => subcontractorInput.parse({ companyName: "Froid Plus", access: "on" })).toThrow(/E-mail obligatoire/);
    const { userId, token } = await createSubcontractor(
      owner,
      subcontractorInput.parse({ companyName: "Froid Plus", email: "contact@froidplus.fr", access: "on", permissions: ["interventions.realiser"] }),
    );
    expect(token).toBeTruthy();
    await consumePasswordReset(token!, "motdepasse-froid");
    const s = (await getSessionContext((await signIn("contact@froidplus.fr", "motdepasse-froid")).token))!;
    expect(s.permissions).toEqual(["interventions.realiser"]);

    await updateSubcontractor(owner, userId, subcontractorInput.parse({ companyName: "Froid Plus SARL", specialty: "Frigoriste", insuranceUntil: "2027-06-30" }));
    const { members } = await listTeam(owner);
    const m = members.find((x) => x.userId === userId)!;
    expect(m).toMatchObject({ fullName: "Froid Plus SARL", title: "Frigoriste", canLogin: true });
    expect(m.profile?.insuranceUntil).toBe("2027-06-30");
    await expect(createSubcontractor(owner, subcontractorInput.parse({ companyName: "Doublon", email: "contact@froidplus.fr", access: "on" }))).rejects.toThrow(/déjà un compte/);
  });
});

describe("obligation de vigilance", () => {
  it("signale les attestations manquantes, proches de l'échéance ou périmées", () => {
    const today = "2026-12-18";
    expect(subcontractorAlerts({ vigilanceOn: null, insuranceUntil: null }, today).map((a) => a.level)).toEqual(["warn", "warn"]);
    expect(subcontractorAlerts({ vigilanceOn: "2026-05-01", insuranceUntil: "2026-12-01" }, today)).toEqual([
      { level: "danger", text: expect.stringMatching(/plus de 6 mois/) },
      { level: "danger", text: "Attestation d'assurance expirée" },
    ]);
    expect(subcontractorAlerts({ vigilanceOn: "2026-07-01", insuranceUntil: "2027-12-01" }, today)[0].text).toMatch(/avant le 01\/01\/2027/);
    expect(subcontractorAlerts({ vigilanceOn: "2026-11-01", insuranceUntil: "2027-12-01" }, today)).toEqual([]);
  });
});
