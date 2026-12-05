import { sharedInterventionPdfData } from "@/server/interventions";
import { renderInterventionPdf } from "@/server/pdf/intervention";
import { stampIfDemo } from "@/server/pdf/demo-stamp";

/** Rapport d'intervention partagé avec le client (lien WhatsApp / e-mail). */
export async function GET(_req: Request, { params }: RouteContext<"/i/[token]">) {
  const { token } = await params;
  const data = await sharedInterventionPdfData(token);
  if (!data) return new Response("Lien invalide ou expiré", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  const pdf = await stampIfDemo(data.orgId, await renderInterventionPdf(data.snapshot, data.sha256, data.photos));
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="rapport-${data.snapshot.number}.pdf"`,
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
    },
  });
}
