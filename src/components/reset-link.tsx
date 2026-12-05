"use client";

import { useActionState, useState } from "react";
import { whatsappLink } from "@/lib/text";
import { Icon, buttonStyles, cx } from "./ui";
import { SubmitButton } from "./submit-button";

type State = { url?: string; name?: string; phone?: string | null; error?: string; at?: number };

/**
 * Crée un lien de réinitialisation du mot de passe et l'affiche avec « Copier » et « WhatsApp » :
 * l'application n'envoie pas d'e-mail, la personne reçoit le lien par le canal de votre choix.
 */
export function ResetLinkPanel({ action, fields, who }: { action: (prev: State, form: FormData) => Promise<State>; fields: Record<string, string>; who: string }) {
  const [state, run] = useActionState<State, FormData>(action, {});
  const [copied, setCopied] = useState<number | null>(null);
  const message = state.url ? `Bonjour ${state.name?.split(" ")[0] ?? ""}, voici le lien pour choisir un nouveau mot de passe ClimTerrain (valable 24 h, une seule fois) : ${state.url}` : "";
  const wa = state.url ? whatsappLink(state.phone ?? null, message) : null;
  return (
    <div className="space-y-2">
      <form action={run}>
        {Object.entries(fields).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <SubmitButton variant="secondary" className="w-full sm:w-auto" pendingLabel="Création du lien…">
          <Icon name="key" className="size-4" /> Lien pour un nouveau mot de passe
        </SubmitButton>
      </form>
      {state.error && <p className="text-sm font-medium text-red-700">{state.error}</p>}
      {state.url && (
        <div className="space-y-2 rounded-xl bg-brand-50 p-3 ring-1 ring-brand-200">
          <p className="text-sm text-slate-700">
            Transmettez ce lien à {who} : valable 24 h, une seule fois. Ses sessions ouvertes seront fermées quand le mot de passe changera.
          </p>
          <p className="break-all rounded-lg bg-white px-3 py-2 font-mono text-xs ring-1 ring-slate-200">{state.url}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={cx(buttonStyles.secondary, "min-h-10 px-4 text-sm")}
              onClick={() => {
                navigator.clipboard?.writeText(message).then(() => setCopied(state.at ?? 0), () => {});
              }}
            >
              {copied === state.at ? "Copié" : "Copier le message"}
            </button>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className={cx(buttonStyles.whatsapp, "min-h-10 px-4 text-sm")}>
                <Icon name="whatsapp" className="size-4" /> WhatsApp
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
