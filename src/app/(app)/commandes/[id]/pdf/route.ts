import { currentSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { NotFoundError } from "@/server/clients";
import { orderPdf } from "@/server/purchases";

export async function GET(req: Request, { params }: RouteContext<"/commandes/[id]/pdf">) {
  const session = await currentSession();
  if (!session || session.orgStatus !== "active") return new Response("Accès refusé", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Introuvable", { status: 404 });
  try {
    const { pdf, filename } = await orderPdf(toCtx(session), id);
    const download = new URL(req.url).searchParams.has("telecharger");
    return new Response(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`, "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    if (err instanceof NotFoundError) return new Response("Introuvable", { status: 404 });
    if (err instanceof ForbiddenError) return new Response("Accès refusé", { status: 403 });
    throw err;
  }
}
