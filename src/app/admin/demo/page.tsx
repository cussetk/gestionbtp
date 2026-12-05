import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/session";
import { listDemoSpaces } from "@/server/demo";
import { formatDate } from "@/lib/dates";
import { Card, PageHeader, SectionTitle } from "@/components/ui";
import { CreateDemoForm, ResetDemoForm } from "@/components/admin-demo";

export const metadata: Metadata = { title: "Espace de démo" };
// La création remplit l'espace (une centaine d'enregistrements) : on laisse le temps.
export const maxDuration = 60;

export default async function DemoPage() {
  const session = await requirePlatformAdmin();
  const spaces = await listDemoSpaces({ userId: session.userId, isPlatformAdmin: session.isPlatformAdmin });
  return (
    <>
      <PageHeader title="Espace de démo" subtitle="Pour présenter l'application à un climaticien" back="/admin" />
      <Card className="space-y-2 text-sm text-slate-700">
        <p>
          Une entreprise fictive en Guadeloupe, déjà remplie : clients, catalogue, devis et factures, chantier rentable, parc, interventions de la semaine,
          contrats d&apos;entretien, fluides, stock et relances.
        </p>
        <p>
          Aucune restriction : l&apos;espace est actif tout de suite et les infos légales manquantes ne bloquent pas l&apos;émission. Chaque PDF porte la mention
          « Démonstration » pour ne jamais passer pour un vrai document.
        </p>
        <p>Connectez-vous avec le compte de démo dans une fenêtre de navigation privée (ou un autre navigateur) pour garder votre propre session.</p>
      </Card>

      {spaces.map((d) => (
        <div key={d.owner?.email ?? d.id}>
          <SectionTitle>{d.name}</SectionTitle>
          <Card className="space-y-3">
            <dl className="grid gap-1 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Compte</dt>
                <dd className="font-medium">{d.owner ? `${d.owner.fullName}, ${d.owner.email}` : "—"}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Données du</dt>
                <dd className="font-medium">{formatDate(d.createdAt, "America/Guadeloupe")}</dd>
              </div>
            </dl>
            <p className="text-sm text-slate-600">Avant une démo, remettez à zéro : les dates (planning, relances, échéances) repartent d&apos;aujourd&apos;hui.</p>
            <ResetDemoForm orgId={d.id} />
          </Card>
        </div>
      ))}

      {spaces.length === 0 && (
        <>
          <SectionTitle>Créer l&apos;espace de démo</SectionTitle>
          <Card>
            <CreateDemoForm />
          </Card>
        </>
      )}
    </>
  );
}
