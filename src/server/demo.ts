/**
 * Espace de démonstration (pour présenter l'application aux prospects).
 *
 *  - Créé par le gestionnaire de la plateforme, avec l'e-mail et le mot de passe qu'il choisit.
 *  - Actif d'office, formule « demo » : les infos légales manquantes ne bloquent pas l'émission,
 *    et chaque PDF porte la mention « Démonstration » (voir pdf/demo-stamp.ts).
 *  - Rempli de données fictives datées autour d'aujourd'hui (Guadeloupe) ; « Remettre à zéro »
 *    efface tout et recrée un jeu neuf, sans déconnecter le compte de démo.
 *
 * Données fictives : téléphones dans la plage réservée à la fiction par l'ARCEP (06 39 98…),
 * e-mails en example.com (réservé), SIRET à zéro. Les membres fictifs ne peuvent pas se connecter.
 */
import { deflateSync } from "node:zlib";
import { and, eq, inArray, like } from "drizzle-orm";
import { getDb, withTenant } from "@/db";
import { adminEvents, companySettings, documents, documentSignatures, interventions, memberships, notifications, organizations, sessions, users } from "@/db/schema";
import { addDays, localDate, weekStart, zonedToUtc } from "@/lib/dates";
import { addMonths } from "@/lib/fluids";
import { effectivePermissions, PRESETS } from "@/lib/permissions";
import {
  clientInput,
  contractInput,
  costRatesInput,
  cylinderInput,
  equipmentInput,
  fluidRecordInput,
  fluidSettingsInput,
  interventionInput,
  itemInput,
  jobCostInput,
  paymentRecordInput,
  purchaseInvoiceInput,
  assetInput,
  bookingInput,
  complianceDocInput,
  employeeProfileInput,
  leaveInput,
  memberRateInput,
  subcontractorInput,
  purchaseOrderDraftInput,
  stockAdjustInput,
  supplierInput,
} from "@/lib/validation";
import { AuthError, hashPassword } from "./auth";
import { AdminForbiddenError, type AdminCtx } from "./admin";
import { createClient, NotFoundError, type Ctx } from "./clients";
import { createItem } from "./catalog";
import { createSupplier } from "./suppliers";
import { acceptQuote, addPayment, createDeposit, createInvoiceFromQuote, finalizeDocument, refuseQuote, saveDraft } from "./documents";
import { saveEquipment } from "./equipments";
import { finishIntervention, saveFluidRecord, saveIntervention, saveReport, signIntervention, startIntervention } from "./interventions";
import { saveCylinder, updateFluidSettings } from "./fluids";
import { saveContract } from "./contracts";
import { addSerials, adjustStock } from "./stock";
import { savePurchaseInvoice, saveOrderDraft, sendOrder } from "./purchases";
import { addJobCost, updateCostRates } from "./jobs";
import { addMemberRate, createLeave, initEmployeeProfile, saveDoc, saveEmployeeProfile, setDocNotApplicable } from "./hr";
import { returnBooking, saveAsset, saveBooking } from "./assets";
import { createSubcontractor } from "./team";
import { memberNames } from "./members";
import { getSettings } from "./settings";
import { saveCashItem, updateCashBalance } from "./treasury";
import { updateFollowUp } from "./pipeline";

export const DEMO_TIMEZONE = "America/Guadeloupe";
/** Membres fictifs : adresse en .invalid (domaine réservé, aucune boîte mail ne peut exister). */
const FAKE_DOMAIN = "demo.invalid";

function assertAdmin(ctx: AdminCtx) {
  if (!ctx.isPlatformAdmin) throw new AdminForbiddenError();
}

const DEMO_ORG = {
  name: "Alizés Froid & Clim",
  siret: "00000000000000",
  email: "contact@example.com",
  phone: "0639980000",
  addressLine1: "12 rue des Alizés",
  postalCode: "97122",
  city: "Baie-Mahault",
  timezone: DEMO_TIMEZONE,
  fluidCapacityCertificate: "DEMO-0000",
};

// ─── Création, liste, remise à zéro ───────────────────────────────────────

export async function listDemoSpaces(ctx: AdminCtx) {
  assertAdmin(ctx);
  const db = await getDb();
  const orgs = await db.select({ id: organizations.id, name: organizations.name, createdAt: organizations.createdAt }).from(organizations).where(eq(organizations.plan, "demo"));
  if (!orgs.length) return [];
  const owners = await db
    .select({ orgId: memberships.orgId, email: users.email, fullName: users.fullName })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(inArray(memberships.orgId, orgs.map((o) => o.id)), eq(memberships.role, "proprietaire")));
  return orgs.map((o) => ({ ...o, owner: owners.find((x) => x.orgId === o.id) ?? null }));
}

export async function createDemoSpace(ctx: AdminCtx, input: { fullName: string; email: string; password: string }): Promise<{ orgId: string }> {
  assertAdmin(ctx);
  const db = await getDb();
  const passwordHash = await hashPassword(input.password);
  const { orgId, userId } = await db.transaction(async (tx) => {
    const existing = await tx.select({ id: users.id }).from(users).where(eq(users.email, input.email));
    if (existing.length) throw new AuthError("Un compte existe déjà avec cet e-mail : choisissez-en un autre pour la démo.", "email");
    const [org] = await tx
      .insert(organizations)
      .values({ ...DEMO_ORG, status: "active", plan: "demo", statusChangedAt: new Date() })
      .returning({ id: organizations.id });
    const [user] = await tx.insert(users).values({ email: input.email, passwordHash, fullName: input.fullName }).returning({ id: users.id });
    await tx.insert(memberships).values({ orgId: org.id, userId: user.id, role: "proprietaire" });
    await tx.insert(adminEvents).values({ orgId: org.id, adminUserId: ctx.userId, action: "espace de démo créé", detail: input.email });
    return { orgId: org.id, userId: user.id };
  });
  await seedDemoData(orgId, userId);
  return { orgId };
}

/**
 * Efface toutes les données de l'espace de démo et en recrée un jeu neuf.
 * L'espace est remplacé par un nouveau (la suppression en cascade emporte toutes les tables métier) ;
 * les comptes réels et leurs sessions y sont reportés : personne n'est déconnecté.
 */
export async function resetDemoSpace(ctx: AdminCtx, orgId: string): Promise<{ orgId: string }> {
  assertAdmin(ctx);
  const db = await getDb();
  const { newOrgId, ownerId } = await db.transaction(async (tx) => {
    const [old] = await tx.select().from(organizations).where(eq(organizations.id, orgId)).for("update");
    if (!old) throw new NotFoundError("Espace introuvable");
    // Garde-fou : seul un espace de démonstration peut être effacé ici.
    if (old.plan !== "demo") throw new AdminForbiddenError();
    const members = await tx
      .select({ userId: memberships.userId, role: memberships.role, title: memberships.title, permissions: memberships.permissions, kind: memberships.kind, canLogin: memberships.canLogin, email: users.email })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.orgId, orgId));
    const real = members.filter((m) => !m.email.endsWith(`@${FAKE_DOMAIN}`));
    const owner = real.find((m) => m.role === "proprietaire");
    if (!owner) throw new NotFoundError("Compte de démo introuvable");
    const [org] = await tx
      .insert(organizations)
      .values({ ...DEMO_ORG, name: old.name, status: "active", plan: "demo", statusChangedAt: new Date() })
      .returning({ id: organizations.id });
    await tx.insert(memberships).values(real.map((m) => ({ orgId: org.id, userId: m.userId, role: m.role, title: m.title, permissions: m.permissions, kind: m.kind, canLogin: m.canLogin })));
    await tx.update(sessions).set({ orgId: org.id }).where(eq(sessions.orgId, orgId));
    await tx.update(adminEvents).set({ orgId: org.id }).where(eq(adminEvents.orgId, orgId));
    await tx.delete(organizations).where(eq(organizations.id, orgId));
    await tx.delete(users).where(and(like(users.email, `%.${orgId.slice(0, 8)}@${FAKE_DOMAIN}`)));
    await tx.insert(adminEvents).values({ orgId: org.id, adminUserId: ctx.userId, action: "démo remise à zéro", detail: null });
    return { newOrgId: org.id, ownerId: owner.userId };
  });
  await seedDemoData(newOrgId, ownerId);
  return { orgId: newOrgId };
}

// ─── Jeu de données ───────────────────────────────────────────────────────

/** Signature manuscrite factice (PNG transparent, trait bleu nuit). */
export function fakeSignaturePng(seed = 1): Buffer {
  const w = 360;
  const h = 120;
  const px = new Uint8Array(w * h * 4);
  const dot = (x: number, y: number) => {
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const X = Math.round(x + dx);
        const Y = Math.round(y + dy);
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const i = (Y * w + X) * 4;
        px[i] = 20;
        px[i + 1] = 36;
        px[i + 2] = 80;
        px[i + 3] = 255;
      }
  };
  let prev: [number, number] | null = null;
  for (let t = 0; t <= 1; t += 0.0015) {
    const x = 20 + t * 320;
    const y = 62 + 30 * Math.sin(t * Math.PI * (5 + seed)) * Math.cos(t * Math.PI * 1.7) - 12 * Math.sin(t * 23 + seed);
    if (prev) for (let k = 0; k <= 4; k++) dot(prev[0] + ((x - prev[0]) * k) / 4, prev[1] + ((y - prev[1]) * k) / 4);
    prev = [x, y];
  }
  for (let x = 40; x < 300; x += 1) dot(x, 100 + Math.sin(x / 40) * 2);
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(px.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

type Line = { item: string; qty: number; price?: number; text?: string };

/** Remplit l'espace : à appeler sur un espace vide. Dates calculées autour d'aujourd'hui. */
export async function seedDemoData(orgId: string, ownerId: string): Promise<void> {
  const ctx: Ctx = { orgId, userId: ownerId, permissions: effectivePermissions("proprietaire", []) };
  const tz = DEMO_TIMEZONE;
  const T = localDate(tz);
  const day = (n: number) => addDays(T, n);
  const at = (n: number, hhmm = "10:00") => zonedToUtc(`${day(n)}T${hhmm}`, tz);
  const slot = (n: number, hhmm: string) => `${day(n)}T${hhmm}`;
  // Jours ouvrés à venir (le planning de démo évite les week-ends) : work[0] = aujourd'hui ou lundi.
  const work: string[] = [];
  for (let d = T; work.length < 5; d = addDays(d, 1)) {
    const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6) work.push(d);
  }
  const wslot = (i: number, hhmm: string) => `${work[i]}T${hhmm}`;
  const cost = (documentId: string, v: Record<string, string>) => addJobCost(ctx, jobCostInput.parse({ id: crypto.randomUUID(), documentId, ...v }));
  const tag = orgId.slice(0, 8);

  // Équipe fictive (ne peut pas se connecter : empreinte de mot de passe invalide).
  const preset = (k: string) => PRESETS.find((p) => p.key === k)!.permissions;
  const db = await getDb();
  const fake = [
    { fullName: "Jordan Bélair", email: `jordan.belair.${tag}@${FAKE_DOMAIN}`, title: "Technicien", permissions: preset("technicien") },
    { fullName: "Sandra Moïse", email: `sandra.moise.${tag}@${FAKE_DOMAIN}`, title: "Secrétariat", permissions: preset("secretariat") },
  ];
  const memberIds: string[] = [];
  for (const f of fake) {
    const [u] = await db.insert(users).values({ email: f.email, passwordHash: "!demo", fullName: f.fullName, phone: "0639980011" }).returning({ id: users.id });
    await db.insert(memberships).values({ orgId, userId: u.id, role: "membre", title: f.title, permissions: f.permissions });
    memberIds.push(u.id);
  }
  const [jordan] = memberIds;

  // Identité fictive (SIRET à zéro, attestation fictive) : rend le jeu autonome.
  await db
    .update(organizations)
    .set({ siret: DEMO_ORG.siret, email: DEMO_ORG.email, phone: DEMO_ORG.phone, addressLine1: DEMO_ORG.addressLine1, postalCode: DEMO_ORG.postalCode, city: DEMO_ORG.city, fluidCapacityCertificate: DEMO_ORG.fluidCapacityCertificate })
    .where(eq(organizations.id, orgId));

  // Réglages de l'entreprise (valeurs fictives).
  const bundle = await getSettings(ctx);
  const rate = bundle.taxRates.find((r) => r.isDefault) ?? bundle.taxRates[0];
  await withTenant(orgId, (tx) =>
    tx
      .update(companySettings)
      .set({
        legalForm: "SARL",
        shareCapitalCents: 500000,
        registration: "RCS fictif (démonstration)",
        insurerName: "Assureur fictif",
        insurancePolicy: "DEMO-DEC-0001",
        insuranceCoverage: "Guadeloupe et Martinique",
        website: "example.com",
      })
      .where(eq(companySettings.orgId, orgId)),
  );
  await updateFluidSettings(
    ctx,
    fluidSettingsInput.parse({
      fluidCapacityCertificate: DEMO_ORG.fluidCapacityCertificate,
      fluidCertificateBody: "Organisme fictif (démo)",
      fluidCertificateExpiry: addMonths(T, 18),
      leakDetectorId: "Détecteur démo DT-01",
      leakDetectorCheckedOn: addMonths(T, -2),
    }),
  );
  await updateCostRates(ctx, costRatesInput.parse({ labourHourCost: "35", members: [{ userId: ownerId, cost: "45" }, { userId: jordan, cost: "30" }] }));

  // Fournisseurs et catalogue.
  const grossiste = (
    await createSupplier(ctx, supplierInput.parse({ name: "Grossiste Clim Démo", contactName: "Service commercial", email: "commandes@example.com", phone: "0639980020", addressLine1: "5 rue du Commerce", postalCode: "97122", city: "Baie-Mahault", paymentTermsDays: "30", customerAccount: "CL-0042" }))
  ).id;
  const elec = (await createSupplier(ctx, supplierInput.parse({ name: "Électricité Pro Démo", email: "pro@example.com", phone: "0639980021", postalCode: "97139", city: "Les Abymes", paymentTermsDays: "45" }))).id;

  const items: Record<string, { id: string; price: number; designation: string; kind: "produit" | "main_oeuvre" | "prestation"; unit: string }> = {};
  const item = async (
    key: string,
    v: { kind: "produit" | "main_oeuvre" | "prestation"; name: string; unit: string; sell: number; buy?: number; brand?: string; ref?: string; supplier?: string; stock?: boolean; serial?: boolean; min?: string; category?: string },
  ) => {
    const { id } = await createItem(
      ctx,
      itemInput.parse({
        kind: v.kind,
        name: v.name,
        unit: v.unit,
        brand: v.brand,
        reference: v.ref,
        category: v.category,
        purchasePrice: v.buy != null ? String(v.buy).replace(".", ",") : undefined,
        pricingMode: "fixe",
        salePrice: String(v.sell).replace(".", ","),
        taxRateId: rate.id,
        supplierId: v.supplier,
        supplierRef: v.ref,
        trackStock: v.stock ? "on" : undefined,
        trackSerial: v.serial ? "on" : undefined,
        minStock: v.min,
      }),
    );
    items[key] = { id, price: Math.round(v.sell * 100), designation: v.name, kind: v.kind, unit: v.unit };
  };
  await item("daikin25", { kind: "produit", name: "Split mural Daikin 2,5 kW inverter (R32)", unit: "u", sell: 890, buy: 520, brand: "Daikin", ref: "FTXM25R", supplier: grossiste, stock: true, serial: true, min: "2", category: "Climatiseurs" });
  await item("daikin35", { kind: "produit", name: "Split mural Daikin 3,5 kW inverter (R32)", unit: "u", sell: 1090, buy: 640, brand: "Daikin", ref: "FTXM35R", supplier: grossiste, stock: true, category: "Climatiseurs" });
  await item("atlantic25", { kind: "produit", name: "Split mural Atlantic 2,5 kW (R32)", unit: "u", sell: 760, buy: 430, brand: "Atlantic", ref: "TAKAO-M2", supplier: grossiste, stock: true, min: "1", category: "Climatiseurs" });
  await item("cassette", { kind: "produit", name: "Cassette 600×600 Daikin 7,1 kW (R32)", unit: "u", sell: 2990, buy: 1850, brand: "Daikin", ref: "FFA71A", supplier: grossiste, category: "Climatiseurs" });
  await item("liaison", { kind: "produit", name: "Liaison frigorifique isolée 1/4 – 3/8", unit: "m", sell: 22, buy: 9.5, ref: "LF-1438", supplier: grossiste, stock: true, min: "30", category: "Fournitures" });
  await item("goulotte", { kind: "produit", name: "Goulotte PVC 60×45 blanche", unit: "m", sell: 14, buy: 6, supplier: elec, category: "Fournitures" });
  await item("support", { kind: "produit", name: "Support mural pour groupe extérieur", unit: "u", sell: 65, buy: 28, supplier: grossiste, stock: true, min: "2", category: "Fournitures" });
  await item("r32", { kind: "produit", name: "Fluide frigorigène R32", unit: "kg", sell: 95, buy: 38, supplier: grossiste, category: "Fluides" });
  await item("pose", { kind: "prestation", name: "Pose d'un split mural (jusqu'à 3 m de liaison)", unit: "forfait", sell: 450, category: "Pose" });
  await item("mes", { kind: "prestation", name: "Mise en service et contrôle d'étanchéité", unit: "forfait", sell: 120, category: "Pose" });
  await item("entretien", { kind: "prestation", name: "Entretien annuel d'un split (nettoyage, contrôle)", unit: "forfait", sell: 95, category: "Entretien" });
  await item("mo", { kind: "main_oeuvre", name: "Main-d'œuvre technicien", unit: "h", sell: 55, category: "Main-d'œuvre" });
  await item("depl", { kind: "prestation", name: "Déplacement Grande-Terre", unit: "forfait", sell: 35, category: "Déplacements" });

  // Stock de départ.
  await addSerials(ctx, items.daikin25.id, ["E25-DEMO-1001", "E25-DEMO-1002", "E25-DEMO-1003"], "Réception");
  await adjustStock(ctx, stockAdjustInput.parse({ itemId: items.daikin35.id, mode: "ajout", quantity: "2", note: "Stock de départ" }));
  await adjustStock(ctx, stockAdjustInput.parse({ itemId: items.atlantic25.id, mode: "ajout", quantity: "1", note: "Stock de départ" }));
  await adjustStock(ctx, stockAdjustInput.parse({ itemId: items.liaison.id, mode: "ajout", quantity: "85", note: "Stock de départ" }));
  await adjustStock(ctx, stockAdjustInput.parse({ itemId: items.support.id, mode: "ajout", quantity: "1", note: "Stock de départ" }));

  // Bouteilles de fluide.
  const r32Bottle = crypto.randomUUID();
  await saveCylinder(ctx, { ...cylinderInput.parse({ identifier: "R32-DEMO-07", refrigerant: "R32", kind: "neuve", supplierId: grossiste, capacity: "10", content: "7,4", receivedOn: day(-40) }), id: r32Bottle });
  await saveCylinder(ctx, { ...cylinderInput.parse({ identifier: "RECUP-DEMO-02", refrigerant: "R410A", kind: "recuperation", supplierId: grossiste, capacity: "12", content: "2,1", receivedOn: day(-120) }), id: crypto.randomUUID() });

  // Clients (fictifs).
  const client = (v: Record<string, string>) => createClient(ctx, clientInput.parse({ createSiteFromAddress: "on", ...v }));
  const [durand, lacroix, bernier, celeste, hibiscus, boulangerie, kine, hotel] = await Promise.all([
    client({ type: "particulier", firstName: "Marie", lastName: "Durand", phone: "0639980101", email: "marie.durand@example.com", addressLine1: "12 rue des Flamboyants", postalCode: "97122", city: "Baie-Mahault" }),
    client({ type: "particulier", firstName: "Jean-Claude", lastName: "Lacroix", phone: "0639980102", email: "jc.lacroix@example.com", addressLine1: "5 allée des Cocotiers", postalCode: "97190", city: "Le Gosier" }),
    client({ type: "particulier", firstName: "Nadège", lastName: "Bernier", phone: "0639980103", email: "nadege.bernier@example.com", addressLine1: "27 rue des Mangliers", postalCode: "97190", city: "Le Gosier" }),
    client({ type: "particulier", firstName: "Fabrice", lastName: "Céleste", phone: "0639980104", addressLine1: "8 lotissement Bel Air", postalCode: "97170", city: "Petit-Bourg" }),
    client({ type: "professionnel", companyName: "Résidence Les Hibiscus (syndic)", lastName: "Gaston", firstName: "Line", phone: "0639980105", email: "syndic.hibiscus@example.com", addressLine1: "3 boulevard de la Marina", postalCode: "97110", city: "Pointe-à-Pitre" }),
    client({ type: "professionnel", companyName: "Boulangerie du Bourg", lastName: "Ramassamy", firstName: "Eddy", phone: "0639980106", email: "boulangerie.bourg@example.com", addressLine1: "14 rue de la République", postalCode: "97160", city: "Le Moule" }),
    client({ type: "professionnel", companyName: "Cabinet de kinésithérapie Océane", lastName: "Joseph", firstName: "Océane", phone: "0639980107", email: "cabinet.oceane@example.com", addressLine1: "22 avenue des Caraïbes", postalCode: "97139", city: "Les Abymes" }),
    client({ type: "professionnel", companyName: "Hôtel Caraïbes Soleil", lastName: "Vainqueur", firstName: "Patrick", phone: "0639980108", email: "technique.hotel@example.com", addressLine1: "1 route de la Plage", postalCode: "97118", city: "Saint-François" }),
  ]);

  // Parc installé.
  const equip = async (c: { id: string; siteId: string | null }, v: Record<string, string>) => {
    const id = crypto.randomUUID();
    await saveEquipment(ctx, { ...equipmentInput.parse({ clientId: c.id, siteId: c.siteId ?? undefined, ...v }), id });
    return id;
  };
  await equip(durand, { kind: "split_mural", brand: "Atlantic", model: "Takao 2,5 kW", location: "Chambre parentale", refrigerant: "R32", charge: "0,9", installedOn: day(-420), serial: "ATL-DEMO-5521" });
  const hotelEq = [
    await equip(hotel, { kind: "cassette", brand: "Daikin", model: "FCQG71", location: "Restaurant", refrigerant: "R410A", charge: "3,2", installedOn: day(-350), serial: "DK-DEMO-7101" }),
    await equip(hotel, { kind: "cassette", brand: "Daikin", model: "FCQG71", location: "Accueil", refrigerant: "R410A", charge: "3,2", installedOn: day(-350), serial: "DK-DEMO-7102" }),
    await equip(hotel, { kind: "gainable", brand: "Mitsubishi Electric", model: "PEAD-M100", location: "Salle de séminaire", refrigerant: "R410A", charge: "4,6", installedOn: day(-350), serial: "ME-DEMO-1003" }),
  ];
  await equip(hibiscus, { kind: "vrv", brand: "Daikin", model: "VRV IV-S 12 kW", location: "Toiture, bâtiment A", refrigerant: "R410A", charge: "6,5", installedOn: day(-355), serial: "VRV-DEMO-2201" });
  const kineEq = await equip(kine, { kind: "gainable", brand: "Daikin", model: "FDXM50", location: "Salle de soins", refrigerant: "R32", charge: "2,1", installedOn: day(-700), serial: "DK-DEMO-5004" });
  const lacroixEq = [
    await equip(lacroix, { kind: "split_mural", brand: "Daikin", model: "FTXM25R", location: "Chambre 1", refrigerant: "R32", charge: "0,8", installedOn: day(-25), serial: "E25-DEMO-0991" }),
    await equip(lacroix, { kind: "split_mural", brand: "Daikin", model: "FTXM35R", location: "Séjour", refrigerant: "R32", charge: "1,1", installedOn: day(-25), serial: "E35-DEMO-0992" }),
  ];

  // Devis et factures (émis dans l'ordre chronologique : numérotation continue).
  const lines = (ls: Line[]) =>
    ls.map((l) => {
      const it = items[l.item];
      return {
        kind: "article" as const,
        itemId: it.id,
        itemKind: it.kind,
        designation: l.text ?? it.designation,
        description: null,
        quantityX1000: Math.round(l.qty * 1000),
        unit: it.unit as "u",
        unitPriceCents: l.price ?? it.price,
        discountBp: 0,
        taxRateId: rate.id,
        unitCostCents: null,
      };
    });
  const draft = async (type: "devis" | "facture", c: { id: string; siteId: string | null }, subject: string, ls: Line[], extra: { workStartDate?: string; serviceDate?: string } = {}) => {
    const id = crypto.randomUUID();
    await saveDraft(ctx, {
      id,
      type,
      clientId: c.id,
      siteId: c.siteId,
      subject,
      validUntil: null,
      workStartDate: extra.workStartDate ?? null,
      workDuration: type === "devis" ? "1 journée" : null,
      serviceDate: extra.serviceDate ?? null,
      purchaseOrderRef: null,
      publicNotes: null,
      internalNotes: null,
      options: [],
      lines: lines(ls),
    });
    return id;
  };
  const pay = (documentId: string, paidOn: string, amountCents: number, method: string) =>
    addPayment(ctx, paymentRecordInput.parse({ documentId, paidOn, amount: (amountCents / 100).toFixed(2).replace(".", ","), method }));
  const ttc = async (id: string) => (await withTenant(orgId, (tx) => tx.query.documents.findFirst({ where: (d, { eq: e }) => e(d.id, id), columns: { totalTtcCents: true } })))!.totalTtcCents;

  // Les actions enregistrent « maintenant » : on recale les dates pour une histoire cohérente.
  const answeredOn = (id: string, when: Date) =>
    withTenant(orgId, async (tx) => {
      await tx.update(documents).set({ respondedAt: when }).where(eq(documents.id, id));
      await tx.update(documentSignatures).set({ signedAt: when }).where(eq(documentSignatures.documentId, id));
    });
  const doneOn = (id: string, start: Date, signed: Date) => withTenant(orgId, (tx) => tx.update(interventions).set({ startedAt: start, signedAt: signed }).where(eq(interventions.id, id)));

  // Il y a 160 jours : entretien semestriel de l'hôtel, payé.
  const fHotel = await draft("facture", hotel, "Entretien semestriel des cassettes et du gainable", [{ item: "entretien", qty: 3, price: 18000, text: "Entretien d'une unité intérieure (nettoyage, contrôle)" }, { item: "depl", qty: 1 }], { serviceDate: day(-160) });
  await finalizeDocument(ctx, fHotel, { at: at(-158) });
  await cost(fHotel, { kind: "main_oeuvre", userId: jordan, on: day(-160), quantity: "4" });
  await cost(fHotel, { kind: "deplacement", label: "Carburant et péage", on: day(-160), unitCost: "18" });
  await pay(fHotel, day(-150), await ttc(fHotel), "virement");

  // Il y a 50 jours : devis refusé.
  const dCeleste = await draft("devis", celeste, "Climatisation du séjour", [{ item: "daikin35", qty: 1 }, { item: "pose", qty: 1 }, { item: "liaison", qty: 4 }, { item: "mes", qty: 1 }]);
  await finalizeDocument(ctx, dCeleste, { at: at(-50) });
  await refuseQuote(ctx, dCeleste);
  await answeredOn(dCeleste, at(-45));

  // Il y a 45 jours : dépannage facturé, échéance dépassée (relance impayé).
  const fKine = await draft("facture", kine, "Dépannage : recherche de fuite et recharge", [{ item: "mo", qty: 2.5 }, { item: "r32", qty: 0.8 }, { item: "depl", qty: 1 }], { serviceDate: day(-46) });
  await finalizeDocument(ctx, fKine, { at: at(-45) });
  await cost(fKine, { kind: "main_oeuvre", userId: ownerId, on: day(-46), quantity: "2,5" });
  await cost(fKine, { kind: "materiel", label: "Fluide R32 (0,8 kg)", on: day(-46), quantity: "0,8", unitCost: "38" });

  // Il y a 40 jours : devis accepté, posé il y a 25 jours, facturé et payé (chantier rentable).
  const dLacroix = await draft("devis", lacroix, "Installation de 2 splits muraux Daikin", [
    { item: "daikin25", qty: 1 },
    { item: "daikin35", qty: 1 },
    { item: "pose", qty: 2 },
    { item: "liaison", qty: 9 },
    { item: "goulotte", qty: 6 },
    { item: "support", qty: 2 },
    { item: "mes", qty: 1 },
  ]);
  await finalizeDocument(ctx, dLacroix, { at: at(-40) });
  await acceptQuote(ctx, dLacroix, { signerName: "Jean-Claude Lacroix", image: fakeSignaturePng(2), attestation: false, via: "papier" });
  await answeredOn(dLacroix, at(-35, "18:00"));

  await savePurchaseInvoice(
    ctx,
    purchaseInvoiceInput.parse({ supplierId: grossiste, supplierNumber: "FA-DEMO-1042", invoiceDate: day(-30), dueDate: day(0), totalHt: "1395,00", totalTax: "118,58", category: "materiel", documentId: dLacroix }),
  );
  await savePurchaseInvoice(ctx, purchaseInvoiceInput.parse({ supplierId: elec, supplierNumber: "EP-DEMO-0815", invoiceDate: day(-10), dueDate: day(35), totalHt: "86,40", totalTax: "7,34", category: "materiel", documentId: dLacroix }));

  const iLacroix = crypto.randomUUID();
  await saveIntervention(
    ctx,
    interventionInput.parse({ id: iLacroix, clientId: lacroix.id, siteId: lacroix.siteId, documentId: dLacroix, type: "installation", title: "Pose de 2 splits muraux", start: slot(-25, "07:30"), durationMinutes: 420, technicianIds: [ownerId, jordan], equipmentIds: lacroixEq }),
  );
  await saveReport(ctx, {
    id: iLacroix,
    report: "Pose des deux unités intérieures et du support du groupe extérieur. Liaisons tirées sous goulotte, tirage au vide 30 min, ouverture des vannes, essais en froid : soufflage à 9 °C.",
    recommendations: "Nettoyer les filtres tous les 2 mois. Premier entretien conseillé dans 1 an.",
    equipmentNotes: [],
  });
  await saveFluidRecord(
    ctx,
    fluidRecordInput.parse({
      interventionId: iLacroix,
      equipmentId: lacroixEq[1],
      natures: ["mise_en_service"],
      chargedVirgin: "0,3",
      chargedRecycled: "0",
      chargedRegenerated: "0",
      recoveredTreatment: "0",
      recoveredReuse: "0",
      chargeCylinderId: r32Bottle,
      observations: "Complément de charge pour 7 m de liaison.",
    }),
  );
  await signIntervention(ctx, iLacroix, { signerName: "Jean-Claude Lacroix", image: fakeSignaturePng(1), clientAbsent: false });
  await doneOn(iLacroix, at(-25, "07:40"), at(-25, "15:20"));
  await finishIntervention(ctx, iLacroix, { at: at(-25, "15:30") });
  await cost(dLacroix, { kind: "location", label: "Location nacelle (demi-journée)", on: day(-25), unitCost: "90" });

  const fLacroix = (await createInvoiceFromQuote(ctx, dLacroix)).id;
  await finalizeDocument(ctx, fLacroix, { at: at(-20) });
  await pay(fLacroix, day(-15), await ttc(fLacroix), "virement");

  // Il y a 12 jours : devis envoyé, sans réponse (relance devis).
  const dHibiscus = await draft("devis", hibiscus, "Remplacement de la cassette du hall d'entrée", [{ item: "cassette", qty: 1 }, { item: "mo", qty: 6 }, { item: "liaison", qty: 12 }, { item: "mes", qty: 1 }]);
  await finalizeDocument(ctx, dHibiscus, { at: at(-12) });

  // Il y a 6 jours : devis accepté, acompte de 30 % payé, pose dans 2 jours.
  const dBernier = await draft("devis", bernier, "Climatisation de 2 chambres", [{ item: "atlantic25", qty: 2 }, { item: "pose", qty: 2 }, { item: "liaison", qty: 6 }, { item: "support", qty: 1 }, { item: "mes", qty: 1 }], { workStartDate: work[2] });
  await finalizeDocument(ctx, dBernier, { at: at(-6) });
  await acceptQuote(ctx, dBernier, { signerName: "Nadège Bernier", image: fakeSignaturePng(3), attestation: false, via: "papier" });
  await answeredOn(dBernier, at(-6, "17:00"));
  const aBernier = (await createDeposit(ctx, dBernier, 30)).id;
  await finalizeDocument(ctx, aBernier, { at: at(-5) });
  await pay(aBernier, day(-4), await ttc(aBernier), "carte");

  // Commande fournisseur pour le chantier Bernier.
  const order = crypto.randomUUID();
  await saveOrderDraft(
    ctx,
    purchaseOrderDraftInput.parse({
      id: order,
      supplierId: grossiste,
      expectedDate: day(1),
      deliveryAddress: `${DEMO_ORG.addressLine1}\n${DEMO_ORG.postalCode} ${DEMO_ORG.city}`,
      lines: [{ itemId: items.atlantic25.id, designation: items.atlantic25.designation, supplierRef: "TAKAO-M2", quantityX1000: 1000, unit: "u", unitCostCents: 43000 }],
    }),
  );
  await sendOrder(ctx, order);
  await savePurchaseInvoice(ctx, purchaseInvoiceInput.parse({ supplierId: grossiste, supplierNumber: "FA-DEMO-1077", invoiceDate: day(-3), dueDate: day(27), totalHt: "918,00", totalTax: "78,03", category: "materiel", documentId: dBernier }));

  // Brouillon en cours.
  await draft("devis", boulangerie, "Climatisation du laboratoire de pâtisserie", [{ item: "daikin35", qty: 2 }, { item: "pose", qty: 2 }, { item: "liaison", qty: 10 }, { item: "goulotte", qty: 8 }, { item: "mes", qty: 1 }]);

  // Contrats d'entretien.
  const cHotel = crypto.randomUUID();
  await saveContract(ctx, {
    ...contractInput.parse({ clientId: hotel.id, siteId: hotel.siteId, title: "Entretien semestriel climatisation", startOn: day(-170), tacitRenewal: "on", visitEveryMonths: "6", nextVisitOn: day(20), billing: "periodique", price: "690", billEveryMonths: "6", taxRateId: rate.id, nextInvoiceOn: day(-1), equipmentIds: hotelEq }),
    id: cHotel,
  });
  await saveContract(ctx, {
    ...contractInput.parse({ clientId: kine.id, siteId: kine.siteId, title: "Entretien annuel du gainable", startOn: day(-335), endOn: day(30), visitEveryMonths: "12", nextVisitOn: day(30), billing: "periodique", price: "180", billEveryMonths: "12", taxRateId: rate.id, nextInvoiceOn: day(30), equipmentIds: [kineEq] }),
    id: crypto.randomUUID(),
  });

  // Visite passée de l'hôtel (contrat), terminée.
  const iHotel = crypto.randomUUID();
  await saveIntervention(ctx, interventionInput.parse({ id: iHotel, clientId: hotel.id, siteId: hotel.siteId, contractId: cHotel, type: "entretien", title: "Visite d'entretien semestrielle", start: slot(-160, "08:00"), durationMinutes: 240, technicianIds: [jordan], equipmentIds: hotelEq }));
  await saveReport(ctx, { id: iHotel, report: "Nettoyage des filtres et des batteries, contrôle des évacuations de condensats, relevé des températures de soufflage. RAS.", recommendations: null, equipmentNotes: [] });
  await signIntervention(ctx, iHotel, { signerName: "Patrick Vainqueur", image: fakeSignaturePng(4), clientAbsent: false });
  await doneOn(iHotel, at(-160, "08:05"), at(-160, "11:50"));
  await finishIntervention(ctx, iHotel, { at: at(-160, "12:00") });

  // Suivi commercial et trésorerie (lot I).
  await updateFollowUp(ctx, { id: dHibiscus, on: work[1], note: "Le syndic attend l'accord de l'assemblée des copropriétaires." });
  await updateCashBalance(ctx, { balanceCents: 3_842_060, on: day(-2) });
  const monthDay = (d: number) => {
    const next = addMonths(`${T.slice(0, 7)}-01`, 1);
    return `${next.slice(0, 7)}-${String(d).padStart(2, "0")}`;
  };
  for (const [label, amountCents, nextOn, everyMonths] of [
    ["Loyer de l'atelier", 115_000, monthDay(5), 1],
    ["Salaires et charges", 520_000, addDays(monthDay(1), -2), 1],
    ["URSSAF (trimestre)", 230_000, monthDay(15), 3],
    ["Crédit du fourgon", 42_000, monthDay(10), 1],
    ["Assurance décennale", 190_000, addDays(T, 45), 12],
  ] as const) {
    await saveCashItem(ctx, { id: crypto.randomUUID(), label, direction: "sortie", amountCents, nextOn, everyMonths });
  }

  // Planning des prochains jours.
  const plan = (id: string, v: Record<string, unknown>) => saveIntervention(ctx, interventionInput.parse({ id, ...v }));
  await plan(crypto.randomUUID(), { clientId: durand.id, siteId: durand.siteId, type: "entretien", title: "Entretien du split de la chambre", start: wslot(0, "08:00"), durationMinutes: 90, technicianIds: [jordan] });
  const iKine = crypto.randomUUID();
  await plan(iKine, { clientId: kine.id, siteId: kine.siteId, type: "depannage", title: "La clim ne refroidit plus", instructions: "Client signale de l'eau sous l'unité intérieure.", start: wslot(0, "14:00"), durationMinutes: 120, technicianIds: [ownerId], equipmentIds: [kineEq] });
  if (work[0] === T) await startIntervention(ctx, iKine);
  await plan(crypto.randomUUID(), { clientId: hotel.id, siteId: hotel.siteId, type: "controle_etancheite", title: "Contrôle d'étanchéité annuel", start: wslot(1, "09:00"), durationMinutes: 180, technicianIds: [jordan], equipmentIds: hotelEq });
  await plan(crypto.randomUUID(), { clientId: bernier.id, siteId: bernier.siteId, documentId: dBernier, type: "installation", title: "Pose de 2 splits Atlantic", start: wslot(2, "07:30"), durationMinutes: 420, technicianIds: [ownerId, jordan] });
  await plan(crypto.randomUUID(), { clientId: boulangerie.id, siteId: boulangerie.siteId, type: "visite", title: "Visite technique du laboratoire", start: wslot(3, "10:00"), durationMinutes: 60, technicianIds: [ownerId] });

  // RH : fiches, coûts horaires datés, pièces suivies, congés.
  const sandra = memberIds[1];
  await initEmployeeProfile(orgId, jordan, { contractType: "cdi", hiredOn: day(-900), position: "Technicien frigoriste" });
  await initEmployeeProfile(orgId, sandra, { contractType: "cdi", hiredOn: day(-500), position: "Secrétaire" });
  await saveEmployeeProfile(
    ctx,
    jordan,
    employeeProfileInput.parse({ fullName: "Jordan Bélair", phone: "0639980011", position: "Technicien frigoriste", qualification: "Ouvrier N3 P1", contractType: "cdi", hiredOn: day(-900), weeklyHours: "35", drivesCompanyVehicle: "on", nationality: "Française", sex: "M" }),
  );
  await addMemberRate(ctx, jordan, memberRateInput.parse({ effectiveFrom: day(-900), gross: "13,50", chargesRate: "38", leaveFundRate: "18" }));
  await addMemberRate(ctx, jordan, memberRateInput.parse({ effectiveFrom: day(-120), gross: "14,20", chargesRate: "38", leaveFundRate: "18" }));
  await addMemberRate(ctx, sandra, memberRateInput.parse({ effectiveFrom: day(-500), hourlyCost: "21" }));
  const doc = (v: Record<string, string>) => saveDoc(ctx, complianceDocInput.parse(v));
  await doc({ scope: "entreprise", type: "adc", number: DEMO_ORG.fluidCapacityCertificate, issuer: "Organisme agréé (démo)", category: "I", issuedOn: day(-1500) });
  await doc({ scope: "entreprise", type: "decennale", number: "DEC-DEMO-77", issuer: "Assureur (démo)", issuedOn: day(-340) });
  await doc({ scope: "entreprise", type: "rc_pro", number: "RC-DEMO-12", issuer: "Assureur (démo)", issuedOn: day(-60) });
  await doc({ scope: "membre", userId: jordan, type: "piece_identite", checkedOn: day(-900) });
  await doc({ scope: "membre", userId: jordan, type: "visite_medicale", issuedOn: day(-400) });
  await doc({ scope: "membre", userId: jordan, type: "aptitude_fluides", number: "AA-DEMO-3341", category: "I", issuer: "Organisme évaluateur (démo)", issuedOn: day(-1200) });
  await doc({ scope: "membre", userId: jordan, type: "habilitation_electrique", category: "B1V BR", issuedOn: day(-1080) });
  await doc({ scope: "membre", userId: jordan, type: "carte_btp", number: "BTP-DEMO-0042", expiresOn: day(800) });
  await doc({ scope: "membre", userId: jordan, type: "permis", category: "B", checkedOn: day(-900) });
  await doc({ scope: "membre", userId: sandra, type: "piece_identite", checkedOn: day(-500) });
  const { userId: elecSt } = await createSubcontractor(ctx, subcontractorInput.parse({ companyName: "Élec Caraïbes", specialty: "Électricité", phone: "0690 00 00 01", siret: "732 829 320 00074" }));
  // Adresse fictive de la démo : effacée avec le jeu de données à la remise à zéro.
  await db.update(users).set({ email: `elec.caraibes.${tag}@${FAKE_DOMAIN}` }).where(eq(users.id, elecSt));
  await doc({ scope: "membre", userId: elecSt, type: "urssaf_vigilance", issuedOn: day(-200) });
  await doc({ scope: "membre", userId: elecSt, type: "kbis", issuedOn: day(-30) });
  await doc({ scope: "membre", userId: elecSt, type: "decennale", issuer: "Assureur (démo)", issuedOn: day(-100) });
  await setDocNotApplicable(ctx, { scope: "membre", userId: elecSt }, "adc", true);
  const away = addDays(weekStart(addDays(T, 21)), 0);
  await createLeave(ctx, leaveInput.parse({ userId: jordan, kind: "conges_payes", startOn: away, endOn: addDays(away, 5) }));
  await createLeave({ ...ctx, userId: sandra, permissions: preset("secretariat") }, leaveInput.parse({ kind: "conges_payes", startOn: addDays(away, 14), endOn: addDays(away, 18), comment: "Mariage de ma sœur" }));

  // Matériel : mis à disposition des chantiers, dépenses affectées.
  const { id: groupe } = await saveAsset(ctx, assetInput.parse({ name: "Groupe électrogène 6 kVA", kind: "groupe_electrogene", brand: "Honda EU70is", acquiredOn: day(-700), purchase: "4200", dailyCost: "35" }));
  const { id: kangoo } = await saveAsset(ctx, assetInput.parse({ name: "Kangoo blanc", kind: "vehicule", identifier: "FG-123-AB", brand: "Renault Kangoo", acquiredOn: day(-1100), purchase: "18500", dailyCost: "25" }));
  await saveAsset(ctx, assetInput.parse({ name: "Station de récupération", kind: "mesure", brand: "Refco", acquiredOn: day(-800), purchase: "1150", dailyCost: "8" }));
  const book = (v: Record<string, string>) => saveBooking(ctx, bookingInput.parse(v));
  const b1 = await book({ assetId: groupe, documentId: dLacroix, startOn: day(-26), endOn: day(-24) });
  await returnBooking(ctx, b1.id, day(-25));
  await book({ assetId: groupe, documentId: dBernier, startOn: work[2], endOn: addDays(work[2], 3) });
  await book({ assetId: kangoo, documentId: dLacroix, startOn: day(-26), endOn: day(-25) });
  await book({ assetId: kangoo, documentId: dBernier, startOn: work[2], endOn: work[2] });
  for (const [n, ht, kind] of [
    [-75, "62,40", "carburant"],
    [-48, "58,90", "carburant"],
    [-21, "64,10", "carburant"],
    [-90, "289,00", "entretien"],
    [-15, "412,50", "reparation"],
  ] as const) {
    await savePurchaseInvoice(ctx, purchaseInvoiceInput.parse({ newSupplierName: kind === "carburant" ? "Station du Raizet" : "Garage des Abymes", receiptKind: "ticket", invoiceDate: day(n), totalHt: ht, category: "vehicule", assetId: kangoo, expenseKind: kind }));
  }
  await savePurchaseInvoice(ctx, purchaseInvoiceInput.parse({ newSupplierName: "Station du Raizet", receiptKind: "ticket", invoiceDate: day(-24), totalHt: "38,00", category: "outillage", assetId: groupe, expenseKind: "carburant" }));

  // Notifications : celles produites en remplissant la démo n'ont pas de sens (« nouvelle
  // intervention » d'il y a six mois) ; on garde quelques alertes réalistes pour la présentation.
  await db.delete(notifications).where(eq(notifications.orgId, orgId));
  const names = await memberNames(orgId, [sandra]);
  const ago = (min: number) => new Date(Date.now() - min * 60_000);
  await db.insert(notifications).values([
    { userId: ownerId, orgId, type: "conge_demande", title: `Demande de congé : ${names.get(sandra) ?? "Sandra"}`, body: "Congés payés, mariage de sa sœur.", url: `/equipe/${sandra}?onglet=conges`, createdAt: ago(35) },
    { userId: ownerId, orgId, type: "devis_signe", title: "Devis signé : Nadège Bernier", body: "Climatisation de 2 chambres, signé sur papier.", url: `/documents/${dBernier}`, createdAt: ago(60 * 26) },
    { userId: jordan, orgId, type: "demain", title: "Demain : 1 intervention", body: "Contrôle d'étanchéité annuel à 9:00. Ouvrez l'appli en wifi ce soir pour préparer votre journée.", url: "/planning", createdAt: ago(60 * 14) },
  ]);
}
