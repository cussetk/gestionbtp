import { PROSPECT_STAGES, PRIORITIES, dueOf, fillTemplate, stageLabel, whatsappNumber, type Template } from "@/lib/prospects";
import { formatIsoDate } from "@/lib/dates";
import { Icon, cx } from "../ui";

const STAGE_TONE: Record<string, string> = {
  slate: "bg-slate-100 text-slate-700",
  sky: "bg-sky-50 text-sky-800",
  violet: "bg-violet-50 text-violet-800",
  brand: "bg-brand-50 text-brand-800",
  amber: "bg-amber-50 text-amber-900",
  emerald: "bg-emerald-50 text-emerald-900",
  red: "bg-red-50 text-red-800",
};

const STAGE_BAR: Record<string, string> = {
  slate: "#64748b",
  sky: "#0b74a8",
  violet: "#6d5bd0",
  brand: "#0e7490",
  amber: "#c58a12",
  emerald: "#1f8f4e",
  red: "#c2410c",
};

/** Couleur pleine d'une étape (barres de l'entonnoir). */
export function stageColor(stage: string): string {
  return STAGE_BAR[PROSPECT_STAGES.find((s) => s.key === stage)?.tone ?? "slate"];
}

export function stageTone(stage: string): string {
  return STAGE_TONE[PROSPECT_STAGES.find((s) => s.key === stage)?.tone ?? "slate"];
}

export function StageChip({ stage }: { stage: string }) {
  return <span className={cx("inline-flex rounded-full px-2 py-0.5 text-xs font-bold", stageTone(stage))}>{stageLabel(stage)}</span>;
}

export function PriorityDot({ priority }: { priority: string | null }) {
  if (!priority) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-600" title={`Priorité ${PRIORITIES[priority as keyof typeof PRIORITIES]?.toLowerCase()}`}>
      <span className={cx("size-2 rounded-full", priority === "haute" ? "bg-red-500" : priority === "moyenne" ? "bg-amber-400" : "bg-slate-300")} aria-hidden />
      {PRIORITIES[priority as keyof typeof PRIORITIES]}
    </span>
  );
}

/** Échéance de la prochaine action, en mots. */
export function DueLabel({ on, today, action }: { on: string | null; today: string; action?: string | null }) {
  const d = dueOf(on, today);
  if (d === "aucune") return <span className="text-xs text-amber-700">Pas de prochaine action</span>;
  const text = d === "retard" ? `En retard · ${formatIsoDate(on, "medium")}` : d === "aujourdhui" ? "Aujourd'hui" : formatIsoDate(on, "medium");
  return (
    <span className={cx("text-xs", d === "retard" ? "font-bold text-red-700" : d === "aujourdhui" ? "font-bold text-brand-700" : "text-slate-500")} data-due={d}>
      {action ? `${action} · ` : ""}
      {text}
    </span>
  );
}

export function waLink(phone: string | null, text?: string): string | null {
  const n = whatsappNumber(phone);
  if (!n) return null;
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

export function mailLink(email: string | null, subject?: string, body?: string): string | null {
  if (!email) return null;
  const q = new URLSearchParams();
  if (subject) q.set("subject", subject);
  if (body) q.set("body", body);
  const qs = q.toString().replace(/\+/g, "%20");
  return `mailto:${email}${qs ? `?${qs}` : ""}`;
}

/** Lien prêt à envoyer à partir d'un modèle (WhatsApp ou e-mail). */
export function templateLink(t: Template, p: { contactName: string | null; company: string; city: string | null; phone: string | null; email: string | null }, signupUrl: string): string | null {
  const vars = { contact: p.contactName, entreprise: p.company, commune: p.city, lien: signupUrl };
  const body = fillTemplate(t.body, vars);
  return t.channel === "email" ? mailLink(p.email, t.subject ? fillTemplate(t.subject, vars) : undefined, body) : waLink(p.phone, body);
}

/** Boutons d'appel / WhatsApp / e-mail. */
export function ContactButtons({ phone, email, size = "md" }: { phone: string | null; email: string | null; size?: "md" | "lg" }) {
  const base = cx("inline-flex items-center justify-center gap-2 rounded-xl font-bold transition active:scale-[0.98]", size === "lg" ? "min-h-12 px-5" : "min-h-10 px-3 text-sm");
  const wa = waLink(phone);
  return (
    <div className="flex flex-wrap gap-2">
      {phone && (
        <a href={`tel:${phone.replace(/\s/g, "")}`} className={cx(base, "bg-glacier-950 text-white")}>
          <Icon name="phone" className="size-4" /> Appeler
        </a>
      )}
      {wa && (
        <a href={wa} target="_blank" rel="noopener noreferrer" className={cx(base, "bg-[#1f8f4e] text-white")}>
          <Icon name="whatsapp" className="size-4" /> WhatsApp
        </a>
      )}
      {email && (
        <a href={`mailto:${email}`} className={cx(base, "bg-white text-slate-800 ring-1 ring-slate-300")}>
          <Icon name="mail" className="size-4" /> E-mail
        </a>
      )}
    </div>
  );
}
