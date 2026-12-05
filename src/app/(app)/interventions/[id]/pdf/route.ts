import { requireActiveSession, toCtx } from "@/lib/session";
import { NotFoundError } from "@/server/clients";
import { interventionForPdf, isInterventionError } from "@/server/interventions";
import { renderInterventionPdf } from "@/server/pdf/intervention";
import { stampIfDemo } from "@/server/pdf/demo-stamp";

export async function GET(req: Request, { params }: RouteContext<"/interventions/[id]/pdf">) {
  const session = await requireActiveSession();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Introuvable", { status: 404 });
  try {
    const data = await interventionForPdf(toCtx(session), id);
    const cerfaOnly = new URL(req.url).searchParams.has("fiches");
    const pdf = await stampIfDemo(session.orgId, await renderInterventionPdf(data.snapshot, data.sha256, data.photos, { cerfaOnly }));
    const name = `${cerfaOnly ? "fiches-fluides" : "rapport"}-${data.snapshot.number}.pdf`;
    return new Response(new Uint8Array(pdf), {
      headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${name}"`, "cache-control": "private, no-store" },
    });
  } catch (err) {
    if (err instanceof NotFoundError) return new Response("Introuvable", { status: 404 });
    if (isInterventionError(err)) return new Response(err.message, { status: 409, headers: { "content-type": "text/plain; charset=utf-8" } });
    throw err;
  }
}
