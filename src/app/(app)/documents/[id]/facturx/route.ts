import { currentSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { NotFoundError } from "@/server/clients";
import { documentFacturX } from "@/server/documents";

/** XML Factur-X (EN 16931) d'une facture émise. */
export async function GET(_req: Request, { params }: RouteContext<"/documents/[id]/facturx">) {
  const session = await currentSession();
  if (!session || session.orgStatus !== "active") return new Response("Accès refusé", { status: 403 });
  const { id } = await params;
  try {
    const { xml, filename } = await documentFacturX(toCtx(session), id);
    return new Response(xml, {
      headers: { "Content-Type": "application/xml; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    if (err instanceof NotFoundError) return new Response("Introuvable", { status: 404 });
    if (err instanceof ForbiddenError) return new Response("Accès refusé", { status: 403 });
    throw err;
  }
}
