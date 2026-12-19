"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  addPhotoAction,
  finishInterventionAction,
  interventionShareLinkAction,
  removePhotoAction,
  signInterventionAction,
} from "@/app/(app)/interventions/actions";
import { whatsappLink } from "@/lib/text";
import { FormError, Icon, buttonStyles, cx } from "../ui";
import { Sheet } from "../sheet";
import { SignaturePad, type SignaturePadHandle } from "../documents/signature-pad";

/**
 * Réduit la photo (1600 px, JPEG) avant envoi. Le ré-encodage retire aussi les métadonnées
 * (position GPS de la photo, modèle du téléphone).
 */
async function toJpeg(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const q of [0.8, 0.65, 0.5]) {
    const url = canvas.toDataURL("image/jpeg", q);
    if (url.length * 0.75 < 1_400_000) return url;
  }
  return canvas.toDataURL("image/jpeg", 0.4);
}

export function PhotosPanel({ id, photos, canFill, max }: { id: string; photos: { id: string; caption: string | null }[]; canFill: boolean; max: number }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    const list = [...files].slice(0, Math.max(0, max - photos.length));
    let i = 0;
    for (const f of list) {
      i++;
      setBusy(`Envoi de la photo ${i} sur ${list.length}…`);
      try {
        const data = await toJpeg(f);
        const res = await addPhotoAction({ id: crypto.randomUUID(), interventionId: id, data, caption: null });
        if (!res.ok) {
          setError(res.error);
          break;
        }
      } catch {
        setError("Photo illisible.");
        break;
      }
    }
    setBusy(null);
    if (input.current) input.current.value = "";
    router.refresh();
  }

  return (
    <section id="photos" className="scroll-mt-24 space-y-3 glass rounded-2xl bg-white p-4 ring-1 ring-line" aria-labelledby="photos-title">
      <h2 id="photos-title" className="text-[17px] font-bold">
        Photos <span className="text-sm font-normal text-slate-500">({photos.length}/{max})</span>
      </h2>
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map((p) => (
            <li key={p.id} className="relative">
              <a href={`/interventions/${id}/photos/${p.id}`} target="_blank" rel="noopener">
                {/* eslint-disable-next-line @next/next/no-img-element -- photo privée servie par l'application */}
                <img src={`/interventions/${id}/photos/${p.id}`} alt={p.caption ?? "Photo de l'intervention"} className="aspect-square w-full rounded-lg object-cover ring-1 ring-line" loading="lazy" />
              </a>
              {canFill && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const res = await removePhotoAction(id, p.id);
                      if (!res.ok) setError(res.error);
                      router.refresh();
                    })
                  }
                  aria-label="Supprimer la photo"
                  className="absolute right-1 top-1 grid size-8 place-items-center rounded-full bg-white/90 text-red-700 shadow"
                >
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canFill && photos.length < max && (
        <>
          <input ref={input} id={`photos-${id}`} type="file" accept="image/*" multiple className="sr-only" onChange={(e) => upload(e.target.files)} />
          <label htmlFor={`photos-${id}`} className={cx(buttonStyles.secondary, "w-full cursor-pointer", busy && "pointer-events-none opacity-60")}>
            <Icon name="camera" /> {busy ?? "Prendre ou ajouter des photos"}
          </label>
        </>
      )}
      <FormError message={error ?? undefined} />
    </section>
  );
}

export function SignaturePanel({
  id,
  signed,
  clientAbsent,
  defaultName,
}: {
  id: string;
  signed: { name: string; at: string } | null;
  clientAbsent: boolean;
  defaultName: string;
}) {
  const router = useRouter();
  const pad = useRef<SignaturePadHandle>(null);
  const [name, setName] = useState(defaultName);
  const [editing, setEditing] = useState(!signed && !clientAbsent);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function save(absent: boolean) {
    setError(null);
    const image = absent ? null : pad.current?.toDataUrl() ?? null;
    if (!absent && !image) return setError("Faites signer le client dans le cadre.");
    start(async () => {
      const res = await signInterventionAction({ id, signerName: absent ? null : name, image, clientAbsent: absent });
      if (!res.ok) return setError(res.error);
      setEditing(false);
      router.refresh();
    });
  }

  return (
    <section className="space-y-3 glass rounded-2xl bg-white p-4 ring-1 ring-line" aria-labelledby="sign-title">
      <h2 id="sign-title" className="text-[17px] font-bold">
        Signature du client
      </h2>
      {!editing ? (
        <div className="flex flex-wrap items-center gap-3">
          {signed ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- image privée servie par l'application */}
              <img src={`/interventions/${id}/signature?v=${encodeURIComponent(signed.at)}`} alt={`Signature de ${signed.name}`} className="h-14 rounded bg-slate-50 px-2 ring-1 ring-line" />
              <p className="text-sm">
                <span className="font-bold">{signed.name}</span>
                <span className="block text-slate-500">{signed.at}</span>
              </p>
            </>
          ) : (
            <p className="text-sm text-slate-700">Client absent : le rapport lui sera envoyé.</p>
          )}
          <button type="button" onClick={() => setEditing(true)} className={cx(buttonStyles.ghost, "min-h-10 px-3 text-sm")}>
            Refaire
          </button>
        </div>
      ) : (
        <>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Nom de la personne qui signe</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </label>
          <SignaturePad ref={pad} label="Signature du client" />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={() => save(false)} className={cx(buttonStyles.primary, "flex-1")}>
              {pending ? "…" : "Valider la signature"}
            </button>
            <button type="button" disabled={pending} onClick={() => save(true)} className={cx(buttonStyles.secondary, "px-4")}>
              Client absent
            </button>
          </div>
        </>
      )}
      <FormError message={error ?? undefined} />
    </section>
  );
}

export function FinishPanel({ id, blockers }: { id: string; blockers: string[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section id="terminer" className={cx("scroll-mt-24 space-y-3 rounded-2xl p-4 ring-1", blockers.length ? "bg-slate-50 ring-line" : "bg-emerald-50 ring-emerald-200")} aria-labelledby="finish-title">
      <h2 id="finish-title" className="text-[17px] font-bold">
        Terminer l&apos;intervention
      </h2>
      {blockers.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
          {blockers.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-emerald-950">Tout est prêt. Le rapport et les fiches fluides seront numérotés et verrouillés : plus aucune modification possible.</p>
      )}
      <FormError message={error ?? undefined} />
      <button
        type="button"
        disabled={pending || blockers.length > 0}
        onClick={() => {
          if (!window.confirm("Terminer et verrouiller le rapport ? Il ne pourra plus être modifié.")) return;
          setError(null);
          start(async () => {
            const res = await finishInterventionAction(id);
            if (!res.ok) return setError(res.error);
            router.refresh();
          });
        }}
        className={cx(buttonStyles.primary, "w-full")}
      >
        <Icon name="check" /> {pending ? "Verrouillage…" : "Terminer et verrouiller le rapport"}
      </button>
    </section>
  );
}

export function ShareReport({ id, number, clientPhone, clientEmail, companyName }: { id: string; number: string; clientPhone: string | null; clientEmail: string | null; companyName: string }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const message = url ? `Bonjour, voici le rapport de notre intervention (n° ${number}, ${companyName}) : ${url}` : "";
  const wa = url ? whatsappLink(clientPhone, message) : null;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          if (url) return;
          start(async () => {
            const res = await interventionShareLinkAction(id);
            if (res.ok) setUrl(res.url);
            else setError(res.error);
          });
        }}
        className={cx(buttonStyles.primary, "w-full justify-start")}
      >
        <Icon name="whatsapp" /> Envoyer le rapport au client
      </button>
      {open && (
        <Sheet title="Envoyer le rapport" onClose={() => setOpen(false)}>
          <FormError message={error ?? undefined} />
          {pending && !url && <p className="text-sm text-slate-500">Préparation du lien…</p>}
          {url && (
            <div className="space-y-2">
              <p className="text-sm text-slate-600">Le client ouvre le lien et télécharge le rapport en PDF (valable 60 jours).</p>
              {wa ? (
                <a href={wa} target="_blank" rel="noopener noreferrer" className={cx(buttonStyles.whatsapp, "w-full")}>
                  <Icon name="whatsapp" /> Envoyer par WhatsApp
                </a>
              ) : (
                <p className="text-sm text-slate-500">Pas de téléphone mobile sur la fiche du client.</p>
              )}
              {clientEmail && (
                <a href={`mailto:${clientEmail}?subject=${encodeURIComponent(`Rapport d'intervention ${number}`)}&body=${encodeURIComponent(message)}`} className={cx(buttonStyles.secondary, "w-full")}>
                  <Icon name="mail" /> Envoyer par e-mail
                </a>
              )}
              <p className="break-all rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">{url}</p>
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}
