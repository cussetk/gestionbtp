import type { Metadata } from "next";
import Link from "@/components/link";

export const metadata: Metadata = { title: "Mot de passe oublié" };

export default function ForgotPage() {
  return (
    <>
      <h1 className="mb-3 text-lg font-bold">Mot de passe oublié</h1>
      <div className="space-y-3 text-[15px] text-slate-700">
        <p>Pour votre sécurité, un nouveau mot de passe se fait avec un lien personnel, valable 24 heures.</p>
        <p>
          <span className="font-bold">Vous êtes membre d&apos;une équipe :</span> demandez ce lien à la personne qui gère votre entreprise dans ClimTerrain (menu Équipe,
          votre fiche, « Lien pour un nouveau mot de passe »).
        </p>
        <p>
          <span className="font-bold">Vous êtes le responsable de l&apos;entreprise :</span> contactez le support ClimTerrain qui vous a ouvert l&apos;accès ; il vous enverra
          le lien.
        </p>
      </div>
      <Link href="/connexion" className="mt-6 inline-block font-bold text-brand-700 underline">
        Retour à la connexion
      </Link>
    </>
  );
}
