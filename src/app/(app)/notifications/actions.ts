"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { requireActiveSession } from "@/lib/session";
import { NOTIFICATION_TYPES, type NotificationPrefs } from "@/lib/notifications";
import {
  getNotificationPrefs,
  markAllRead,
  removePushSubscription,
  saveNotificationPrefs,
  savePushSubscription,
  sendTestPush,
  type PushSubscriptionInput,
} from "@/server/notifications";

export async function subscribePushAction(sub: PushSubscriptionInput): Promise<{ ok: boolean; error?: string }> {
  const s = await requireActiveSession();
  try {
    await savePushSubscription(s.userId, sub, (await headers()).get("user-agent"));
  } catch {
    return { ok: false, error: "Cet appareil n'a pas pu être enregistré." };
  }
  revalidatePath("/notifications/reglages");
  return { ok: true };
}

export async function unsubscribePushAction(endpointOrId: string): Promise<void> {
  const s = await requireActiveSession();
  await removePushSubscription(s.userId, endpointOrId);
  revalidatePath("/notifications/reglages");
}

export async function testPushAction(): Promise<{ ok: boolean }> {
  const s = await requireActiveSession();
  return { ok: await sendTestPush(s.userId) };
}

export async function markAllReadAction(): Promise<void> {
  const s = await requireActiveSession();
  await markAllRead(s.userId, s.orgId);
  revalidatePath("/notifications");
}

export type PrefsState = { ok?: string; at?: number };

export async function savePrefsAction(_p: PrefsState, form: FormData): Promise<PrefsState> {
  const s = await requireActiveSession();
  const current = await getNotificationPrefs(s.userId);
  const types: NonNullable<NotificationPrefs["types"]> = {};
  for (const t of NOTIFICATION_TYPES) {
    if (form.get(`seen:${t.key}`) !== "1") {
      if (current.types?.[t.key]) types[t.key] = current.types[t.key];
      continue;
    }
    types[t.key] = { push: form.get(`push:${t.key}`) === "on", email: form.get(`email:${t.key}`) === "on" };
  }
  const quietOn = form.get("quiet") === "on";
  const from = Math.min(23, Math.max(0, Number(form.get("quietFrom")) || 0));
  const to = Math.min(23, Math.max(0, Number(form.get("quietTo")) || 0));
  await saveNotificationPrefs(s.userId, { types, quiet: quietOn ? { from, to } : null });
  revalidatePath("/notifications/reglages");
  return { ok: "Réglages enregistrés.", at: Date.now() };
}
