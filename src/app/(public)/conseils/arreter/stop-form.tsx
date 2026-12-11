"use client";

import { useActionState } from "react";
import { FormError, Icon } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { stopTipsAction } from "./actions";

export function StopForm({ o, t }: { o: string; t: string }) {
  const [state, action] = useActionState(stopTipsAction, {});
  if (state.done) {
    return (
      <p className="flex items-center justify-center gap-2 font-bold text-emerald-700" role="status">
        <Icon name="check" /> C&apos;est noté : vous ne recevrez plus ces conseils.
      </p>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="o" value={o} />
      <input type="hidden" name="t" value={t} />
      <SubmitButton className="w-full">Ne plus recevoir les conseils</SubmitButton>
      <FormError message={state.error} />
    </form>
  );
}
