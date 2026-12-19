"use client";

import { useActionState, useState } from "react";
import { saveAnnouncementAction, type FormState } from "@/app/admin/data-actions";
import type { SegmentCriteria } from "@/lib/segments";
import { SubmitButton } from "../submit-button";
import { Field, FormError, Icon, TextArea, TextInput, cx } from "../ui";
import { OkMessage } from "./action-form";
import { SegmentBuilder, type SegmentOptions } from "./segment-builder";

const KINDS = [
  { key: "service", label: "Service", hint: "Maintenance, incident", icon: "alert" },
  { key: "nouveaute", label: "Nouveauté", hint: "Module, amélioration", icon: "plus" },
  { key: "partenaire", label: "Partenaire", hint: "Offre fournisseur", icon: "building" },
  { key: "information", label: "Information", hint: "Actualité du métier", icon: "bell" },
] as const;

export type AnnouncementDraft = {
  id?: string;
  kind: string;
  title: string;
  body: string;
  url: string | null;
  linkLabel: string | null;
  criteria: SegmentCriteria;
  segmentId: string | null;
  push: boolean;
  email: boolean;
  urgent: boolean;
  scheduledAt: string | null;
  bannerFrom: string | null;
  bannerTo: string | null;
};

/** Rédaction d'une annonce : message, aperçu, destinataires, canaux, bandeau, envoi. */
export function AnnouncementEditor({
  draft,
  options,
  segments,
  emailOn,
  pushOn,
}: {
  draft: AnnouncementDraft;
  options: SegmentOptions;
  segments: { id: string; name: string }[];
  emailOn: boolean;
  pushOn: boolean;
}) {
  const [state, action] = useActionState<FormState, FormData>(saveAnnouncementAction, {});
  const [kind, setKind] = useState(draft.kind);
  const [title, setTitle] = useState(draft.title);
  const [body, setBody] = useState(draft.body);
  const [url, setUrl] = useState(draft.url ?? "");
  const [linkLabel, setLinkLabel] = useState(draft.linkLabel ?? "");
  const [segmentId, setSegmentId] = useState(draft.segmentId ?? "");
  const [banner, setBanner] = useState(!!draft.bannerFrom);
  const e = state.errors ?? {};
  const service = kind === "service";

  return (
    <form action={action} className="space-y-5">
      {draft.id && <input type="hidden" name="id" value={draft.id} />}
      <FormError message={state.error} />
      <OkMessage text={state.ok} />

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">Genre de message</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {KINDS.map((k) => (
                <label key={k.key} className={cx("flex cursor-pointer flex-col gap-1 rounded-xl p-3 ring-1", kind === k.key ? "bg-brand-50 ring-2 ring-brand-500" : "ring-slate-200 hover:bg-slate-50")}>
                  <input type="radio" name="kind" value={k.key} checked={kind === k.key} onChange={() => setKind(k.key)} className="sr-only" />
                  <span className="flex items-center gap-2 font-bold">
                    <Icon name={k.icon} className="size-4" /> {k.label}
                  </span>
                  <span className="text-xs text-slate-500">{k.hint}</span>
                </label>
              ))}
            </div>
            {e.kind && <p className="mt-1 text-sm text-red-600">{e.kind}</p>}
          </fieldset>
          <Field label="Titre" name="title" error={e.title} hint="Court : c'est ce qui s'affiche en gras sur le téléphone.">
            <TextInput name="title" value={title} onChange={(x) => setTitle(x.target.value)} maxLength={120} error={e.title} placeholder="Ex. Nouveau : le module RH est disponible" />
          </Field>
          <Field label="Message" name="body" error={e.body}>
            <TextArea name="body" value={body} onChange={(x) => setBody(x.target.value)} rows={4} maxLength={2000} error={e.body} placeholder="Ce qu'il faut savoir, en deux ou trois phrases." />
          </Field>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
            <Field label="Lien (facultatif)" name="url" error={e.url} hint="Une page de l'appli (/equipe) ou un site (https://…).">
              <TextInput name="url" value={url} onChange={(x) => setUrl(x.target.value)} error={e.url} placeholder="/equipe ou https://…" />
            </Field>
            <Field label="Texte du lien" name="linkLabel">
              <TextInput name="linkLabel" value={linkLabel} onChange={(x) => setLinkLabel(x.target.value)} placeholder="En savoir plus" />
            </Field>
          </div>
        </div>

        <aside className="space-y-3">
          <p className="text-sm font-medium text-slate-600">Aperçu sur le téléphone</p>
          <div className="rounded-[1.6rem] bg-gradient-to-b from-slate-700 to-slate-900 p-3 shadow-lg" data-testid="announcement-preview">
            <div className="rounded-2xl bg-white/90 p-3 backdrop-blur">
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <span className="grid size-5 place-items-center rounded-md bg-brand-600 text-white">
                  <Icon name="drop" className="size-3" />
                </span>
                CLIMTERRAIN · maintenant
              </div>
              <p className="mt-1 text-sm font-bold text-slate-900">{title || "Titre de l'annonce"}</p>
              <p className="line-clamp-3 text-sm text-slate-700">{body || "Le message s'affiche ici."}</p>
            </div>
          </div>
          {banner && (
            <>
              <p className="text-sm font-medium text-slate-600">Bandeau dans l&apos;appli</p>
              <div className={cx("rounded-xl px-3 py-2 text-sm ring-1", service ? "bg-red-50 text-red-950 ring-red-200" : "bg-sky-50 text-sky-950 ring-sky-200")}>
                <b>{title || "Titre"}</b> {body.slice(0, 140)} {url && <span className="font-bold underline">{linkLabel || "En savoir plus"}</span>}
              </div>
            </>
          )}
        </aside>
      </section>

      <section className="space-y-3">
        <h2 className="font-bold text-slate-800">À qui</h2>
        {segments.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
            <label htmlFor="segmentId" className="text-sm text-slate-600">
              Segment enregistré
            </label>
            <select id="segmentId" name="segmentId" value={segmentId} onChange={(x) => setSegmentId(x.target.value)} className="input min-h-10 w-auto py-1.5 text-sm">
              <option value="">Critères ci-dessous</option>
              {segments.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <input type="hidden" name="useSegment" value={segmentId ? "1" : "0"} />
            {segmentId && <span className="text-xs text-slate-500">Les critères du segment sont repris tels qu&apos;ils sont au moment de l&apos;envoi.</span>}
          </div>
        )}
        <div className={cx(segmentId && "pointer-events-none opacity-50")} aria-disabled={!!segmentId}>
          <SegmentBuilder key={segmentId || "libre"} initial={draft.criteria} options={options} />
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <h2 className="font-bold text-slate-800">Canaux</h2>
          <p className="flex items-center gap-2 text-sm text-slate-600">
            <Icon name="check" className="size-4 text-emerald-600" /> La cloche : toujours
          </p>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="push" defaultChecked={draft.push} className="mt-0.5 size-5" />
            <span>
              <b>Sur le téléphone</b> pour ceux qui ont activé les notifications{!pushOn && <span className="block text-xs text-amber-700">Clés d&apos;envoi pas encore installées : seule la cloche fonctionnera.</span>}
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="email" defaultChecked={draft.email} disabled={!emailOn} className="mt-0.5 size-5" />
            <span>
              <b>Par e-mail</b>
              {kind === "partenaire" && <span className="block text-xs text-slate-500">Avec un lien de désinscription en bas, comme le veut la règle.</span>}
              {!emailOn && <span className="block text-xs text-slate-500">L&apos;envoi d&apos;e-mails n&apos;est pas configuré.</span>}
            </span>
          </label>
          {service && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="urgent" defaultChecked={draft.urgent} className="mt-0.5 size-5" />
              <span>
                <b>Urgent</b>
                <span className="block text-xs text-slate-500">Envoyé aussi pendant les heures calmes (nuit). Seulement pour un vrai problème.</span>
              </span>
            </label>
          )}
          <p className="text-xs text-slate-500">Chacun peut couper les nouveautés, offres et informations dans ses réglages ; les messages de service arrivent toujours.</p>
        </div>

        <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <label className="flex items-center gap-2 font-bold text-slate-800">
            <input type="checkbox" name="banner" checked={banner} onChange={(x) => setBanner(x.target.checked)} className="size-5" />
            Bandeau en haut de l&apos;appli
          </label>
          <p className="text-xs text-slate-500">Pour une maintenance : affiché quelques jours avant, puis pendant. Heure de Guadeloupe.</p>
          {banner && (
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Du" name="bannerFrom">
                <input id="bannerFrom" name="bannerFrom" type="datetime-local" defaultValue={draft.bannerFrom ?? ""} className="input" />
              </Field>
              <Field label="Au" name="bannerTo" error={e.bannerTo}>
                <input id="bannerTo" name="bannerTo" type="datetime-local" defaultValue={draft.bannerTo ?? ""} className="input" />
              </Field>
            </div>
          )}
          <div className="border-t border-slate-100 pt-3">
            <Field label="Envoyer plus tard (facultatif)" name="scheduledAt" error={e.scheduledAt} hint="Part dès la première visite sur l'appli après cette heure, au plus tard au passage du soir.">
              <input id="scheduledAt" name="scheduledAt" type="datetime-local" defaultValue={draft.scheduledAt ?? ""} className="input" />
            </Field>
          </div>
        </div>
      </section>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:mx-0 md:rounded-2xl md:border md:shadow-lg">
        <SubmitButton variant="secondary" name="intent" value="brouillon" pendingLabel="…">
          Enregistrer le brouillon
        </SubmitButton>
        <SubmitButton variant="secondary" name="intent" value="essai" pendingLabel="…">
          M&apos;envoyer un essai
        </SubmitButton>
        <SubmitButton variant="secondary" name="intent" value="programmer" pendingLabel="…">
          Programmer
        </SubmitButton>
        <SubmitButton name="intent" value="envoyer" pendingLabel="Envoi…" confirm="Envoyer maintenant à toutes les personnes visées ? Ce n'est pas annulable (vous pourrez seulement retirer l'annonce des cloches).">
          Envoyer maintenant
        </SubmitButton>
      </div>
    </form>
  );
}
