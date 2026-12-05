import { requireActiveSession, toCtx } from "@/lib/session";
import { NotFoundError } from "@/server/clients";
import { photoData } from "@/server/interventions";

export async function GET(_req: Request, { params }: RouteContext<"/interventions/[id]/photos/[photoId]">) {
  const session = await requireActiveSession();
  const { id, photoId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(photoId)) return new Response("Introuvable", { status: 404 });
  try {
    const p = await photoData(toCtx(session), id, photoId);
    return new Response(new Uint8Array(p.data), { headers: { "content-type": p.mime, "cache-control": "private, max-age=3600" } });
  } catch (err) {
    if (err instanceof NotFoundError) return new Response("Introuvable", { status: 404 });
    throw err;
  }
}
