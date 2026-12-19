"use client";

import { useActionState, type ReactNode } from "react";
import type { ActState } from "@/app/admin/gestion-actions";
import { FormError, cx } from "../ui";

export function OkMessage({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200">
      {text}
    </p>
  );
}

/**
 * Formulaire branché sur une action « (état, données) → état » : message de réussite ou
 * d'erreur au-dessus, erreurs de champ transmises aux enfants.
 */
export function ActionForm({
  action,
  children,
  className,
  messages = "top",
}: {
  action: (s: ActState, f: FormData) => Promise<ActState>;
  children: ReactNode | ((s: ActState) => ReactNode);
  className?: string;
  messages?: "top" | "bottom" | "none";
}) {
  const [state, run] = useActionState<ActState, FormData>(action, {});
  const msg = messages !== "none" && (
    <>
      <OkMessage text={state.ok} />
      <FormError message={state.error} />
    </>
  );
  return (
    <form action={run} className={cx("space-y-3", className)}>
      {messages === "top" && msg}
      {typeof children === "function" ? children(state) : children}
      {messages === "bottom" && msg}
    </form>
  );
}
