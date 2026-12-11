"use server";

import { stopOnboardingEmails } from "@/server/onboarding";

export async function stopTipsAction(_prev: { done?: boolean; error?: string }, form: FormData): Promise<{ done?: boolean; error?: string }> {
  const org = await stopOnboardingEmails(String(form.get("o") ?? ""), String(form.get("t") ?? ""));
  return org ? { done: true } : { error: "Ce lien n'est pas valide. Répondez « stop » à l'e-mail reçu, nous arrêterons les envois." };
}
