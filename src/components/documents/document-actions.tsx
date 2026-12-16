"use client";

import { useActionState, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  acceptOnSiteAction,
  addPaymentAction,
  createCreditNoteAction,
  createDepositAction,
  createInvoiceAction,
  createVersionAction,
  duplicateAction,
  quoteStatusAction,
  refuseAction,
  shareLinkAction,
  type ChainResult,
  type PaymentState,
} from "@/app/(app)/documents/actions";
import { centsToInput, euros } from "@/lib/catalog";
import { PAYMENT_METHOD_LABELS } from "@/lib/constants";
import { whatsappLink } from "@/lib/text";
import { Field, FormError, Icon, TextInput, buttonStyles, cx, type IconName } from "../ui";
import { SubmitButton } from "../submit-button";
import { SignatureForm } from "./signature-form";

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-slate-900/40 lg:items-center lg:justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl lg:max-w-lg lg:rounded-3xl">
        <div className="mb-4 flex items-center gap-2">
          <h2 className="flex-1 text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Fermer" className="grid size-11 place-items-center rounded-full text-slate-500 hover:bg-slate-100">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ActionButton({ icon, children, onClick, variant = "secondary" }: { icon: IconName; children: ReactNode; onClick: () => void; variant?: keyof typeof buttonStyles }) {
  return (
    <button type="button" onClick={onClick} className={cx(buttonStyles[variant], "w-full justify-start")}>
      <Icon name={icon} /> {children}
    </button>
  );
}

/** Bouton qui lance une action serveur menant à un nouveau document (redirection). */
function ChainForm({
  action,
  id,
  icon,
  label,
  variant = "secondary",
  children,
}: {
  action: (prev: ChainResult | null, form: FormData) => Promise<ChainResult>;
  id: string;
  icon: IconName;
  label: string;
  variant?: keyof typeof buttonStyles;
  children?: ReactNode;
}) {
  const [state, formAction] = useActionState(action, null);
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      {children}
      <SubmitButton variant={variant} className="w-full justify-start" pendingLabel="Préparation…">
        <Icon name={icon} /> {label}
      </SubmitButton>
      {state && !state.ok && <FormError message={state.error} />}
    </form>
  );
}

/** Annuler (sans suite) ou rouvrir un devis. */
function QuoteStatusForm({ id, op, icon, label, confirm, variant = "ghost" }: { id: string; op: "annuler" | "rouvrir"; icon: IconName; label: string; confirm?: string; variant?: keyof typeof buttonStyles }) {
  const [state, formAction] = useActionState(quoteStatusAction, null);
  return (
    <form action={formAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="op" value={op} />
      <SubmitButton variant={variant} className="w-full justify-start" confirm={confirm}>
        <Icon name={icon} /> {label}
      </SubmitButton>
      {state && !state.ok && <FormError message={state.error} />}
    </form>
  );
}

/** Bouton compact pour l'en-tête d'un brouillon : « Dupliquer » ou « Nouvelle version ». */
export function VersionButton({ id }: { id: string }) {
  const [state, formAction] = useActionState(createVersionAction, null);
  return (
    <form action={formAction} className="contents">
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="ghost" className="px-3" pendingLabel="…">
        <Icon name="plus" /> <span className="hidden sm:inline">Nouvelle version</span>
      </SubmitButton>
      {state && !state.ok && <span className="text-sm text-red-700">{state.error}</span>}
    </form>
  );
}

/** Bouton compact « Dupliquer » pour l'en-tête d'un brouillon. */
export function DuplicateButton({ id }: { id: string }) {
  const [state, formAction] = useActionState(duplicateAction, null);
  return (
    <form action={formAction} className="contents">
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="ghost" className="px-3" pendingLabel="…">
        <Icon name="copy" /> <span className="hidden sm:inline">Dupliquer</span>
      </SubmitButton>
      {state && !state.ok && <span className="text-sm text-red-700">{state.error}</span>}
    </form>
  );
}

export type ActionContext = {
  id: string;
  type: "devis" | "facture" | "acompte" | "avoir";
  status: "brouillon" | "finalise" | "accepte" | "refuse" | "annule";
  number: string;
  clientName: string;
  clientPhone: string | null;
  clientEmail: string | null;
  companyName: string;
  totalTtcLabel: string;
  balanceCents: number;
  /** Part des primes avancées encore attendue des organismes (incluse dans balanceCents). */
  primeDueCents?: number;
  primePayer?: string | null;
  attestationText: string | null;
  expired: boolean;
  depositPercent: number;
  hasInvoice: boolean;
  /** Document repris d'un ancien logiciel : pas d'envoi ni de signature à l'écran (pas de PDF ici). */
  imported?: boolean;
  today: string;
  can: { send: boolean; invoice: boolean; duplicate: boolean };
};

export function DocumentActions({ c }: { c: ActionContext }) {
  const router = useRouter();
  const [sheet, setSheet] = useState<null | "send" | "sign" | "paper" | "payment">(null);
  const [link, setLink] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const isQuote = c.type === "devis";
  const isInvoice = c.type === "facture" || c.type === "acompte";

  function openSend() {
    setSheet("send");
    setLinkError(null);
    if (link) return;
    start(async () => {
      const res = await shareLinkAction(c.id);
      if (res.ok) setLink(res.url);
      else setLinkError(res.error);
    });
  }

  const docWord = isQuote ? "le devis" : c.type === "avoir" ? "l'avoir" : "la facture";
  const message = link
    ? isQuote
      ? `Bonjour ${c.clientName}, voici ${docWord} n° ${c.number} de ${c.companyName} (${c.totalTtcLabel}). Vous pouvez le consulter et le signer en ligne : ${link}`
      : `Bonjour ${c.clientName}, voici ${docWord} n° ${c.number} de ${c.companyName} (${c.totalTtcLabel}). Consultez-la et téléchargez le PDF ici : ${link}`
    : "";
  const wa = link ? whatsappLink(c.clientPhone, message) : null;
  const mail = link && c.clientEmail ? `mailto:${c.clientEmail}?subject=${encodeURIComponent(`${isQuote ? "Devis" : c.type === "avoir" ? "Avoir" : "Facture"} n° ${c.number} - ${c.companyName}`)}&body=${encodeURIComponent(message)}` : null;

  return (
    <div className="space-y-2">
      {c.can.send && !(isQuote && c.status === "annule") && <ActionButton icon="whatsapp" onClick={openSend} variant="primary">Envoyer au client</ActionButton>}

      {isQuote && c.status === "finalise" && c.can.send && (
        <>
          {!c.imported && <ActionButton icon="edit" onClick={() => setSheet("sign")}>Faire signer maintenant</ActionButton>}
          <ActionButton icon="check" onClick={() => setSheet("paper")}>Signé sur papier</ActionButton>
          <form action={refuseAction}>
            <input type="hidden" name="id" value={c.id} />
            <SubmitButton variant="ghost" className="w-full justify-start" confirm="Marquer ce devis comme refusé par le client ?">
              <Icon name="ban" /> Refusé par le client
            </SubmitButton>
          </form>
          <QuoteStatusForm
            id={c.id}
            op="annuler"
            icon="archive"
            label="Annuler (sans suite)"
            confirm="Annuler ce devis ? Il ne sera compté ni comme signé ni comme refusé. Vous pourrez le rouvrir."
          />
        </>
      )}

      {isQuote && (c.status === "refuse" || c.status === "annule") && c.can.send && (
        <>
          <QuoteStatusForm id={c.id} op="rouvrir" icon="clock" label="Rouvrir (le client a changé d'avis)" variant="secondary" />
          {c.status === "refuse" && (
            <QuoteStatusForm id={c.id} op="annuler" icon="archive" label="Classer sans suite plutôt que refusé" confirm="Ce devis ne comptera plus comme refusé dans vos taux de signature. Continuer ?" />
          )}
        </>
      )}

      {isQuote && !c.imported && (c.status === "finalise" || c.status === "refuse") && c.can.duplicate && (
        <ChainForm action={createVersionAction} id={c.id} icon="plus" label="Créer une autre version" variant="secondary" />
      )}

      {isQuote && (c.status === "accepte" || c.status === "finalise") && c.can.invoice && !c.hasInvoice && (
        <>
          {c.status === "accepte" && (
            <ChainForm action={createDepositAction} id={c.id} icon="receipt" label="Facture d'acompte">
              <label className="flex items-center gap-2 text-sm">
                <span>Acompte de</span>
                <input name="percent" defaultValue={c.depositPercent || 30} inputMode="numeric" className="input w-20 py-2 text-right" aria-label="Pourcentage d'acompte" />
                <span>%</span>
              </label>
            </ChainForm>
          )}
          <ChainForm action={createInvoiceAction} id={c.id} icon="receipt" label="Facturer le devis" variant={c.status === "accepte" ? "primary" : "secondary"} />
        </>
      )}

      {isInvoice && c.status === "finalise" && c.can.invoice && (
        <>
          {c.balanceCents > 0 && <ActionButton icon="check" onClick={() => setSheet("payment")} variant="primary">Enregistrer un règlement</ActionButton>}
          <ChainForm action={createCreditNoteAction} id={c.id} icon="archive" label="Créer un avoir" />
        </>
      )}

      {c.can.duplicate && (isQuote || c.type === "facture") && <ChainForm action={duplicateAction} id={c.id} icon="copy" label={isQuote ? "Dupliquer le devis" : "Dupliquer la facture"} variant="secondary" />}

      {sheet === "send" && (
        <Sheet title={`Envoyer ${docWord}`} onClose={() => setSheet(null)}>
          {pending && !link && <p className="text-sm text-slate-500">Préparation du lien…</p>}
          <FormError message={linkError ?? undefined} />
          {link && (
            <div className="space-y-2">
              <p className="text-sm text-slate-600">
                {isQuote
                  ? "Le client ouvre le lien, consulte le devis et le signe en ligne. Vous êtes prévenu dans la fiche dès qu'il a signé."
                  : "Le client ouvre le lien et télécharge le PDF."}
              </p>
              {wa ? (
                <a href={wa} target="_blank" rel="noopener noreferrer" className={cx(buttonStyles.whatsapp, "w-full")}>
                  <Icon name="whatsapp" /> Envoyer par WhatsApp
                </a>
              ) : (
                <p className="text-sm text-slate-500">Pas de numéro de téléphone sur la fiche du client pour WhatsApp.</p>
              )}
              {mail ? (
                <a href={mail} className={cx(buttonStyles.secondary, "w-full")}>
                  <Icon name="mail" /> Envoyer par e-mail
                </a>
              ) : (
                <p className="text-sm text-slate-500">Pas d&apos;e-mail sur la fiche du client.</p>
              )}
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(link);
                  setCopied(true);
                }}
                className={cx(buttonStyles.ghost, "w-full")}
              >
                <Icon name="copy" /> {copied ? "Lien copié" : "Copier le lien"}
              </button>
              <p className="break-all rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">{link}</p>
            </div>
          )}
        </Sheet>
      )}

      {(sheet === "sign" || sheet === "paper") && (
        <Sheet title={sheet === "sign" ? "Signature du client" : "Devis signé sur papier"} onClose={() => setSheet(null)}>
          {c.expired && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Attention : la date de validité de ce devis est dépassée.</p>}
          <SignatureForm
            paper={sheet === "paper"}
            defaultName={sheet === "sign" ? c.clientName : ""}
            attestationText={c.attestationText}
            submitLabel={sheet === "sign" ? "Valider la signature" : "Enregistrer l'accord"}
            onSubmit={async (p) => {
              const res = await acceptOnSiteAction(c.id, { ...p, via: sheet === "sign" ? "sur_place" : "papier" });
              if (res.ok) {
                setSheet(null);
                router.refresh();
              }
              return res;
            }}
          />
        </Sheet>
      )}

      {sheet === "payment" && (
        <Sheet title="Enregistrer un règlement" onClose={() => setSheet(null)}>
          <PaymentForm id={c.id} balanceCents={c.balanceCents} primeDueCents={c.primeDueCents ?? 0} primePayer={c.primePayer ?? null} today={c.today} onDone={() => setSheet(null)} />
        </Sheet>
      )}
    </div>
  );
}

function PaymentForm({
  id,
  balanceCents,
  primeDueCents,
  primePayer,
  today,
  onDone,
}: {
  id: string;
  balanceCents: number;
  primeDueCents: number;
  primePayer: string | null;
  today: string;
  onDone: () => void;
}) {
  const clientDue = Math.max(0, balanceCents - primeDueCents);
  const [state, action] = useActionState<PaymentState, FormData>(async (prev, form) => {
    const res = await addPaymentAction(prev, form);
    if (res.ok) onDone();
    return res;
  }, {});
  const e = state.errors ?? {};
  const v = state.values ?? {};
  const [method, setMethod] = useState<string>(v.method ?? (clientDue > 0 ? "virement" : "prime"));
  const suggested = method === "prime" ? primeDueCents : clientDue || balanceCents;
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="documentId" value={id} />
      {primeDueCents > 0 && (
        <p className="rounded-xl bg-violet-50 px-3 py-2 text-sm text-violet-950 ring-1 ring-violet-100">
          Reste dû par le client : <span className="font-bold">{euros(clientDue)}</span>. Prime attendue{primePayer ? ` de ${primePayer}` : ""} :{" "}
          <span className="font-bold">{euros(primeDueCents)}</span>.
        </p>
      )}
      <FormError message={e._form} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Montant (€)" name="amount" error={e.amount}>
          <TextInput key={method} name="amount" inputMode="decimal" defaultValue={v.amount ?? centsToInput(suggested)} error={e.amount} />
        </Field>
        <Field label="Date" name="paidOn" error={e.paidOn}>
          <TextInput name="paidOn" type="date" defaultValue={v.paidOn ?? today} error={e.paidOn} />
        </Field>
      </div>
      <Field label="Moyen de paiement" name="method" error={e.method}>
        <select id="method" name="method" className="input" value={method} onChange={(ev) => setMethod(ev.target.value)}>
          {Object.entries(PAYMENT_METHOD_LABELS)
            .filter(([k]) => k !== "prime" || primeDueCents > 0)
            .map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Référence" name="reference" error={e.reference} hint="N° de chèque, libellé du virement…">
        <TextInput name="reference" defaultValue={v.reference} error={e.reference} />
      </Field>
      <SubmitButton className="w-full">Enregistrer le règlement</SubmitButton>
    </form>
  );
}
