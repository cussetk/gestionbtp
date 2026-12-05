import { requireActiveSession, toCtx } from "@/lib/session";
import { NotFoundError } from "@/server/clients";
import { signatureImage } from "@/server/interventions";

export async function GET(_req: Request, { params }: RouteContext<"/interventions/[id]/signature">) {
  const session = await requireActiveSession();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Introuvable", { status: 404 });
  try {
    const img = await signatureImage(toCtx(session), id);
    if (!img) return new Response("Introuvable", { status: 404 });
    return new Response(new Uint8Array(img), { headers: { "content-type": "image/png", "cache-control": "private, no-store" } });
  } catch (err) {
    if (err instanceof NotFoundError) return new Response("Introuvable", { status: 404 });
    throw err;
  }
}
