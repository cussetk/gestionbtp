/** Briques d'interface (composants serveur ou client, sans état). */
import Link from "@/components/link";
import type { ComponentProps, ReactNode } from "react";

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

// ─── Icônes (traits simples, 24 px) ─────────────────────────────────────────

const paths = {
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2",
  mail: "M4 6h16v12H4zM4 7l8 6 8-6",
  pin: "M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  plus: "M12 5v14M5 12h14",
  back: "M15 18l-6-6 6-6",
  chevron: "M9 6l6 6-6 6",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  users: "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM21 19v-1a4 4 0 0 0-3-3.9M15.5 3.1a3.5 3.5 0 0 1 0 6.8",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  box: "M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10",
  drop: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z",
  edit: "M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4",
  building: "M4 21V5l8-2v18M12 7l8 2v12M8 9h1M8 13h1M8 17h1M15 12h2M15 16h2M3 21h18",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  key: "M15 7a4 4 0 1 1-3.9 5H3v3h3v3h3v-3h2.1",
  locate: "M12 2v3M12 19v3M2 12h3M19 12h3M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  logout: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
  archive: "M3 5h18v4H3zM5 9v10h14V9M10 13h4",
  menu: "M4 7h16M4 12h16M4 17h16",
  shield: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z",
  trophy: "M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16M10 20.5a2 2 0 0 0 4 0",
  bellOff: "M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l1.5 2H8M10 20.5a2 2 0 0 0 4 0M4 4l16 16",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  copy: "M8 8h11v11H8zM5 16V5h11",
  whatsapp: "M4 20l1.3-3.8A8 8 0 1 1 8 19zM9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.4-2-1-1 .8a4 4 0 0 1-2.1-2.1l.8-1-1-2z",
  check: "M5 12.5l4.5 4.5L19 7",
  x: "M6 6l12 12M18 6L6 18",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  ban: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM5.6 5.6l12.8 12.8",
  doc: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  truck: "M3 6h11v10H3zM14 9h4l3 3v4h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  home: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  badge: "M4 6h16v13H4zM9 3h6v3H9zM9 11a2 2 0 1 0 4 0 2 2 0 0 0-4 0M7 17c.6-1.8 2-2.5 4-2.5s3.4.7 4 2.5",
  camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  tag: "M3 12V4h8l10 10-8 8zM7.5 8.5h.01",
  upload: "M12 16V4M7 9l5-5 5 5M4 20h16",
  book: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11M9 8h6",
  wallet: "M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a1 1 0 0 1-1-1zM4 7V6a2 2 0 0 1 2-2h10v3M16 13.5h.01",
  funnel: "M4 5h16l-6 7.5V18l-4 2v-7.5z",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff: "M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.8 9.8 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  tool: "M14.7 6.3a4 4 0 0 0-5.4 5.1L3 17.7V21h3.3l6.3-6.3a4 4 0 0 0 5.1-5.4l-2.6 2.6-2.4-.6-.6-2.4z",
  sun: "M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  alert: "M12 3.5l9.5 16.5h-19zM12 10v4.5M12 17.5h.01",
  timeline: "M3 6h9M7 12h12M5 18h8M3 3v18",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z",
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

// ─── Mise en page ───────────────────────────────────────────────────────────

export function PageHeader({
  title,
  subtitle,
  back,
  action,
  primary,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: string;
  action?: ReactNode;
  /** Action principale de la page, affichée en bouton sur ordinateur (sur téléphone : bouton flottant). */
  primary?: { href: string; label: string };
}) {
  return (
    <div className="mb-4 flex items-start gap-2 lg:mb-5">
      {back && (
        <Link
          href={back}
          aria-label="Retour"
          className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-slate-200/60 active:bg-slate-200"
        >
          <Icon name="back" className="size-6" />
        </Link>
      )}
      <div className="min-w-0 flex-1 pt-1.5">
        <h1 className="text-[22px] font-bold leading-tight break-words lg:text-[28px]">{title}</h1>
        {subtitle && <div className="mt-0.5 text-sm text-slate-500 lg:text-[15px]">{subtitle}</div>}
      </div>
      {action}
      {primary && (
        <span className="hidden md:block">
          <Link href={primary.href} className={buttonStyles.primary}>
            <Icon name="plus" className="size-5" /> {primary.label}
          </Link>
        </span>
      )}
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("glass rounded-2xl bg-white p-4 shadow-sm ring-1 ring-line", className)}>{children}</section>;
}

/**
 * Panneau titré (refonte v1) : titre court, compteur, lien d'action à droite (« Tout voir », « Planning »).
 * Le contenu va bord à bord quand `flush` (listes, tableaux).
 */
export function Panel({
  title,
  count,
  hint,
  action,
  children,
  className,
  flush,
  id,
}: {
  title: ReactNode;
  count?: number | null;
  hint?: ReactNode;
  action?: { href: string; label: string } | ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
  id?: string;
}) {
  const act =
    action && typeof action === "object" && "href" in (action as object) ? (
      <Link href={(action as { href: string }).href} className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-sm font-bold text-brand-700 hover:bg-brand-50">
        {(action as { label: string }).label} <Icon name="chevron" className="size-4" />
      </Link>
    ) : (
      (action as ReactNode)
    );
  return (
    <section id={id} className={cx("glass flex min-w-0 flex-col rounded-2xl bg-white shadow-sm ring-1 ring-line", className)}>
      <header className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-3 lg:px-5">
        <h2 className="text-[15px] font-bold text-ink lg:text-base">{title}</h2>
        {count != null && <span className="num rounded-md bg-glacier-950 px-1.5 text-sm leading-6 text-white">{count}</span>}
        {hint && <span className="text-sm text-slate-500">{hint}</span>}
        {act && <span className="ml-auto">{act}</span>}
      </header>
      <div className={cx("min-w-0 flex-1", flush ? "pb-2" : "px-4 pb-4 pt-2 lg:px-5")}>{children}</div>
    </section>
  );
}

export type Tone = "late" | "warn" | "ok" | "info" | "neutral";

/** Puce d'état : la couleur suit la sémantique unique, le mot est toujours écrit. */
export function Chip({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-bold",
        tone === "neutral" ? "bg-slate-100 text-slate-700" : `tone-${tone}`,
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * Ligne d'action « À traiter » : pastille d'icône, quoi, pour qui, et un verbe à droite.
 * Toute la ligne est cliquable ; le verbe dit ce qui va se passer.
 */
export function ActionItem({ href, icon, tone = "info", title, sub, verb }: { href: string; icon: IconName; tone?: Tone; title: ReactNode; sub?: ReactNode; verb: string }) {
  return (
    <Link href={href} className="group flex min-h-14 items-center gap-3 rounded-xl px-2 py-2 hover:bg-slate-50 active:bg-slate-100">
      <span className={cx("grid size-9 shrink-0 place-items-center rounded-lg", tone === "neutral" ? "bg-slate-100 text-slate-600" : `tone-${tone}`)}>
        <Icon name={icon} className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-bold leading-snug text-ink">{title}</span>
        {sub && <span className="block truncate text-[13px] text-slate-500">{sub}</span>}
      </span>
      <span className="inline-flex shrink-0 items-center gap-0.5 text-sm font-bold text-brand-700 group-hover:underline">
        <span className="hidden sm:inline">{verb}</span>
        <Icon name="chevron" className="size-4" />
      </span>
    </Link>
  );
}

/**
 * Ruban de chiffres : cellules séparées par un filet, chiffre étroit lisible comme un manomètre.
 * S'adapte seul : 2 colonnes sur téléphone, toutes en ligne dès qu'il y a la place.
 */
export function StatRibbon({ items, className }: { items: { label: ReactNode; value: ReactNode; unit?: string; sub?: ReactNode; href?: string; tone?: Tone; testId?: string }[]; className?: string }) {
  return (
    <div className={cx("glass grid grid-cols-2 overflow-hidden rounded-2xl bg-white ring-1 ring-line sm:[grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]", className)}>
      {items.map((it, i) => {
        const body = (
          <>
            <span className="block text-[13px] text-slate-500">{it.label}</span>
            <span className={cx("num mt-0.5 block whitespace-nowrap text-[28px] leading-none lg:text-[32px]", it.tone === "late" && "text-late", it.tone === "warn" && "text-warn", it.tone === "ok" && "text-ok")}>
              {it.value}
              {it.unit && <span className="ml-1 text-base font-semibold text-slate-500">{it.unit}</span>}
            </span>
            {it.sub && <span className="mt-1 block text-[13px] text-slate-600">{it.sub}</span>}
          </>
        );
        const cls = "block min-w-0 border-line px-4 py-3 [border-right-width:1px] [border-bottom-width:1px] lg:px-5";
        return it.href ? (
          <Link key={i} href={it.href} className={cx(cls, "hover:bg-slate-50")} data-testid={it.testId}>
            {body}
          </Link>
        ) : (
          <div key={i} className={cls} data-testid={it.testId}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Mise en page d'un module : la liste (ou la fiche) au centre, un panneau « à surveiller » à droite
 * dès que l'écran est large. Sur téléphone le panneau passe au-dessus, en version courte.
 */
export function ModuleLayout({ children, aside, asideFirst }: { children: ReactNode; aside?: ReactNode; asideFirst?: boolean }) {
  if (!aside) return <>{children}</>;
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]">
      <div className={cx("min-w-0", asideFirst && "order-2 xl:order-1")}>{children}</div>
      <aside className={cx("min-w-0 space-y-4 xl:sticky xl:top-24", asideFirst && "order-1 xl:order-2")}>{aside}</aside>
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 mt-6 flex items-center justify-between px-1">
      <h2 className="text-base font-bold text-ink">{children}</h2>
      {action}
    </div>
  );
}

export type EmptyAction = { href: string; label: string; primary?: boolean };

/**
 * Écran vide : dit à quoi sert la page et propose l'action utile (créer, importer, reprendre
 * l'historique). Les actions ne sont passées que si l'utilisateur a le droit de les faire.
 */
export function EmptyState({ title, children, actions }: { title: string; children?: ReactNode; actions?: (EmptyAction | false | null | undefined)[] }) {
  const list = (actions ?? []).filter((a): a is EmptyAction => !!a);
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 px-5 py-6 text-center" data-empty>
      <p className="font-bold text-ink">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-prose text-sm text-slate-500">{children}</div>}
      {list.length > 0 && (
        <div className="mt-5 flex flex-col items-stretch justify-center gap-2 sm:flex-row sm:items-center">
          {list.map((a, i) => (
            <Link key={a.href} href={a.href} className={cx(a.primary ?? i === 0 ? buttonStyles.primary : buttonStyles.secondary)}>
              {a.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Boutons et liens ───────────────────────────────────────────────────────

const buttonBase =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-lg px-5 text-base font-bold transition active:scale-[0.98] disabled:opacity-60 lg:min-h-11";
export const buttonStyles = {
  primary: cx(buttonBase, "bg-brand-600 text-white shadow-sm hover:bg-brand-700 active:bg-brand-700"),
  secondary: cx(buttonBase, "bg-white text-ink ring-1 ring-line hover:bg-slate-50 active:bg-slate-100"),
  danger: cx(buttonBase, "bg-white text-red-700 ring-1 ring-red-200 active:bg-red-50"),
  ghost: cx(buttonBase, "text-brand-700 active:bg-brand-50"),
  whatsapp: cx(buttonBase, "bg-[#1f8f4e] text-white shadow-sm active:bg-[#18733e]"),
};

export function ButtonLink({
  variant = "primary",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: keyof typeof buttonStyles }) {
  return <Link {...props} className={cx(buttonStyles[variant], className)} />;
}

/** Bouton d'action rond en bas à droite (au-dessus de la barre de navigation). */
export function Fab({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="fixed right-4 z-30 flex h-14 items-center gap-2 rounded-full bg-brand-600 pl-4 pr-5 font-bold text-white shadow-lg shadow-brand-900/25 active:bg-brand-700 md:hidden"
      style={{ bottom: "calc(5.25rem + env(safe-area-inset-bottom))" }}
    >
      <Icon name="plus" className="size-6" />
      {label}
    </Link>
  );
}

/** Ligne d'action (appeler, écrire, itinéraire…) : grande zone tactile. */
export function ActionRow({
  href,
  icon,
  children,
  hint,
  external,
}: {
  href: string;
  icon: IconName;
  children: ReactNode;
  hint?: string;
  external?: boolean;
}) {
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className="-mx-2 flex min-h-12 items-center gap-3 rounded-xl px-2 py-2 active:bg-slate-100"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">
        <Icon name={icon} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-words">{children}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
    </a>
  );
}

// ─── Formulaires ────────────────────────────────────────────────────────────

export function Field({
  label,
  name,
  error,
  hint,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-medium text-slate-700">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${name}-error`} className="mt-1 text-sm font-medium text-red-600">
          {error}
        </p>
      ) : (
        hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>
      )}
    </div>
  );
}

export function TextInput({
  name,
  error,
  ...props
}: ComponentProps<"input"> & { name: string; error?: string }) {
  return (
    <input
      id={name}
      name={name}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${name}-error` : undefined}
      className="input"
      {...props}
    />
  );
}

export function TextArea({
  name,
  error,
  ...props
}: ComponentProps<"textarea"> & { name: string; error?: string }) {
  return (
    <textarea
      id={name}
      name={name}
      rows={3}
      aria-invalid={error ? true : undefined}
      className="input"
      {...props}
    />
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700 ring-1 ring-red-200">
      {message}
    </p>
  );
}
