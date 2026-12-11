"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession, toCtx } from "@/lib/session";
import { setOnboardingHidden } from "@/server/onboarding";

export async function hideOnboardingAction() {
  await setOnboardingHidden(toCtx(await requireActiveSession()), true);
  revalidatePath("/tableau-de-bord");
  revalidatePath("/premiers-pas");
}

export async function showOnboardingAction() {
  await setOnboardingHidden(toCtx(await requireActiveSession()), false);
  revalidatePath("/tableau-de-bord");
  revalidatePath("/premiers-pas");
}
