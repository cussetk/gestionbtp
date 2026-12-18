import { currentSession, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { personnelRegister } from "@/server/hr";
import { renderRegisterPdf } from "@/server/pdf/register";

export async function GET() {
  const session = await currentSession();
  if (!session || session.orgStatus !== "active" || !can(session, "rh.gerer")) return new Response("Accès refusé", { status: 403 });
  const pdf = await renderRegisterPdf(await personnelRegister(toCtx(session)));
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="registre-du-personnel.pdf"`, "Cache-Control": "private, no-store" },
  });
}
