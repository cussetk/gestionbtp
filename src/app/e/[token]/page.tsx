import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { currentSession } from "@/lib/session";
import { formatIsoDate } from "@/lib/dates";
import { equipmentKindLabel, fluidLabel, formatKg, interventionTypeLabel } from "@/lib/fluids";
import { formatPhone, whatsappLink } from "@/lib/text";
import { equipmentByQr } from "@/server/equipments";
import { Icon, buttonStyles, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Équipement", robots: { index: false, follow: false } };

/**
 * Page ouverte en scannant le QR code collé sur l'appareil. Aucun nom ni adresse de client :
 * seulement l'appareil et l'entreprise qui l'entretient.
 */
export default async function PublicEquipmentPage({ params, searchParams }: PageProps<"/e/[token]">) {
  const { token } = await params;
  const preview = "apercu" in (await searchParams);
  const e = await equipmentByQr(token);
  if (!e) notFound();
  const session = await currentSession();
  if (!preview && session && session.orgId === e.orgId && session.orgStatus === "active") redirect(`/parc/${e.id}`);
  const title = [e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind);
  const message = `Bonjour, je vous contacte au sujet de mon appareil ${title}${e.serial ? ` (n° de série ${e.serial})` : ""}${e.city ? ` à ${e.city}` : ""}.`;
  const wa = whatsappLink(e.company.phone, message);

  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 pb-16 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <p className="text-sm font-bold text-brand-700">Entretenu par {e.company.name}</p>
      <h1 className="mt-1 text-2xl font-bold">{title}</h1>
      <p className="text-slate-600">
        {equipmentKindLabel(e.kind)}
        {e.location ? `, ${e.location}` : ""}
      </p>
      {e.status === "hors_service" && <p className="mt-2 rounded-xl bg-slate-100 px-3 py-2 text-sm">Cet appareil est indiqué hors service.</p>}

      <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 glass rounded-2xl bg-white p-4 text-[15px] shadow-sm ring-1 ring-slate-200">
        {e.serial && (
          <>
            <dt className="text-slate-500">N° de série</dt>
            <dd className="font-mono">{e.serial}</dd>
          </>
        )}
        {e.refrigerant && (
          <>
            <dt className="text-slate-500">Fluide</dt>
            <dd>
              {fluidLabel(e.refrigerant)}
              {e.chargeGrams != null ? `, ${formatKg(e.chargeGrams)}` : ""}
            </dd>
          </>
        )}
        {e.installedOn && (
          <>
            <dt className="text-slate-500">Posé le</dt>
            <dd>{formatIsoDate(e.installedOn)}</dd>
          </>
        )}
        {e.lastIntervention?.finishedAt && (
          <>
            <dt className="text-slate-500">Dernière intervention</dt>
            <dd>
              {interventionTypeLabel(e.lastIntervention.type)}, le {formatIsoDate(new Date(e.lastIntervention.finishedAt).toISOString().slice(0, 10))}
            </dd>
          </>
        )}
        {e.rule.months && (
          <>
            <dt className="text-slate-500">Contrôle d&apos;étanchéité</dt>
            <dd>
              Tous les {e.rule.months} mois
              {e.nextLeakCheckOn && <span className="block text-sm text-slate-600">Prochain avant le {formatIsoDate(e.nextLeakCheckOn)}</span>}
            </dd>
          </>
        )}
      </dl>

      <section className="mt-5 space-y-2">
        <h2 className="font-bold">Besoin d&apos;une intervention ?</h2>
        {wa && (
          <a href={wa} target="_blank" rel="noopener noreferrer" className={cx(buttonStyles.whatsapp, "w-full")}>
            <Icon name="whatsapp" /> Écrire sur WhatsApp
          </a>
        )}
        {e.company.phone && (
          <a href={`tel:${e.company.phone}`} className={cx(buttonStyles.secondary, "w-full")}>
            <Icon name="phone" /> Appeler le {formatPhone(e.company.phone)}
          </a>
        )}
        {e.company.email && (
          <a href={`mailto:${e.company.email}?subject=${encodeURIComponent(`Appareil ${title}`)}&body=${encodeURIComponent(message)}`} className={cx(buttonStyles.secondary, "w-full")}>
            <Icon name="mail" /> Écrire un e-mail
          </a>
        )}
      </section>
      <p className="mt-8 text-center text-xs text-slate-400">ClimTerrain</p>
    </main>
  );
}
