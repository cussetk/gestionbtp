"use client";

import { useRef, useState, useTransition } from "react";
import { FormError, buttonStyles, cx } from "../ui";
import { SignaturePad, type SignaturePadHandle } from "./signature-pad";

export type SignaturePayloadInput = {
  signerName: string;
  image: string | null;
  attestation: boolean;
  accepted: true;
};

/** Accord du client sur un devis : nom, « Bon pour accord », mention taux réduit, signature. */
export function SignatureForm({
  defaultName,
  attestationText,
  submitLabel = "Signer le devis",
  paper = false,
  onSubmit,
}: {
  defaultName?: string;
  attestationText: string | null;
  submitLabel?: string;
  /** Signé sur papier : pas de tracé à l'écran. */
  paper?: boolean;
  onSubmit: (p: SignaturePayloadInput) => Promise<{ ok: boolean; error?: string }>;
}) {
  const pad = useRef<SignaturePadHandle>(null);
  const [name, setName] = useState(defaultName ?? "");
  const [accepted, setAccepted] = useState(false);
  const [attestation, setAttestation] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit() {
    setError(null);
    if (!name.trim()) return setError("Indiquez le nom du signataire.");
    if (!accepted) return setError("Cochez « Bon pour accord ».");
    if (attestationText && !attestation) return setError("Cochez l'attestation pour bénéficier du taux réduit de TVA.");
    const image = paper ? null : (pad.current?.toDataUrl() ?? null);
    if (!paper && !image) return setError("Signez dans le cadre.");
    start(async () => {
      const res = await onSubmit({ signerName: name.trim(), image, attestation, accepted: true });
      if (!res.ok) setError(res.error ?? "Signature impossible.");
    });
  }

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">Nom et prénom du signataire</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </label>
      <label className="flex items-start gap-3 text-[15px]">
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-brand-600" />
        <span>
          <span className="font-bold">Bon pour accord.</span> Devis reçu avant l&apos;exécution des travaux ; j&apos;en accepte le contenu, le prix et les conditions.
        </span>
      </label>
      {attestationText && (
        <label className="flex items-start gap-3 rounded-xl bg-sky-50 p-3 text-sm ring-1 ring-sky-100">
          <input type="checkbox" checked={attestation} onChange={(e) => setAttestation(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-brand-600" />
          <span>
            <span className="block font-bold">Attestation pour le taux réduit de TVA</span>
            {attestationText}
          </span>
        </label>
      )}
      {!paper && <SignaturePad ref={pad} label="Signature du client" />}
      <FormError message={error ?? undefined} />
      <button type="button" onClick={submit} disabled={pending} className={cx(buttonStyles.primary, "w-full")}>
        {pending ? "Enregistrement…" : submitLabel}
      </button>
    </div>
  );
}
