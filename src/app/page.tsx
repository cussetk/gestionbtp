import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentSession } from "@/lib/session";
import { hasDashboard } from "@/lib/dashboard";
import { SalesPage } from "@/components/vente/sales-page";

export const metadata: Metadata = {
  title: { absolute: "ClimTerrain : le logiciel de gestion des climaticiens" },
  description:
    "Devis, factures, interventions, fluides frigorigènes et CERFA 15497, contrats d'entretien et trésorerie, sur téléphone. Essai gratuit de 14 jours, sans carte bancaire.",
};

export default async function Home() {
  const session = await currentSession();
  // Visiteur : page de vente (essai gratuit). Connecté : son point d'entrée habituel.
  if (!session) return <SalesPage />;
  if (session.orgStatus !== "active") redirect("/en-attente");
  // Le patron et le bureau arrivent sur le tableau de bord ; un technicien sur ses interventions.
  const perms: readonly string[] = session.permissions;
  // Le comptable (accès en lecture) arrive directement dans son espace.
  if (perms.includes("compta.acces") && !perms.includes("devis.modifier") && !perms.includes("factures.emettre")) redirect("/comptabilite");
  if (hasDashboard(perms)) redirect("/tableau-de-bord");
  redirect(perms.includes("interventions.realiser") || perms.includes("planning.tous") ? "/planning" : "/clients");
}
