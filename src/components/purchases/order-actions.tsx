"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { cancelOrderAction, orderShareLinkAction, receiveOrderAction } from "@/app/(app)/commandes/actions";
import { unitShort } from "@/lib/catalog";
import { formatQuantity, parseQuantity } from "@/lib/documents";
import { whatsappLink } from "@/lib/text";
import { FormError, Icon, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-slate-900/40 lg:items-center lg:justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl lg:max-w-xl lg:rounded-3xl">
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

export type ReceiveLine = { id: string; designation: string; unit: string; quantityX1000: number; receivedX1000: number; trackSerial: boolean; trackStock: boolean };

export function OrderActions({
  id,
  status,
  number,
  supplierName,
  supplierPhone,
  supplierEmail,
  companyName,
  lines,
}: {
  id: string;
  status: "brouillon" | "envoye" | "recu_partiel" | "recu" | "annule";
  number: string;
  supplierName: string;
  supplierPhone: string | null;
  supplierEmail: string | null;
  companyName: string;
  lines: ReceiveLine[];
}) {
  const router = useRouter();
  const [sheet, setSheet] = useState<null | "send" | "receive">(null);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const remaining = lines.filter((l) => l.receivedX1000 < l.quantityX1000);
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(remaining.map((l) => [l.id, formatQuantity(l.quantityX1000 - l.receivedX1000)])));
  const [serials, setSerials] = useState<Record<string, string>>({});

  const message = link ? `Bonjour, voici notre bon de commande n° ${number} (${companyName}) : ${link}` : "";
  const wa = link ? whatsappLink(supplierPhone, message) : null;
  const mail =
    link && supplierEmail
      ? `mailto:${supplierEmail}?subject=${encodeURIComponent(`Bon de commande ${number} - ${companyName}`)}&body=${encodeURIComponent(`${message}\n\nMerci de nous confirmer la disponibilité et le délai de livraison.`)}`
      : null;

  function openSend() {
    setSheet("send");
    setError(null);
    if (link) return;
    start(async () => {
      const res = await orderShareLinkAction(id);
      if (res.ok) setLink(res.url);
      else setError(res.error);
    });
  }

  function receive() {
    setError(null);
    const payload = remaining.map((l) => ({
      lineId: l.id,
      quantityX1000: parseQuantity(qty[l.id] ?? "0") ?? -1,
      serials: (serials[l.id] ?? "")
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    }));
    if (payload.some((p) => p.quantityX1000 < 0)) return setError("Quantité illisible.");
    start(async () => {
      const res = await receiveOrderAction({ orderId: id, lines: payload });
      if (!res.ok) return setError(res.error);
      setSheet(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      {status !== "brouillon" && status !== "annule" && (
        <button type="button" onClick={openSend} className={cx(status === "envoye" ? buttonStyles.primary : buttonStyles.secondary, "w-full justify-start")}>
          <Icon name="whatsapp" /> Envoyer au fournisseur
        </button>
      )}
      {(status === "envoye" || status === "recu_partiel") && (
        <button type="button" onClick={() => setSheet("receive")} className={cx(buttonStyles.primary, "w-full justify-start")}>
          <Icon name="box" /> Réceptionner la livraison
        </button>
      )}
      {status !== "brouillon" && status !== "annule" && (
        <Link href={`/factures-achat/nouvelle?commande=${id}`} className={cx(buttonStyles.secondary, "w-full justify-start")}>
          <Icon name="receipt" /> Saisir la facture du fournisseur
        </Link>
      )}
      {status === "envoye" && (
        <form action={cancelOrderAction}>
          <input type="hidden" name="id" value={id} />
          <SubmitButton variant="ghost" className="w-full justify-start text-red-700" confirm="Annuler cette commande ?">
            <Icon name="ban" /> Annuler la commande
          </SubmitButton>
        </form>
      )}

      {sheet === "send" && (
        <Sheet title={`Envoyer à ${supplierName}`} onClose={() => setSheet(null)}>
          <FormError message={error ?? undefined} />
          {pending && !link && <p className="text-sm text-slate-500">Préparation du lien…</p>}
          {link && (
            <div className="space-y-2">
              <p className="text-sm text-slate-600">Le fournisseur ouvre le lien et télécharge le bon de commande en PDF.</p>
              {wa ? (
                <a href={wa} target="_blank" rel="noopener noreferrer" className={cx(buttonStyles.whatsapp, "w-full")}>
                  <Icon name="whatsapp" /> Envoyer par WhatsApp
                </a>
              ) : (
                <p className="text-sm text-slate-500">Pas de téléphone sur la fiche du fournisseur.</p>
              )}
              {mail ? (
                <a href={mail} className={cx(buttonStyles.secondary, "w-full")}>
                  <Icon name="mail" /> Envoyer par e-mail
                </a>
              ) : (
                <p className="text-sm text-slate-500">Pas d&apos;e-mail de commande sur la fiche du fournisseur.</p>
              )}
              <p className="break-all rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">{link}</p>
            </div>
          )}
        </Sheet>
      )}

      {sheet === "receive" && (
        <Sheet title="Réception de la livraison" onClose={() => setSheet(null)}>
          <p className="mb-3 text-sm text-slate-600">Indiquez ce qui est arrivé. Les articles suivis entrent en stock ; saisissez un numéro de série par appareil (un par ligne).</p>
          <ul className="space-y-3">
            {remaining.map((l) => (
              <li key={l.id} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
                <p className="font-medium">{l.designation}</p>
                <p className="text-xs text-slate-500">
                  Commandé {formatQuantity(l.quantityX1000)} {unitShort(l.unit)}, déjà reçu {formatQuantity(l.receivedX1000)}
                  {l.trackSerial ? ", suivi par n° de série" : l.trackStock ? ", entre en stock" : ""}
                </p>
                <label className="mt-2 flex items-center gap-2 text-sm">
                  Reçu maintenant
                  <input
                    className="input w-24 py-2 text-right"
                    inputMode="decimal"
                    value={qty[l.id] ?? ""}
                    onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })}
                    aria-label={`Quantité reçue : ${l.designation}`}
                  />
                  {unitShort(l.unit)}
                </label>
                {l.trackSerial && (
                  <label className="mt-2 block text-sm">
                    Numéros de série
                    <textarea
                      className="input mt-1 font-mono text-sm"
                      rows={Math.min(6, Math.max(2, Math.round((parseQuantity(qty[l.id] ?? "0") ?? 0) / 1000)))}
                      value={serials[l.id] ?? ""}
                      onChange={(e) => setSerials({ ...serials, [l.id]: e.target.value })}
                      placeholder="Un numéro par ligne"
                      aria-label={`Numéros de série : ${l.designation}`}
                    />
                  </label>
                )}
              </li>
            ))}
          </ul>
          <FormError message={error ?? undefined} />
          <button type="button" onClick={receive} disabled={pending} className={cx(buttonStyles.primary, "mt-4 w-full")}>
            {pending ? "Enregistrement…" : "Valider la réception"}
          </button>
        </Sheet>
      )}
    </div>
  );
}
