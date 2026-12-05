import { APP_NAME } from "@/lib/config";
import { TERMS_DATE, TERMS_VERSION } from "@/lib/legal";
import Link from "@/components/link";
import { Icon } from "@/components/ui";

const DOCS = [
  { href: "/conditions", label: "Conditions de la bêta" },
  { href: "/confidentialite", label: "Confidentialité" },
  { href: "/sous-traitance", label: "Sous-traitance des données" },
] as const;

export default function LegalLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-16 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <header className="mb-6 flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-600 text-white">
          <Icon name="drop" className="size-6" />
        </span>
        <Link href="/" className="text-lg font-bold">
          {APP_NAME}
        </Link>
      </header>
      <nav aria-label="Documents" className="mb-6 flex flex-wrap gap-2">
        {DOCS.map((d) => (
          <Link key={d.href} href={d.href} className="rounded-full bg-white px-3 py-1.5 text-sm font-bold text-brand-700 ring-1 ring-slate-200">
            {d.label}
          </Link>
        ))}
      </nav>
      <article className="legal rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70 sm:p-8">{children}</article>
      <p className="mt-4 text-sm text-slate-500">
        Version {TERMS_VERSION}, du {TERMS_DATE}.
      </p>
    </main>
  );
}
