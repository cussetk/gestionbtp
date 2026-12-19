"use client";

import { useActionState } from "react";
import { saveSegmentAction, type FormState } from "@/app/admin/data-actions";
import type { SegmentCriteria } from "@/lib/segments";
import { SubmitButton } from "../submit-button";
import { Field, FormError, TextInput } from "../ui";
import { SegmentBuilder, type SegmentOptions } from "./segment-builder";

export function SegmentForm({ id, name, criteria, options }: { id?: string; name?: string; criteria: SegmentCriteria; options: SegmentOptions }) {
  const [state, action] = useActionState<FormState, FormData>(saveSegmentAction, {});
  return (
    <form action={action} className="space-y-4">
      {id && <input type="hidden" name="id" value={id} />}
      <FormError message={state.error} />
      <div className="max-w-xl">
        <Field label="Nom du segment" name="name" error={state.errors?.name}>
          <TextInput name="name" defaultValue={name ?? ""} placeholder="Ex. Payants Guadeloupe avec parc Daikin" error={state.errors?.name} />
        </Field>
      </div>
      <SegmentBuilder initial={criteria} options={options} />
      <div className="flex flex-wrap gap-2">
        <SubmitButton pendingLabel="Enregistrement…">Enregistrer le segment</SubmitButton>
        <SubmitButton variant="secondary" name="then" value="annonce" pendingLabel="…">
          Enregistrer et écrire une annonce
        </SubmitButton>
      </div>
    </form>
  );
}
