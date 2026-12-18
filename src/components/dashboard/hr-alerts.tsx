/** Bandeau « À traiter » : pièces à renouveler, congés à valider, matériel en conflit. */
import Link from "@/components/link";
import type { Ctx } from "@/server/clients";
import { complianceAlerts, pendingLeaveCount } from "@/server/hr";
import { bookingConflictList } from "@/server/assets";
import { Icon, cx, type IconName } from "../ui";

export async function HrAlerts({ ctx }: { ctx: Ctx }) {
  const [docs, leaves, conflicts] = await Promise.all([complianceAlerts(ctx), pendingLeaveCount(ctx), bookingConflictList(ctx)]);
  const expired = docs.filter((d) => d.status === "expire").length;
  const items: { href: string; icon: IconName; text: string; tone: "danger" | "warn" | "info" }[] = [];
  if (conflicts.length) items.push({ href: "/planning?vue=ressources", icon: "tool", text: `${conflicts.length} matériel en conflit de dates (${conflicts[0].assetName})`, tone: "danger" });
  if (docs.length)
    items.push({
      href: "/documents",
      icon: "shield",
      text: `${docs.length} document${docs.length > 1 ? "s" : ""} à traiter${expired ? `, dont ${expired} expiré${expired > 1 ? "s" : ""}` : ""}`,
      tone: expired ? "danger" : "warn",
    });
  if (leaves) items.push({ href: "/equipe", icon: "sun", text: `${leaves} demande${leaves > 1 ? "s" : ""} de congé à valider`, tone: "info" });
  if (!items.length) return null;
  return (
    <div className="mb-4 flex flex-wrap gap-2" data-testid="hr-alerts">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          className={cx(
            "inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-bold ring-1",
            i.tone === "danger" ? "bg-red-50 text-red-800 ring-red-200" : i.tone === "warn" ? "bg-amber-50 text-amber-900 ring-amber-200" : "bg-brand-50 text-brand-800 ring-brand-100",
          )}
        >
          <Icon name={i.icon} className="size-4" />
          {i.text}
          <Icon name="chevron" className="size-4 opacity-60" />
        </Link>
      ))}
    </div>
  );
}
