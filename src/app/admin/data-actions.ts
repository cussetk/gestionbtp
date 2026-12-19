"use server";

/** Actions : segments, annonces (espace gestionnaire). */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/session";
import { cleanCriteria, type SegmentCriteria } from "@/lib/segments";
import { zonedToUtc } from "@/lib/dates";
import { deleteSegment, getSegment, previewSegment, saveSegment } from "@/server/segments";
import {
  ANNOUNCEMENT_KINDS,
  AnnouncementError,
  deleteDraftAnnouncement,
  retractAnnouncement,
  saveAnnouncement,
  scheduleAnnouncement,
  sendAnnouncement,
  sendAnnouncementTest,
  unscheduleAnnouncement,
  type AnnouncementKind,
} from "@/server/announcements";
import { logAdminSafe } from "@/server/notifications";

const TZ = "America/Guadeloupe";

export type FormState = { ok?: string; error?: string; errors?: Record<string, string>; at?: number };

export async function previewSegmentAction(criteria: SegmentCriteria) {
  await requireAdmin("annonces");
  return previewSegment(cleanCriteria(criteria));
}

function parseCriteria(form: FormData): SegmentCriteria {
  try {
    return cleanCriteria(JSON.parse(String(form.get("criteria") ?? "{}")));
  } catch {
    return {};
  }
}

export async function saveSegmentAction(_p: FormState, form: FormData): Promise<FormState> {
  const s = await requireAdmin("annonces");
  const name = String(form.get("name") ?? "").trim();
  if (!name) return { errors: { name: "Donnez un nom au segment." } };
  const id = String(form.get("id") ?? "") || undefined;
  const r = await saveSegment(s.userId, { id, name, criteria: parseCriteria(form) });
  await logAdminSafe(s.userId, null, "segment_enregistre", name);
  revalidatePath("/admin/segments");
  if (form.get("then") === "annonce") redirect(`/admin/annonces/nouvelle?segment=${r.id}`);
  redirect("/admin/segments");
}

export async function deleteSegmentAction(form: FormData): Promise<void> {
  await requireAdmin("annonces");
  await deleteSegment(String(form.get("id")));
  revalidatePath("/admin/segments");
  redirect("/admin/segments");
}

/** Date et heure saisies (heure de Guadeloupe) → instant. */
function when(v: FormDataEntryValue | null): Date | null {
  const s = String(v ?? "");
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? zonedToUtc(s, TZ) : null;
}

export async function saveAnnouncementAction(_p: FormState, form: FormData): Promise<FormState> {
  const s = await requireAdmin("annonces");
  const kind = String(form.get("kind")) as AnnouncementKind;
  if (!(kind in ANNOUNCEMENT_KINDS)) return { errors: { kind: "Choisissez le genre de message." } };
  const id = String(form.get("id") ?? "") || undefined;
  const intent = String(form.get("intent") ?? "brouillon");
  const segmentId = String(form.get("segmentId") ?? "");
  let criteria = parseCriteria(form);
  if (segmentId && form.get("useSegment") === "1") {
    const seg = await getSegment(segmentId);
    if (seg) criteria = seg.criteria;
  }
  const banner = form.get("banner") === "on";
  const scheduledAt = when(form.get("scheduledAt"));
  if (intent === "programmer" && (!scheduledAt || scheduledAt.getTime() < Date.now() - 60_000)) return { errors: { scheduledAt: "Choisissez une date et une heure à venir." } };
  let saved: { id: string };
  try {
    saved = await saveAnnouncement(
      s.userId,
      {
        kind,
        title: String(form.get("title") ?? ""),
        body: String(form.get("body") ?? ""),
        url: String(form.get("url") ?? "").trim() || null,
        linkLabel: String(form.get("linkLabel") ?? "").trim() || null,
        criteria,
        segmentId: /^[0-9a-f-]{36}$/i.test(segmentId) ? segmentId : null,
        push: form.get("push") === "on",
        email: form.get("email") === "on",
        urgent: kind === "service" && form.get("urgent") === "on",
        scheduledAt,
        bannerFrom: banner ? when(form.get("bannerFrom")) : null,
        bannerTo: banner ? when(form.get("bannerTo")) : null,
      },
      id,
    );
    if (intent === "envoyer") {
      const r = await sendAnnouncement(s.userId, saved.id);
      revalidatePath("/admin/annonces");
      redirect(`/admin/annonces/${saved.id}?envoyee=${r.recipients}`);
    }
    if (intent === "programmer") {
      await scheduleAnnouncement(saved.id, scheduledAt!);
      await logAdminSafe(s.userId, null, "annonce_programmee", String(form.get("title") ?? ""));
    }
  } catch (e) {
    if (e instanceof AnnouncementError) return e.field ? { errors: { [e.field]: e.message } } : { error: e.message };
    throw e;
  }
  revalidatePath("/admin/annonces");
  if (intent === "essai") {
    const r = await sendAnnouncementTest(s.userId, saved.id);
    if (!id) redirect(`/admin/annonces/${saved.id}?essai=${r.pushed ? "1" : "0"}`);
    return r.pushed
      ? { ok: "Essai envoyé sur vos appareils.", at: Date.now() }
      : { error: "Essai non reçu : activez d'abord les notifications sur votre téléphone (menu Notifications, Réglages).", at: Date.now() };
  }
  redirect(`/admin/annonces/${saved.id}${intent === "programmer" ? "?programmee=1" : ""}`);
}

export async function unscheduleAnnouncementAction(form: FormData): Promise<void> {
  await requireAdmin("annonces");
  await unscheduleAnnouncement(String(form.get("id")));
  revalidatePath("/admin/annonces");
}

export async function retractAnnouncementAction(form: FormData): Promise<void> {
  const s = await requireAdmin("annonces");
  await retractAnnouncement(s.userId, String(form.get("id")));
  revalidatePath("/admin/annonces");
}

export async function deleteAnnouncementAction(form: FormData): Promise<void> {
  await requireAdmin("annonces");
  await deleteDraftAnnouncement(String(form.get("id")));
  revalidatePath("/admin/annonces");
  redirect("/admin/annonces");
}
