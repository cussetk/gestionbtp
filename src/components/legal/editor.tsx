import { EDITOR } from "@/lib/legal";

/** Valeur de l'identité de l'éditeur, surlignée tant qu'elle n'est pas renseignée. */
export function Ed({ field, label }: { field: keyof typeof EDITOR; label: string }) {
  const v = EDITOR[field];
  if (v) return <>{v}</>;
  return <mark className="rounded bg-amber-100 px-1 text-amber-900">[{label} à compléter]</mark>;
}

export function EditorBlock() {
  return (
    <p>
      <Ed field="name" label="nom ou raison sociale de l'éditeur" />, <Ed field="legalForm" label="forme juridique" />, SIREN <Ed field="siren" label="SIREN" />, dont
      le siège est situé <Ed field="address" label="adresse" />. Contact : <Ed field="email" label="e-mail de contact" />.
    </p>
  );
}

/** Rappel affiché tant que l'identité de l'éditeur n'est pas renseignée. */
export function DraftNotice() {
  if (EDITOR.name) return null;
  return (
    <p className="mb-5 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
      Version de travail : les passages surlignés restent à compléter et le texte doit être relu par un professionnel du droit avant d&apos;ouvrir la bêta.
    </p>
  );
}
