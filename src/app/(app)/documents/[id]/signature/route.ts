import { currentSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { NotFoundError } from "@/server/clients";
import { signatureImage } from "@/server/documents";

/** Image de la signature du client sur un devis. */
export async function GET(_req: Request, { params }: RouteContext<"/documents/[id]/signature">) {
  const session = await currentSession();
  if (!session || session.orgStatus !== "active") return new Response("Accès refusé", { status: 403 });
  const { id } = await params;
  try {
    const image = await signatureImage(toCtx(session), id);
    if (!image) return new Response("Introuvable", { status: 404 });
    return new Response(new Uint8Array(image), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" } });
  } catch (err) {
    if (err instanceof NotFoundError) return new Response("Introuvable", { status: 404 });
    if (err instanceof ForbiddenError) return new Response("Accès refusé", { status: 403 });
    throw err;
  }
}
