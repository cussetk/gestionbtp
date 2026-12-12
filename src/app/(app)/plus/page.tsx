import { hasDashboard } from "@/lib/dashboard";
import type { Metadata } from "next";
import Link from "@/components/link";
import { requireActiveSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { Icon, PageHeader, cx, type IconName } from "@/components/ui";
import { SignOutButton } from "@/components/sign-out-button";

export const metadata: Metadata = { title: "Plus" };

type Entry = { href: string; label: string; hint: string; icon: IconName; ready: boolean; show: boolean };

export default async function MorePage() {
  const session = await requireActiveSession();
  const entries: Entry[] = [
    { href: "/tableau-de-bord", label: "Tableau de bord", hint: "Chiffres du mois, devis à suivre, alertes", icon: "home", ready: true, show: hasDashboard(session.permissions) },
    { href: "/pipeline", label: "Pipeline des devis", hint: "Où en est chaque devis, qui relancer", icon: "funnel", ready: true, show: can(session, "devis.voir") },
    { href: "/factures", label: "Factures", hint: "Factures, acomptes, avoirs et règlements", icon: "receipt", ready: true, show: can(session, "factures.voir") },
    { href: "/tresorerie", label: "Trésorerie", hint: "Solde prévu sur 13 semaines, charges à venir", icon: "wallet", ready: true, show: can(session, "tresorerie.gerer") },
    { href: "/comptabilite", label: "Comptabilité", hint: "Journaux, TVA, pointage, exports pour le comptable", icon: "book", ready: true, show: can(session, "compta.acces") },
    { href: "/relances", label: "Relances", hint: "Entretiens à proposer, devis sans réponse, impayés", icon: "whatsapp", ready: true, show: can(session, "relances.envoyer") },
    { href: "/contrats", label: "Contrats d'entretien", hint: "Visites régulières et facturation périodique", icon: "clock", ready: true, show: can(session, "contrats.gerer") },
    { href: "/catalogue", label: "Catalogue", hint: "Produits, main-d'œuvre, prestations et prix", icon: "tag", ready: true, show: can(session, "catalogue.voir") },
    { href: "/fournisseurs", label: "Fournisseurs", hint: "Coordonnées et grilles de prix", icon: "building", ready: true, show: can(session, "achats.gerer") },
    { href: "/commandes", label: "Bons de commande", hint: "Commandes fournisseurs et réceptions", icon: "truck", ready: true, show: can(session, "achats.gerer") },
    { href: "/factures-achat", label: "Factures d'achat", hint: "Factures fournisseurs à payer, rattachées aux chantiers", icon: "receipt", ready: true, show: can(session, "achats.gerer") },
    { href: "/stock", label: "Stock", hint: "Dépôt, numéros de série, ventes par produit", icon: "archive", ready: true, show: can(session, "stock.gerer") },
    { href: "/chantiers", label: "Chantiers et rentabilité", hint: "Vendu, coûts réels et marge de chaque chantier", icon: "chart", ready: true, show: can(session, "chantiers.rentabilite") },
    { href: "/equipe", label: "Mon équipe", hint: "Sous-comptes et autorisations", icon: "badge", ready: true, show: can(session, "equipe.gerer") },
    { href: "/admin", label: "Espace gestionnaire", hint: "Valider et gérer les comptes", icon: "shield", ready: true, show: session.isPlatformAdmin },
    { href: "/reglages", label: "Réglages de l'entreprise", hint: "TVA, numérotation, mise en page des documents", icon: "settings", ready: true, show: can(session, "reglages.gerer") },
    { href: "/planning", label: "Planning", hint: "Interventions de l'équipe", icon: "calendar", ready: true, show: can(session, "planning.tous") || can(session, "interventions.realiser") },
    { href: "/parc", label: "Parc d'équipements", hint: "Climatiseurs posés, QR codes, contrôles d'étanchéité", icon: "box", ready: true, show: can(session, "clients.voir") },
    { href: "/fluides", label: "Fluides frigorigènes", hint: "Bouteilles, registre, bilan annuel", icon: "drop", ready: true, show: can(session, "fluides.registre") },
  ];
  return (
    <div className="lg:max-w-3xl">
      <PageHeader title="Plus" subtitle={session.orgName} />
      <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        {entries
          .filter((e) => e.show)
          .map((e) => {
            const inner = (
              <>
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">
                  <Icon name={e.icon} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{e.label}</span>
                  <span className="block text-sm text-slate-500">{e.ready ? e.hint : `${e.hint} · bientôt`}</span>
                </span>
                {e.ready && <Icon name="chevron" className="size-5 text-slate-400" />}
              </>
            );
            return (
              <li key={e.label}>
                {e.ready ? (
                  <Link href={e.href} className="flex min-h-16 items-center gap-3 px-4 py-3 active:bg-slate-50">
                    {inner}
                  </Link>
                ) : (
                  <div className={cx("flex min-h-16 items-center gap-3 px-4 py-3 opacity-50")}>{inner}</div>
                )}
              </li>
            );
          })}
      </ul>
      <div className="mt-6 flex items-center justify-between rounded-2xl bg-brand-700 px-4 py-2 text-white">
        <span className="text-sm">Se déconnecter</span>
        <SignOutButton />
      </div>
    </div>
  );
}
