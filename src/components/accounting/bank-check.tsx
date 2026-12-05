"use client";

import { useOptimistic, useTransition } from "react";
import { toggleBankCheckAction } from "@/app/(app)/comptabilite/actions";

/** Case « vu sur le relevé » : pointage d'un règlement. */
export function BankCheck({ kind, id, checked, label }: { kind: "client" | "fournisseur"; id: string; checked: boolean; label: string }) {
  const [value, setValue] = useOptimistic(checked);
  const [, start] = useTransition();
  return (
    <label className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
      <input
        type="checkbox"
        className="size-5 accent-brand-600"
        checked={value}
        aria-label={`Pointé sur le relevé : ${label}`}
        onChange={(e) => {
          const next = e.target.checked;
          start(async () => {
            setValue(next);
            await toggleBankCheckAction(kind, id, next);
          });
        }}
      />
    </label>
  );
}
