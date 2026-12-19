"use client";

import { useActionState, useState } from "react";
import { confirmTwoFactorAction, regenerateCodesAction, verifyTwoFactorAction, type ActState } from "@/app/admin/gestion-actions";
import { SubmitButton } from "../submit-button";
import { Field, FormError, Icon, TextInput, buttonStyles, cx } from "../ui";
import { OkMessage } from "./action-form";

function CodeInput({ error, autoFocus, recovery }: { error?: string; autoFocus?: boolean; recovery?: boolean }) {
  return (
    <TextInput
      name="code"
      error={error}
      inputMode={recovery ? "text" : "numeric"}
      autoComplete="one-time-code"
      autoFocus={autoFocus}
      placeholder={recovery ? "123456 ou abcd-efgh" : "123456"}
      className="input text-center font-mono text-2xl tracking-[0.3em]"
      maxLength={12}
    />
  );
}

/** Codes de secours : affichés une seule fois, à recopier ou imprimer. */
export function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200" data-testid="recovery-codes">
      <p className="font-bold text-amber-950">Codes de secours</p>
      <p className="mt-1 text-sm text-amber-900/80">
        Si vous perdez votre téléphone, chacun de ces codes remplace une fois le code de l&apos;application. Gardez-les hors du téléphone (papier, coffre-fort de mots de passe) : ils ne seront plus affichés.
      </p>
      <ol className="mt-3 grid grid-cols-2 gap-2 font-mono text-base tabular-nums text-slate-900">
        {codes.map((c) => (
          <li key={c} className="rounded-lg bg-white px-3 py-1.5 text-center ring-1 ring-amber-200">
            {c}
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={cx(buttonStyles.secondary, "min-h-10 px-4 text-sm")}
          onClick={() => {
            navigator.clipboard?.writeText(codes.join("\n")).then(() => setCopied(true), () => setCopied(false));
          }}
        >
          <Icon name="copy" className="size-4" />
          {copied ? "Copiés" : "Copier"}
        </button>
        <button type="button" className={cx(buttonStyles.secondary, "min-h-10 px-4 text-sm")} onClick={() => window.print()}>
          Imprimer
        </button>
      </div>
    </div>
  );
}

/** Vérification à l'ouverture de l'espace gestionnaire. */
export function VerifyForm({ next }: { next?: string }) {
  const [state, action] = useActionState<ActState, FormData>(verifyTwoFactorAction, {});
  const [recovery, setRecovery] = useState(false);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <FormError message={state.error} />
      <Field label={recovery ? "Code de l'application ou code de secours" : "Code à 6 chiffres de l'application"} name="code" error={state.errors?.code}>
        <CodeInput error={state.errors?.code} autoFocus recovery={recovery} />
      </Field>
      <SubmitButton className="w-full" pendingLabel="Vérification…">
        Vérifier
      </SubmitButton>
      {!recovery && (
        <button type="button" onClick={() => setRecovery(true)} className="w-full text-center text-sm font-medium text-brand-700 underline-offset-2 hover:underline">
          Téléphone perdu ? Utiliser un code de secours
        </button>
      )}
    </form>
  );
}

/** Activation : QR code, premier code, puis codes de secours. */
export function TwoFactorSetup({ qrSvg, secret, doneHref = "/admin" }: { qrSvg: string; secret: string; doneHref?: string }) {
  const [state, action] = useActionState<ActState, FormData>(confirmTwoFactorAction, {});
  if (state.codes) {
    return (
      <div className="space-y-4">
        <OkMessage text={state.ok} />
        <RecoveryCodes codes={state.codes} />
        {/* Rechargement complet : le menu de l'espace (mise en page) doit apparaître. */}
        <button type="button" onClick={() => window.location.assign(doneHref)} className={cx(buttonStyles.primary, "w-full")}>
          J&apos;ai mis mes codes de côté
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <ol className="space-y-1 text-sm text-slate-700">
        <li>1. Ouvrez une application d&apos;authentification (Google Authenticator, Microsoft Authenticator, 1Password…).</li>
        <li>2. Scannez ce QR code, ou saisissez la clé à la main.</li>
        <li>3. Tapez le code à 6 chiffres affiché.</li>
      </ol>
      <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
        {/* SVG produit côté serveur par la bibliothèque qrcode, à partir de notre propre URI. */}
        <div className="size-[200px] shrink-0 rounded-xl bg-white p-1 ring-1 ring-slate-200" dangerouslySetInnerHTML={{ __html: qrSvg }} />
        <div className="min-w-0 text-sm">
          <p className="text-slate-500">Clé à saisir à la main</p>
          <p className="mt-1 break-all font-mono text-base font-bold tracking-wider text-slate-900" data-testid="totp-secret">
            {secret.match(/.{1,4}/g)?.join(" ")}
          </p>
        </div>
      </div>
      <form action={action} className="space-y-3">
        <FormError message={state.error} />
        <Field label="Code affiché par l'application" name="code" error={state.errors?.code}>
          <CodeInput error={state.errors?.code} />
        </Field>
        <SubmitButton className="w-full" pendingLabel="Activation…">
          Activer la double authentification
        </SubmitButton>
      </form>
    </div>
  );
}

export function RegenerateCodes() {
  const [state, action] = useActionState<ActState, FormData>(regenerateCodesAction, {});
  if (state.codes) {
    return (
      <div className="space-y-3">
        <OkMessage text={state.ok} />
        <RecoveryCodes codes={state.codes} />
      </div>
    );
  }
  return (
    <form action={action}>
      <SubmitButton variant="secondary" pendingLabel="…" className="w-full sm:w-auto">
        Renouveler mes codes de secours
      </SubmitButton>
    </form>
  );
}
