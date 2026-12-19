import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { unsubscribePartners } from "@/server/announcements";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Désinscription", robots: { index: false } };

async function confirm(form: FormData) {
  "use server";
  const ok = await unsubscribePartners(String(form.get("t") ?? ""));
  redirect(`/desinscription?${ok ? "fait=1" : "erreur=1"}`);
}

/** Lien en bas des e-mails d'offres partenaires : confirmation par un bouton (les logiciels
 * anti-spam ouvrent les liens des e-mails ; un simple clic ne doit rien changer). */
export default async function Unsubscribe({ searchParams }: PageProps<"/desinscription">) {
  const sp = await searchParams;
  const t = typeof sp.t === "string" ? sp.t : "";
  if (sp.fait) {
    return (
      <div className="space-y-2 text-center">
        <h1 className="text-lg font-bold">C&apos;est fait</h1>
        <p className="text-sm text-slate-600">Vous ne recevrez plus les offres des partenaires par e-mail. Vous pouvez changer d&apos;avis dans ClimTerrain, menu Notifications, Réglages.</p>
      </div>
    );
  }
  if (sp.erreur || !t) {
    return (
      <div className="space-y-2 text-center">
        <h1 className="text-lg font-bold">Lien invalide</h1>
        <p className="text-sm text-slate-600">Ouvrez ClimTerrain, menu Notifications, Réglages, pour choisir les messages que vous recevez.</p>
      </div>
    );
  }
  return (
    <form action={confirm} className="space-y-4 text-center">
      <input type="hidden" name="t" value={t} />
      <h1 className="text-lg font-bold">Ne plus recevoir les offres des partenaires par e-mail ?</h1>
      <p className="text-sm text-slate-600">Les messages de service (maintenance, sécurité) continueront d&apos;arriver.</p>
      <SubmitButton className="w-full" pendingLabel="…">
        Confirmer
      </SubmitButton>
    </form>
  );
}
