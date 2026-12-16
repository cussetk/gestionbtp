import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { euros } from "@/lib/catalog";
import { formatDateTime, formatIsoDate } from "@/lib/dates";
import { DOC_LABELS } from "@/lib/documents";
import { getSharedDocument } from "@/server/documents";
import { Icon, buttonStyles, cx } from "@/components/ui";
import { SharedSignature } from "./shared-signature";

export const metadata: Metadata = { title: "Votre document", robots: { index: false, follow: false } };

export default async function SharedDocumentPage({ params }: PageProps<"/d/[token]">) {
  const { token } = await params;
  const d = await getSharedDocument(token);
  if (!d) notFound();
  const label = DOC_LABELS[d.type];
  const canSign = d.type === "devis" && d.status === "finalise" && !d.expired;

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-16 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <header className="mb-5">
        <p className="text-sm font-bold text-brand-700">{d.companyName}</p>
        <h1 className="text-2xl font-bold">
          {label.title} n° {d.number}
        </h1>
        <p className="text-slate-600">Pour {d.clientName}</p>
      </header>

      <section className="glass rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <ul className="divide-y divide-slate-100">
          {d.lines.map((l, i) =>
            l.section ? (
              <li key={i} className="py-2 text-sm font-bold text-brand-800">
                {l.designation}
              </li>
            ) : (
              <li key={i} className="flex gap-3 py-2 text-[15px]">
                <span className="min-w-0 flex-1">
                  {l.designation}
                  <span className="block text-xs text-slate-500">{l.quantity}</span>
                </span>
                <span className="shrink-0 tabular-nums">{euros(l.totalHtCents)} HT</span>
              </li>
            ),
          )}
        </ul>
        <div className="mt-3 flex items-baseline justify-between border-t border-slate-200 pt-3">
          <span className="font-bold">Total TTC</span>
          <span className="text-2xl font-bold tabular-nums">{euros(d.totalTtcCents)}</span>
        </div>
        {d.type === "devis" && d.validUntil && <p className="mt-1 text-sm text-slate-500">Valable jusqu&apos;au {formatIsoDate(d.validUntil)}</p>}
        {(d.type === "facture" || d.type === "acompte") && (
          <p className="mt-1 text-sm text-slate-600">
            {d.balanceCents > 0 ? `Reste à payer : ${euros(d.balanceCents)}${d.dueDate ? `, avant le ${formatIsoDate(d.dueDate)}` : ""}` : "Facture réglée. Merci !"}
          </p>
        )}
        {d.bank && d.balanceCents > 0 && <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{d.bank}</p>}
        <a href={`/d/${token}/pdf`} target="_blank" rel="noopener" className={cx(buttonStyles.secondary, "mt-4 w-full")}>
          <Icon name="doc" /> Voir le document complet (PDF)
        </a>
      </section>

      {d.type === "devis" && (
        <section className="mt-5 glass rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          {d.signature ? (
            <p className="flex items-start gap-2 text-emerald-800">
              <Icon name="check" className="mt-0.5 size-5 shrink-0" />
              <span>
                <span className="block font-bold">Devis signé par {d.signature.name}</span>
                <span className="text-sm">{formatDateTime(d.signature.signedAt, d.timezone)}. Merci, l&apos;entreprise est prévenue.</span>
              </span>
            </p>
          ) : d.status === "refuse" ? (
            <p className="text-slate-600">Ce devis a été marqué comme refusé.</p>
          ) : d.status === "annule" ? (
            <p className="text-slate-600">Ce devis n&apos;est plus d&apos;actualité. Contactez {d.companyName} pour toute question.</p>
          ) : d.expired ? (
            <p className="text-amber-800">Ce devis a expiré. Contactez {d.companyName} pour une nouvelle version.</p>
          ) : canSign ? (
            <>
              <h2 className="mb-3 text-lg font-bold">Accepter et signer</h2>
              <SharedSignature token={token} clientName={d.clientName} attestationText={d.attestationText} />
            </>
          ) : null}
        </section>
      )}

      <p className="mt-6 text-center text-xs text-slate-400">Document transmis par {d.companyName}. Ce lien est personnel : ne le partagez pas.</p>
    </main>
  );
}
