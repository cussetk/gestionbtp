import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePlatformAdmin } from "@/lib/session";
import { pendingTwoFactor, twoFactorRequired } from "@/server/admin-security";
import { startTwoFactorAction } from "@/app/admin/gestion-actions";
import { TwoFactorSetup, VerifyForm } from "@/components/admin/two-factor";
import { SubmitButton } from "@/components/submit-button";
import { Card, Icon } from "@/components/ui";

export const metadata: Metadata = { title: "Vérification" };

export default async function AdminVerification() {
  const session = await requirePlatformAdmin();
  const admin = session.admin;
  if (!admin) redirect("/acces-refuse");
  const required = await twoFactorRequired();
  if (admin.twoFactor ? admin.verified : !required) redirect("/admin");
  const pending = admin.twoFactor ? null : await pendingTwoFactor(session.userId);

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-full bg-glacier-950 text-white">
          <Icon name="key" />
        </span>
        <div>
          <h1 className="text-lg font-bold">{admin.twoFactor ? "Vérification" : "Double authentification exigée"}</h1>
          <p className="text-sm text-slate-500">
            {admin.twoFactor ? "Saisissez le code de votre application d'authentification." : "Activez-la pour accéder à l'espace gestionnaire."}
          </p>
        </div>
      </div>
      {admin.twoFactor ? (
        <VerifyForm />
      ) : pending ? (
        <TwoFactorSetup qrSvg={pending.qrSvg} secret={pending.secret} />
      ) : (
        <form action={startTwoFactorAction}>
          <SubmitButton className="w-full" pendingLabel="…">
            Commencer l&apos;activation
          </SubmitButton>
        </form>
      )}
    </Card>
  );
}
