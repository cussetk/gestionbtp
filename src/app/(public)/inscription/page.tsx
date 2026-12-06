import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentSession } from "@/lib/session";
import { SignUpForm } from "../auth-forms";

export const metadata: Metadata = { title: "Essai gratuit de 14 jours" };

export default async function SignUpPage() {
  if (await currentSession()) redirect("/");
  return (
    <>
      <h1 className="mb-1 text-lg font-bold">Démarrer mon essai gratuit de 14 jours</h1>
      <p className="mb-4 text-sm text-slate-500">
        Sans carte bancaire. Nous ouvrons votre espace après un rapide contrôle, en général dans la journée : les 14 jours démarrent à ce moment-là.
      </p>
      <SignUpForm />
    </>
  );
}
