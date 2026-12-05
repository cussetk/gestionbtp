import type { Metadata } from "next";
import Link from "@/components/link";
import { peekPasswordReset } from "@/server/auth";
import { ResetPasswordForm } from "../../auth-forms";

export const metadata: Metadata = { title: "Nouveau mot de passe", robots: { index: false } };

export default async function ResetPage({ params }: PageProps<"/reinitialiser/[token]">) {
  const { token } = await params;
  const who = await peekPasswordReset(token);
  if (!who) {
    return (
      <>
        <h1 className="mb-2 text-lg font-bold">Lien expiré</h1>
        <p className="text-sm text-slate-600">Ce lien a déjà servi ou date de plus de 24 h. Demandez-en un nouveau à la personne qui gère votre entreprise dans ClimTerrain.</p>
        <Link href="/connexion" className="mt-4 inline-block font-bold text-brand-700 underline">
          Retour à la connexion
        </Link>
      </>
    );
  }
  return (
    <>
      <h1 className="mb-1 text-lg font-bold">Nouveau mot de passe</h1>
      <p className="mb-4 text-sm text-slate-600">
        {who.fullName}, {who.email}
      </p>
      <ResetPasswordForm token={token} />
    </>
  );
}
