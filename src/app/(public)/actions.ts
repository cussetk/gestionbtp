"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { requestOrigin } from "@/lib/origin";
import { BillingError, startCheckout } from "@/server/billing";
import { notifyNewSignup, notifySubscriptionRequest, requestSubscription } from "@/server/notify";
import { planByKey, type BillingCycle } from "@/lib/offer";
import { AuthError, consumePasswordReset, signIn, signOut, signUp } from "@/server/auth";
import { clearSessionCookie, readSessionToken, requireSession, setSessionCookie } from "@/lib/session";
import { acceptInvitationInput, fieldErrors, formToObject, passwordResetInput, signInInput, signUpInput } from "@/lib/validation";
import { acceptInvitation } from "@/server/team";

export type AuthState = { errors?: Record<string, string>; values?: Record<string, string> };

export async function signUpAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const values = formToObject(form);
  const parsed = signUpInput.safeParse(values);
  const termsError: Record<string, string> = values.acceptTerms === "on" ? {} : { acceptTerms: "Acceptez les conditions de la bêta pour créer votre espace." };
  if (!parsed.success) return { errors: { ...fieldErrors(parsed.error), ...termsError }, values: { ...values, password: "" } };
  if (values.acceptTerms !== "on") return { errors: termsError, values: { ...values, password: "" } };
  try {
    const { token, expiresAt, orgId } = await signUp(parsed.data, { acceptedTerms: true });
    await setSessionCookie(token, expiresAt);
    const origin = await requestOrigin();
    // Alerte e-mail au gestionnaire, envoyée après la réponse.
    after(() => notifyNewSignup(orgId, origin).catch((e) => console.error("[mail] alerte inscription", e)));
  } catch (err) {
    if (err instanceof AuthError) return { errors: { [err.field ?? "_form"]: err.message }, values: { ...values, password: "" } };
    throw err;
  }
  redirect("/en-attente");
}

export async function signInAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const values = formToObject(form);
  const parsed = signInInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values: { email: values.email ?? "" } };
  try {
    const { token, expiresAt } = await signIn(parsed.data.email, parsed.data.password);
    await setSessionCookie(token, expiresAt);
  } catch (err) {
    if (err instanceof AuthError) return { errors: { _form: err.message }, values: { email: values.email ?? "" } };
    throw err;
  }
  redirect("/");
}

export async function acceptInvitationAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const values = formToObject(form);
  const parsed = acceptInvitationInput.safeParse(values);
  const keep = { fullName: values.fullName ?? "", phone: values.phone ?? "" };
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values: keep };
  try {
    const { token, expiresAt } = await acceptInvitation(parsed.data);
    await setSessionCookie(token, expiresAt);
  } catch (err) {
    if (err instanceof AuthError) return { errors: { _form: err.message }, values: keep };
    throw err;
  }
  redirect("/");
}

export async function signOutAction() {
  await signOut(await readSessionToken());
  await clearSessionCookie();
  redirect("/connexion");
}

export async function resetPasswordAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const values = formToObject(form);
  const parsed = passwordResetInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  try {
    await consumePasswordReset(parsed.data.token, parsed.data.password);
  } catch (err) {
    if (err instanceof AuthError) return { errors: { _form: err.message } };
    throw err;
  }
  redirect("/connexion?reinitialise=1");
}

/** « Je veux continuer après l'essai » : enregistré, puis e-mail au gestionnaire après la réponse. */
export async function requestSubscriptionAction(form: FormData): Promise<void> {
  const session = await requireSession();
  if (session.orgStatus !== "active" || (session.trial.kind !== "running" && session.trial.kind !== "expired")) redirect("/");
  const plan = planByKey(String(form.get("plan") ?? "")) ?? planByKey("pro")!;
  const billing: BillingCycle = form.get("billing") === "annuel" ? "annuel" : "mensuel";
  const users = Math.min(50, Math.max(1, Math.round(Number(form.get("users")) || 1)));
  const choice = { plan: plan.key, billing, users };
  if (!session.subscribeRequestedAt) {
    await requestSubscription(session.orgId, session.fullName, choice);
    const origin = await requestOrigin();
    after(() => notifySubscriptionRequest(session.orgId, session.fullName, origin, choice).catch((e) => console.error("[mail] alerte abonnement", e)));
  }
  redirect("/abonnement");
}

/** Paiement en ligne : ouvre la page de paiement Stripe pour la formule choisie. */
export async function checkoutAction(form: FormData): Promise<void> {
  const session = await requireSession();
  if (session.orgStatus !== "active") redirect("/");
  const plan = planByKey(String(form.get("plan") ?? "")) ?? planByKey("pro")!;
  const billing: BillingCycle = form.get("billing") === "annuel" ? "annuel" : "mensuel";
  const users = Math.min(50, Math.max(1, Math.round(Number(form.get("users")) || 1)));
  let url: string;
  try {
    url = await startCheckout({ orgId: session.orgId, userId: session.userId }, { planKey: plan.key, cycle: billing, users }, await requestOrigin());
  } catch (e) {
    if (e instanceof BillingError) redirect(`/abonnement?erreur=${encodeURIComponent(e.message)}`);
    throw e;
  }
  redirect(url);
}
