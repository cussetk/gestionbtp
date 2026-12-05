import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentSession } from "@/lib/session";
import { SignInForm } from "../auth-forms";

export const metadata: Metadata = { title: "Connexion" };

export default async function SignInPage({ searchParams }: PageProps<"/connexion">) {
  if (await currentSession()) redirect("/");
  const sp = await searchParams;
  return (
    <>
      <h1 className="mb-4 text-lg font-bold">Connexion</h1>
      {sp.reinitialise === "1" && (
        <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
          Mot de passe enregistré : connectez-vous avec le nouveau.
        </p>
      )}
      <SignInForm />
    </>
  );
}
