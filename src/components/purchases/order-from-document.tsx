"use client";

import { useActionState } from "react";
import { ordersFromDocumentAction, type OrderFromDocState } from "@/app/(app)/commandes/actions";
import { FormError, Icon } from "../ui";
import { SubmitButton } from "../submit-button";

/** « Commander le matériel » : un bon de commande brouillon par fournisseur, à relire avant envoi. */
export function OrderFromDocument({ documentId, hasStock }: { documentId: string; hasStock: boolean }) {
  const [state, action] = useActionState<OrderFromDocState, FormData>(ordersFromDocumentAction, null);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="documentId" value={documentId} />
      <SubmitButton variant="secondary" className="w-full justify-start" pendingLabel="Préparation des commandes…">
        <Icon name="truck" /> Commander le matériel
      </SubmitButton>
      {hasStock && (
        <label className="flex min-h-10 items-center gap-3 px-1 text-sm text-slate-600">
          <input type="checkbox" name="onlyMissing" defaultChecked className="size-5 accent-brand-600" />
          Seulement ce qui manque en stock
        </label>
      )}
      <FormError message={state?.error} />
    </form>
  );
}
