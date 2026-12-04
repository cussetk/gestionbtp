"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { signatureInput } from "@/lib/validation";
import { NotFoundError } from "@/server/clients";
import { DocumentError, signShared } from "@/server/documents";

/** Signature d'un devis par le client depuis le lien reçu (sans compte). */
export async function signSharedAction(token: string, input: unknown): Promise<{ ok: boolean; error?: string }> {
  const parsed = signatureInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Signature invalide" };
  if (!parsed.data.image) return { ok: false, error: "Signez dans le cadre." };
  const h = await headers();
  try {
    await signShared(token, {
      signerName: parsed.data.signerName,
      image: Buffer.from(parsed.data.image.split(",")[1], "base64"),
      attestation: parsed.data.attestation,
      ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      userAgent: h.get("user-agent"),
    });
  } catch (err) {
    if (err instanceof DocumentError || err instanceof NotFoundError) return { ok: false, error: err.message };
    throw err;
  }
  revalidatePath(`/d/${token}`);
  return { ok: true };
}
