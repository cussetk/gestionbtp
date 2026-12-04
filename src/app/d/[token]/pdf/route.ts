import { sharedPdf } from "@/server/documents";

/** PDF envoyé au client par lien (sans compte). */
export async function GET(_req: Request, { params }: RouteContext<"/d/[token]/pdf">) {
  const { token } = await params;
  const out = await sharedPdf(token);
  if (!out) return new Response("Lien invalide ou expiré", { status: 404 });
  return new Response(new Uint8Array(out.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${out.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
