"use client";

import { useState } from "react";
import { addAdminAction, disableOwnTwoFactorAction, removeAdminAction, requireTwoFactorAction, resetAdminTwoFactorAction, setAdminRoleAction } from "@/app/admin/gestion-actions";
import { ADMIN_ROLES, type AdminRole } from "@/lib/admin-roles";
import { SubmitButton } from "../submit-button";
import { Field, TextInput, buttonStyles, cx } from "../ui";
import { ActionForm } from "./action-form";

const ROLES = Object.entries(ADMIN_ROLES) as [AdminRole, (typeof ADMIN_ROLES)[AdminRole]][];

export function AddAdminForm() {
  return (
    <ActionForm action={addAdminAction}>
      {(s) => (
        <>
          <Field label="E-mail de son compte ClimTerrain" name="email" error={s.errors?.email}>
            <TextInput name="email" type="email" autoComplete="off" placeholder="prenom@exemple.fr" error={s.errors?.email} key={s.at} />
          </Field>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-slate-700">Rôle</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {ROLES.map(([k, r]) => (
                <label key={k} className="flex cursor-pointer gap-2 rounded-xl p-3 ring-1 ring-slate-200 has-[:checked]:bg-brand-50 has-[:checked]:ring-brand-400">
                  <input type="radio" name="role" value={k} defaultChecked={k === "support"} className="mt-1" />
                  <span>
                    <span className="block text-sm font-bold">{r.label}</span>
                    <span className="block text-xs text-slate-500">{r.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <SubmitButton pendingLabel="Ajout…">Donner l&apos;accès</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

/** Rôle, double authentification et retrait d'un gestionnaire. */
export function AdminRowActions({ userId, role, twoFactor, self }: { userId: string; role: AdminRole; twoFactor: boolean; self: boolean }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="space-y-2">
      <ActionForm action={setAdminRoleAction} className="flex flex-wrap items-center gap-2 space-y-0" messages="bottom">
        <input type="hidden" name="userId" value={userId} />
        <select name="role" defaultValue={role} aria-label="Rôle" className="input min-h-10 w-auto py-1.5 text-sm">
          {ROLES.map(([k, r]) => (
            <option key={k} value={k}>
              {r.label}
            </option>
          ))}
        </select>
        <SubmitButton variant="secondary" className="min-h-10 px-4 text-sm" pendingLabel="…">
          Changer
        </SubmitButton>
      </ActionForm>
      {!self && (
        <div className="flex flex-wrap gap-2">
          {twoFactor && (
            <ActionForm action={resetAdminTwoFactorAction} messages="bottom" className="space-y-1">
              <input type="hidden" name="userId" value={userId} />
              <SubmitButton variant="secondary" className="min-h-10 px-4 text-sm" pendingLabel="…">
                Réinitialiser sa 2FA
              </SubmitButton>
            </ActionForm>
          )}
          {confirm ? (
            <ActionForm action={removeAdminAction} messages="bottom" className="flex flex-wrap items-center gap-2 space-y-0">
              <input type="hidden" name="userId" value={userId} />
              <button type="button" onClick={() => setConfirm(false)} className={cx(buttonStyles.secondary, "min-h-10 px-4 text-sm")}>
                Annuler
              </button>
              <SubmitButton variant="danger" className="min-h-10 px-4 text-sm" pendingLabel="…">
                Confirmer le retrait
              </SubmitButton>
            </ActionForm>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} className={cx(buttonStyles.danger, "min-h-10 px-4 text-sm")}>
              Retirer l&apos;accès
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function RequireTwoFactorForm({ required }: { required: boolean }) {
  return (
    <ActionForm action={requireTwoFactorAction}>
      <input type="hidden" name="required" value={required ? "0" : "1"} />
      <SubmitButton variant={required ? "secondary" : "primary"} pendingLabel="…" className="w-full sm:w-auto">
        {required ? "Ne plus l'exiger" : "Exiger la 2FA pour tous les gestionnaires"}
      </SubmitButton>
    </ActionForm>
  );
}

export function DisableOwnTwoFactor() {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-sm font-medium text-red-700 underline-offset-2 hover:underline">
        Désactiver ma double authentification
      </button>
    );
  return (
    <ActionForm action={disableOwnTwoFactorAction} className="rounded-2xl bg-red-50 p-3 ring-1 ring-red-200">
      <Field label="Code actuel de l'application, pour confirmer" name="code">
        <TextInput name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setOpen(false)} className={buttonStyles.secondary}>
          Annuler
        </button>
        <SubmitButton variant="danger" pendingLabel="…">
          Désactiver
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
