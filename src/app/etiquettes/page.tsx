import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { equipmentKindLabel, fluidLabel, formatKg } from "@/lib/fluids";
import { requestOrigin } from "@/lib/origin";
import { labelsFor } from "@/server/equipments";
import { qrSvg } from "@/server/qr";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Étiquettes QR" };

const UUID = /^[0-9a-f-]{36}$/i;

/** Étiquettes à imprimer (planche A4, 2 colonnes) et à coller sur les appareils. */
export default async function LabelsPage({ searchParams }: PageProps<"/etiquettes">) {
  const session = await requirePermission("clients.voir");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const ids = one(sp.ids).split(",").filter((x) => UUID.test(x));
  const clientId = UUID.test(one(sp.client)) ? one(sp.client) : undefined;
  const siteId = UUID.test(one(sp.site)) ? one(sp.site) : undefined;
  const rows = ids.length || clientId || siteId ? await labelsFor(toCtx(session), { ids, clientId, siteId }) : [];
  const origin = await requestOrigin();
  const labels = await Promise.all(rows.map(async (r) => ({ ...r, svg: await qrSvg(`${origin}/e/${r.qrToken}`) })));

  return (
    <main className="mx-auto w-full max-w-[210mm] p-4 print:p-0">
      <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
        <p className="text-sm text-slate-600">
          {labels.length} étiquette{labels.length > 1 ? "s" : ""}. Papier adhésif résistant conseillé (l&apos;extérieur des groupes chauffe au soleil).
        </p>
        <PrintButton />
      </div>
      <div className="grid grid-cols-2 gap-3 print:gap-2">
        {labels.map((l) => (
          <div key={l.id} className="flex items-center gap-3 rounded-lg border border-slate-300 bg-white p-3 [break-inside:avoid]">
            <div className="size-28 shrink-0" dangerouslySetInnerHTML={{ __html: l.svg }} />
            <div className="min-w-0 text-[11px] leading-snug">
              <p className="text-[13px] font-bold">{session.orgName}</p>
              <p>{[l.brand, l.model].filter(Boolean).join(" ") || equipmentKindLabel(l.kind)}</p>
              {l.location && <p>{l.location}</p>}
              {l.serial && <p className="font-mono">N° {l.serial}</p>}
              {l.refrigerant && (
                <p>
                  {fluidLabel(l.refrigerant)}
                  {l.chargeGrams != null ? `, ${formatKg(l.chargeGrams)}` : ""}
                </p>
              )}
              <p className="mt-1 font-bold">Scannez pour une intervention</p>
            </div>
          </div>
        ))}
      </div>
      {labels.length === 0 && <p className="text-slate-600">Aucun équipement à imprimer.</p>}
    </main>
  );
}
