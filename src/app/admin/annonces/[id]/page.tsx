import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/session";
import { describeCriteria } from "@/lib/segments";
import { ANNOUNCEMENT_KINDS, announcementStats, getAnnouncement } from "@/server/announcements";
import { listSegments, segmentOptions } from "@/server/segments";
import { mailConfig } from "@/server/mail";
import { pushConfigured } from "@/server/push";
import { deleteAnnouncementAction, retractAnnouncementAction, unscheduleAnnouncementAction } from "@/app/admin/data-actions";
import { AnnouncementEditor } from "@/components/admin/announcement-editor";
import { Kpi, Panel } from "@/components/admin/admin-ui";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Annonce" };

const TZ = "America/Guadeloupe";
const local = (d: Date | null) => (d ? new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d).replace(" ", "T") : null);
const fmt = (d: Date) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeStyle: "short", timeZone: TZ }).format(d);
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : "—");

export default async function AnnouncementPage({ params, searchParams }: PageProps<"/admin/annonces/[id]">) {
  await requireAdmin("annonces");
  const { id } = await params;
  const sp = await searchParams;
  const a = await getAnnouncement(id);
  if (!a) notFound();
  const editable = a.status === "brouillon" || a.status === "programmee";
  if (editable) {
    const [options, segments] = await Promise.all([segmentOptions(), listSegments()]);
    return (
      <>
        <PageHeader title={a.title} subtitle={a.status === "programmee" && a.scheduledAt ? `Programmée : ${fmt(a.scheduledAt)}` : "Brouillon"} back="/admin/annonces" />
        {sp.programmee && <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-200">Annonce programmée. Vous pouvez encore la modifier jusqu&apos;à l&apos;envoi.</p>}
        {sp.essai && (
          <p className="mb-4 rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-800">
            {sp.essai === "1" ? "Essai envoyé sur vos appareils." : "Essai non reçu : activez d'abord les notifications sur votre téléphone (menu Notifications, Réglages)."}
          </p>
        )}
        <AnnouncementEditor
          draft={{
            id: a.id,
            kind: a.kind,
            title: a.title,
            body: a.body,
            url: a.url,
            linkLabel: a.linkLabel,
            criteria: a.criteria,
            segmentId: a.segmentId,
            push: a.push,
            email: a.email,
            urgent: a.urgent,
            scheduledAt: local(a.scheduledAt),
            bannerFrom: local(a.bannerFrom),
            bannerTo: local(a.bannerTo),
          }}
          options={options}
          segments={segments.map((s) => ({ id: s.id, name: s.name }))}
          emailOn={!!mailConfig()}
          pushOn={pushConfigured()}
        />
        <div className="mt-6 flex flex-wrap gap-2 border-t border-slate-200 pt-4">
          {a.status === "programmee" && (
            <form action={unscheduleAnnouncementAction}>
              <input type="hidden" name="id" value={a.id} />
              <SubmitButton variant="secondary" pendingLabel="…">
                Annuler la programmation
              </SubmitButton>
            </form>
          )}
          <form action={deleteAnnouncementAction}>
            <input type="hidden" name="id" value={a.id} />
            <SubmitButton variant="ghost" className="text-red-700" confirm="Supprimer ce brouillon ?" pendingLabel="…">
              Supprimer
            </SubmitButton>
          </form>
        </div>
      </>
    );
  }
  const stats = (await announcementStats([a.id])).get(a.id) ?? { sent: 0, read: 0, clicked: 0, pushed: 0, emailed: 0 };
  const names = new Map((await segmentOptions()).orgs.map((o) => [o.id, o.name]));
  return (
    <>
      <PageHeader
        title={a.title}
        subtitle={`${ANNOUNCEMENT_KINDS[a.kind as keyof typeof ANNOUNCEMENT_KINDS]?.label ?? a.kind} · ${a.status === "retiree" ? "retirée" : a.sentAt ? `envoyée le ${fmt(a.sentAt)}` : "envoi en cours"}`}
        back="/admin/annonces"
      />
      {sp.envoyee && <p className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900 ring-1 ring-emerald-200">Annonce envoyée à {sp.envoyee} personne{Number(sp.envoyee) > 1 ? "s" : ""}.</p>}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5" data-testid="announcement-stats">
        <Kpi label="Reçue (cloche)" value={stats.sent} />
        <Kpi label="Sur le téléphone" value={stats.pushed} hint={pct(stats.pushed, stats.sent)} />
        <Kpi label="Par e-mail" value={stats.emailed} />
        <Kpi label="Lue" value={pct(stats.read, stats.sent)} hint={`${stats.read} personne${stats.read > 1 ? "s" : ""}`} />
        <Kpi label="Ouverte" value={pct(stats.clicked, stats.sent)} hint={`${stats.clicked} clic${stats.clicked > 1 ? "s" : ""}`} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Message">
          <p className="font-bold">{a.title}</p>
          <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{a.body}</p>
          {a.url && <p className="mt-2 text-sm text-brand-700">{a.linkLabel || "En savoir plus"} → {a.url}</p>}
          {a.bannerFrom && a.bannerTo && <p className="mt-3 text-xs text-slate-500">Bandeau du {fmt(a.bannerFrom)} au {fmt(a.bannerTo)}</p>}
        </Panel>
        <Panel title="Destinataires">
          <ul className="space-y-0.5 text-sm text-slate-700">
            {describeCriteria(a.criteria, names).map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">{[a.push && "téléphone", a.email && "e-mail", a.urgent && "urgent"].filter(Boolean).join(" · ") || "cloche seulement"}</p>
        </Panel>
      </div>
      {a.status === "envoyee" && (
        <form action={retractAnnouncementAction} className="mt-6 border-t border-slate-200 pt-4">
          <input type="hidden" name="id" value={a.id} />
          <SubmitButton variant="ghost" className="text-red-700" confirm="Retirer cette annonce ? Elle disparaîtra des cloches et le bandeau ne s'affichera plus. Les notifications déjà reçues sur les téléphones restent." pendingLabel="…">
            Retirer l&apos;annonce
          </SubmitButton>
        </form>
      )}
    </>
  );
}
