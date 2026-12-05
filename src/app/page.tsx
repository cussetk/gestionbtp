import { redirect } from "next/navigation";
import { currentSession } from "@/lib/session";
import { hasDashboard } from "@/lib/dashboard";

export default async function Home() {
  const session = await currentSession();
  if (!session) redirect("/connexion");
  if (session.orgStatus !== "active") redirect("/en-attente");
  // Le patron et le bureau arrivent sur le tableau de bord ; un technicien sur ses interventions.
  const perms: readonly string[] = session.permissions;
  // Le comptable (accès en lecture) arrive directement dans son espace.
  if (perms.includes("compta.acces") && !perms.includes("devis.modifier") && !perms.includes("factures.emettre")) redirect("/comptabilite");
  if (hasDashboard(perms)) redirect("/tableau-de-bord");
  redirect(perms.includes("interventions.realiser") || perms.includes("planning.tous") ? "/planning" : "/clients");
}
