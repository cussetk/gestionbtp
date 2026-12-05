/**
 * Espace de démonstration : chaque PDF porte la mention « Démonstration », en filigrane et en tête
 * de page. Un document de démo ne peut pas passer pour un vrai devis, une vraie facture ou un vrai rapport.
 */
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { organizations } from "@/db/schema";

/** À appeler hors transaction (lecture sur la connexion principale). */
export async function isDemoOrg(orgId: string): Promise<boolean> {
  const db = await getDb();
  const [row] = await db.select({ plan: organizations.plan }).from(organizations).where(eq(organizations.id, orgId));
  return row?.plan === "demo";
}

export async function stampDemo(pdf: Buffer): Promise<Buffer> {
  const { PDFDocument, StandardFonts, degrees, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.load(pdf);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const mark = "DÉMONSTRATION";
  const note = "Document fictif créé dans un espace de démonstration : sans valeur commerciale ni légale.";
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    const size = Math.min(width, height) / 7.5;
    const textWidth = bold.widthOfTextAtSize(mark, size);
    const angle = Math.atan2(height, width);
    page.drawText(mark, {
      x: width / 2 - (Math.cos(angle) * textWidth) / 2 + (Math.sin(angle) * size) / 3,
      y: height / 2 - (Math.sin(angle) * textWidth) / 2 - (Math.cos(angle) * size) / 3,
      size,
      font: bold,
      color: rgb(0.85, 0.15, 0.15),
      opacity: 0.13,
      rotate: degrees((angle * 180) / Math.PI),
    });
    const noteSize = 7.5;
    page.drawText(note, {
      x: (width - regular.widthOfTextAtSize(note, noteSize)) / 2,
      y: height - 14,
      size: noteSize,
      font: regular,
      color: rgb(0.75, 0.1, 0.1),
    });
  }
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

export async function stampIfDemo(orgId: string, pdf: Buffer): Promise<Buffer> {
  return (await isDemoOrg(orgId)) ? stampDemo(pdf) : pdf;
}
