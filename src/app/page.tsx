import { redirect } from "next/navigation";
import { currentSession } from "@/lib/session";

export default async function Home() {
  const session = await currentSession();
  if (!session) redirect("/connexion");
  if (session.orgStatus !== "active") redirect("/en-attente");
  // Un technicien arrive sur ses interventions ; le bureau sur les clients.
  const perms: readonly string[] = session.permissions;
  redirect(perms.includes("interventions.realiser") && !perms.includes("devis.voir") ? "/planning" : "/clients");
}
