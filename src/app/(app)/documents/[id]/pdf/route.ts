import { currentSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { NotFoundError } from "@/server/clients";
import { DocumentError, documentPdf } from "@/server/documents";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** PDF d'un devis ou d'une facture (brouillon : aperçu avec filigrane). */
export async function GET(req: Request, { params }: RouteContext<"/documents/[id]/pdf">) {
  const session = await currentSession();
  if (!session || session.orgStatus !== "active") return new Response("Accès refusé", { status: 403 });
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Introuvable", { status: 404 });
  try {
    const { pdf, filename } = await documentPdf(toCtx(session), id);
    const download = new URL(req.url).searchParams.has("telecharger");
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    if (err instanceof NotFoundError) return new Response("Introuvable", { status: 404 });
    if (err instanceof ForbiddenError) return new Response("Accès refusé", { status: 403 });
    if (err instanceof DocumentError) return new Response(err.message, { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    throw err;
  }
}
