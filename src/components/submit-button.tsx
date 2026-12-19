"use client";

import { useFormStatus } from "react-dom";
import { useOffline } from "next/offline";
import { buttonStyles, cx } from "./ui";

/** Bouton d'envoi : indique l'enregistrement en cours, et l'attente de réseau hors ligne. */
export function SubmitButton({
  children,
  pendingLabel = "Enregistrement…",
  variant = "primary",
  className,
  confirm,
  formAction,
  name,
  value,
}: {
  children: React.ReactNode;
  pendingLabel?: string;
  variant?: keyof typeof buttonStyles;
  className?: string;
  /** Message de confirmation avant envoi (actions irréversibles). */
  confirm?: string;
  /** Action propre à ce bouton (formulaire à plusieurs boutons). */
  formAction?: (formData: FormData) => void | Promise<void>;
  /** Bouton qui transmet son intention (plusieurs boutons pour un même formulaire). */
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  const offline = useOffline();
  return (
    <button
      type="submit"
      disabled={pending}
      formAction={formAction}
      name={name}
      value={value}
      className={cx(buttonStyles[variant], className)}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {pending ? (offline ? "En attente du réseau…" : pendingLabel) : children}
    </button>
  );
}
