import { sharedOrderPdf } from "@/server/purchases";

/** Bon de commande transmis au fournisseur par lien. */
export async function GET(_req: Request, { params }: RouteContext<"/bc/[token]">) {
  const { token } = await params;
  const out = await sharedOrderPdf(token);
  if (!out) return new Response("Lien invalide ou expiré", { status: 404 });
  return new Response(new Uint8Array(out.pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${out.filename}"`, "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" },
  });
}
