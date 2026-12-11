import type { Metadata } from "next";
import { StopForm } from "./stop-form";

export const metadata: Metadata = { title: "Conseils par e-mail", robots: { index: false } };

/** Lien de désinscription des e-mails d'accompagnement : un bouton à confirmer (les antivirus de messagerie ouvrent les liens tout seuls). */
export default async function StopTipsPage({ searchParams }: PageProps<"/conseils/arreter">) {
  const sp = await searchParams;
  const o = typeof sp.o === "string" ? sp.o : "";
  const t = typeof sp.t === "string" ? sp.t : "";
  return (
    <div className="text-center">
      <h1 className="mb-2 text-lg font-bold">Conseils de prise en main</h1>
      <p className="mb-5 text-sm text-slate-600">
        Pendant l&apos;essai, nous envoyons 4 e-mails de conseils au plus. Les messages liés à votre compte (mot de passe, sécurité) continueront d&apos;arriver.
      </p>
      <StopForm o={o} t={t} />
    </div>
  );
}
