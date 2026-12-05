"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession, toCtx } from "@/lib/session";
import { dashboardLayoutInput } from "@/lib/validation";
import { saveLayout } from "@/server/dashboard";

/** Enregistre les tuiles affichées et leur ordre (null : disposition par défaut). */
export async function saveLayoutAction(tiles: string[] | null): Promise<{ ok: boolean }> {
  const c = toCtx(await requireActiveSession());
  const parsed = dashboardLayoutInput.safeParse({ tiles });
  if (!parsed.success) return { ok: false };
  await saveLayout(c, parsed.data.tiles);
  revalidatePath("/tableau-de-bord");
  return { ok: true };
}
