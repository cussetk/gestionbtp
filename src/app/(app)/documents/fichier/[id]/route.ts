import { currentSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { docFile } from "@/server/hr";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await currentSession();
  if (!session || session.orgStatus !== "active") return new Response("Accès refusé", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Introuvable", { status: 404 });
  try {
    const f = await docFile(toCtx(session), id);
    if (!f) return new Response("Introuvable", { status: 404 });
    return new Response(new Uint8Array(f.data), {
      headers: { "Content-Type": f.mime, "Content-Disposition": `inline; filename="${encodeURIComponent(f.fileName)}"`, "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    if (err instanceof ForbiddenError) return new Response("Accès refusé", { status: 403 });
    throw err;
  }
}
