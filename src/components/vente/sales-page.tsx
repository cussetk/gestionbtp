/**
 * Page de vente (visiteurs non connectés sur « / ») : essai gratuit de 14 jours, ouvert après validation.
 * Les captures viennent de l'espace de démonstration (données fictives) : public/vente/*.webp.
 */
import Image from "next/image";
import Link from "@/components/link";
import { Icon, type IconName } from "@/components/ui";
import { APP_NAME } from "@/lib/config";
import { OFFER } from "@/lib/offer";
import { TRIAL_DAYS } from "@/lib/trial";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";

const CTA = `Démarrer mon essai gratuit de ${TRIAL_DAYS}\u00a0jours`;

const PLATE: [string, string][] = [
  ["Durée", `${TRIAL_DAYS} jours`],
  ["Carte bancaire", "Non demandée"],
  ["Ouverture", "Validée sous 24 h"],
  ["Données", "Hébergées dans l'UE"],
  ["Sans réseau", "Oui"],
  ["Engagement", "Aucun"],
];

const FEATURES = [
  {
    img: "/vente/acompte.webp",
    alt: "Facture d'acompte tirée d'un devis, payée par carte bancaire, dans l'application",
    title: "Le devis chez le client, la facture le soir même",
    text: "Composez le devis depuis votre catalogue, faites-le signer sur l'écran, transformez-le en facture d'un geste et envoyez-la par WhatsApp ou par e-mail. Numérotation, mentions obligatoires et taux de TVA des DOM sont gérés pour vous, et chaque facture affiche votre marge.",
    points: ["PDF et Factur-X", "Acomptes et avoirs", "Relance des devis en attente"],
  },
  {
    img: "/vente/fluides.webp",
    alt: "Liste des contrôles d'étanchéité à faire, par équipement, dans l'application",
    title: "Les fluides frigorigènes sans paperasse",
    text: "Chaque intervention alimente le registre : charge, récupération, bouteille utilisée. La fiche CERFA 15497 se remplit toute seule, les contrôles d'étanchéité à venir sont listés par équipement, et le bilan annuel est prêt quand on vous le demande.",
    points: ["Registre et bouteilles", "CERFA 15497 prérempli", "Bilan annuel"],
  },
  {
    img: "/vente/contrats.webp",
    alt: "Contrats d'entretien avec visites à planifier et facture à préparer",
    title: "Des contrats d'entretien qui ne s'oublient plus",
    text: "Les visites à planifier remontent d'elles-mêmes et les factures périodiques sont préparées à l'avance. Vous vérifiez, vous validez : rien ne part sans vous.",
    points: ["Visites à planifier", "Facturation périodique", "Rapport signé sur place"],
  },
  {
    img: "/vente/tresorerie.webp",
    alt: "Prévision de trésorerie sur 13 semaines avec le point bas",
    title: "Savoir où en sera votre compte dans trois mois",
    text: "Factures à encaisser, achats à payer, contrats à venir : la trésorerie se projette sur 13 semaines à partir du solde que vous indiquez. Votre comptable récupère ses écritures (fichier FEC) sans vous redemander les pièces.",
    points: ["Prévision sur 13 semaines", "Pointage bancaire", "Export pour le comptable"],
  },
];

const MORE: { icon: IconName; text: string }[] = [
  { icon: "calendar", text: "Planning de l'équipe, avec des droits choisis pour chacun" },
  { icon: "camera", text: "Fiche d'intervention avec photos et signature du client" },
  { icon: "tag", text: "Parc d'équipements, avec un QR code collé sur chaque appareil" },
  { icon: "box", text: "Achats, commandes fournisseurs et stock" },
  { icon: "upload", text: "Grilles de prix fournisseurs lues par l'IA, que vous validez ligne par ligne" },
  { icon: "globe", text: "Fonctionne sans réseau : tout part dès que le téléphone capte" },
];

const STEPS = [
  { title: "Vous créez votre espace", text: "Nom de l'entreprise, e-mail, mot de passe : deux minutes." },
  { title: "Nous l'ouvrons et on vous appelle", text: "En général dans la journée. Un appel de 20 minutes pour régler vos documents et importer votre catalogue." },
  { title: `Vous l'utilisez ${TRIAL_DAYS} jours`, text: "Toutes les fonctions, avec votre équipe, sur vos vrais chantiers." },
  { title: "Vous décidez", text: "Sans abonnement, l'accès s'arrête simplement. Rien n'est prélevé, vos données restent récupérables 30 jours." },
];

const HERO_POINTS = [
  "Devis signé chez le client, facture envoyée le soir même",
  "Registre des fluides et CERFA 15497 remplis pour vous",
  "Fonctionne sur le téléphone, même sans réseau",
];

/** Formats et règles que l'application produit déjà (pas des partenariats). */
const COMPLIANCE = ["Factur-X", "Fichier FEC pour le comptable", "CERFA 15497", "TVA des DOM", "Données hébergées dans l'UE"];

const BEFORE_AFTER: { before: string; after: string }[] = [
  { before: "Devis tapés le soir sur Word ou Excel", after: "Devis fait chez le client depuis votre catalogue, signé sur l'écran" },
  { before: "Fiches fluides et CERFA remplis à la main", after: "Registre tenu à chaque intervention, CERFA 15497 prérempli" },
  { before: "Contrats d'entretien suivis de tête", after: "Visites et factures périodiques qui remontent toutes seules" },
  { before: "Relances oubliées, factures impayées", after: "Devis en attente et retards de paiement listés chaque matin" },
  { before: "Sac de factures pour le comptable", after: "Export comptable prêt, pointage bancaire fait au fil de l'eau" },
];

const PROFILES: { icon: IconName; title: string; text: string }[] = [
  { icon: "user", title: "Vous travaillez seul", text: "Tout se fait depuis le téléphone : devis, intervention, facture, encaissement. Le soir, il ne reste rien à ressaisir." },
  { icon: "users", title: "Vous avez 2 à 5 personnes", text: "Planning partagé, fiches d'intervention par technicien, droits choisis pour chacun : le technicien ne voit pas les marges." },
  { icon: "doc", title: "Vous avez un comptable", text: "Invitez-le avec un accès comptable : il récupère lui-même les journaux et le fichier FEC." },
];

const EINVOICE = [
  { date: "1er septembre 2026", text: "Toutes les entreprises doivent pouvoir recevoir des factures électroniques.", done: true },
  { date: "1er septembre 2027", text: "Les TPE et PME doivent émettre leurs factures en format électronique.", done: false },
];

const FAQ = [
  {
    q: "Est-ce compliqué à prendre en main ?",
    a: "L'application a été pensée pour être utilisée debout, sur le chantier, avec un téléphone. À l'ouverture de votre espace, on vous appelle pour régler vos documents et importer votre catalogue avec vous.",
  },
  {
    q: "Puis-je arrêter quand je veux ?",
    a: "Oui. Pendant l'essai, aucun moyen de paiement n'est demandé : si vous ne continuez pas, l'accès s'arrête simplement, sans rien à résilier.",
  },
  {
    q: "Que deviennent mes données après l'essai ?",
    a: "Elles sont conservées 30 jours, le temps de décider ou de les récupérer. Vos documents se téléchargent en PDF et votre comptabilité s'exporte à tout moment.",
  },
  {
    q: "Où sont stockées mes données ?",
    a: "Dans l'Union européenne, à Francfort. Elles restent les vôtres et ne sont jamais revendues.",
  },
  {
    q: "Et quand il n'y a pas de réseau sur le chantier ?",
    a: "Les fiches, clients et équipements déjà ouverts restent consultables, et ce que vous saisissez est envoyé dès que le téléphone capte à nouveau.",
  },
  {
    q: "Puis-je reprendre mon catalogue fournisseur ?",
    a: "Oui : envoyez la grille de prix de votre fournisseur, l'IA la lit et vous validez les lignes une par une avant qu'elles n'entrent dans votre catalogue.",
  },
  {
    q: "Combien de personnes peuvent l'utiliser ?",
    a: "Toute votre équipe : chaque membre a son accès, avec les droits que vous choisissez (par exemple, un technicien ne voit ni les marges ni la trésorerie).",
  },
  {
    q: "Mon comptable peut-il y accéder ?",
    a: "Oui : invitez-le avec un accès comptable. Il consulte les journaux, pointe la banque et télécharge le fichier des écritures (FEC) lui-même.",
  },
  {
    q: "Je suis aux Antilles ou à La Réunion : c'est adapté ?",
    a: "Oui, l'application est pensée avec et pour les DOM : heure locale sur le planning et les documents, taux de TVA à 8,5 % et 2,1 %.",
  },
  {
    q: "Faut-il installer quelque chose ?",
    a: "Non. ClimTerrain s'ouvre dans le navigateur et s'ajoute à l'écran d'accueil du téléphone comme une application.",
  },
];

function Phone({ src, alt, priority = false, className = "" }: { src: string; alt: string; priority?: boolean; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-[2.25rem] border-[9px] border-glacier-900 bg-glacier-900 shadow-[0_30px_60px_-20px_rgba(12,36,51,0.55)] ${className}`}>
      <Image src={src} alt={alt} width={390} height={844} priority={priority} sizes="(min-width: 1024px) 320px, 70vw" className="block h-auto w-full rounded-[1.6rem]" />
    </div>
  );
}

/** Plaque signalétique : ce que tout climaticien lit d'abord sur un appareil. */
function Nameplate() {
  return (
    <div className="nameplate w-[17.5rem] rounded-lg p-4 text-glacier-950">
      <div className="mb-2 flex items-baseline justify-between border-b border-glacier-950/25 pb-2">
        <span className="font-display text-xl font-bold uppercase tracking-wider">{APP_NAME}</span>
        <span className="font-display text-sm font-semibold">Essai gratuit</span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {PLATE.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-glacier-950/70">{k}</dt>
            <dd className="text-right font-bold">{v}</dd>
          </div>
        ))}
      </dl>
      <span className="screw left-1.5 top-1.5" aria-hidden="true" />
      <span className="screw right-1.5 top-1.5" aria-hidden="true" />
      <span className="screw bottom-1.5 left-1.5" aria-hidden="true" />
      <span className="screw bottom-1.5 right-1.5" aria-hidden="true" />
    </div>
  );
}

function Check({ className = "" }: { className?: string }) {
  return (
    <span className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-copper-300 text-glacier-950 ${className}`}>
      <Icon name="check" className="size-4" />
    </span>
  );
}

function Cta({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/inscription"
      className={`inline-flex min-h-14 items-center justify-center rounded-xl bg-copper-300 px-6 text-center text-lg font-bold text-glacier-950 shadow-sm transition-colors hover:bg-[#ecc39d] ${className}`}
    >
      {CTA}
    </Link>
  );
}

export function SalesPage() {
  const price = OFFER.monthlyPriceHt;
  const wa = OFFER.whatsapp;
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      {/* Échéance réglementaire, comme les grands logiciels du bâtiment */}
      <a href="#facturation-electronique" className="block bg-copper-300 px-4 py-2 text-center text-sm font-bold text-glacier-950" style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}>
        Facturation électronique : émission obligatoire pour les TPE le 1er septembre 2027. Voir où en est ClimTerrain
      </a>
      <header className="sticky top-0 z-20 bg-glacier-950/95 text-white backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-brand-600">
              <Icon name="drop" className="size-5" />
            </span>
            <span className="text-lg font-bold">{APP_NAME}</span>
          </Link>
          <nav className="flex items-center gap-1">
            <Link href="/connexion" className="rounded-lg px-3 py-2 font-bold text-glacier-300 hover:text-white">
              Se connecter
            </Link>
            <Link href="/inscription" className="hidden rounded-lg bg-copper-300 px-4 py-2 font-bold text-glacier-950 sm:inline-block">
              Essai gratuit
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Accroche */}
        <section className="overflow-hidden bg-glacier-950 text-white">
          <div className="mx-auto grid max-w-6xl gap-12 px-4 pb-16 pt-8 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:px-8 lg:pb-24 lg:pt-14">
            <div>
              <p className="mb-4 text-glacier-300">Conçu en Guadeloupe pour les entreprises de climatisation de 1 à 5 personnes, en métropole et dans les DOM</p>
              <h1 className="font-display text-[2.6rem] font-bold leading-[1.02] sm:text-6xl">Vos devis, vos interventions et vos fluides, dans votre téléphone.</h1>
              <ul className="mt-6 space-y-3 text-lg">
                {HERO_POINTS.map((p) => (
                  <li key={p} className="flex gap-3">
                    <Check />
                    <span className="text-white/90">{p}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Cta />
                {wa && (
                  <a href={`https://wa.me/${wa}`} className="inline-flex min-h-14 items-center justify-center rounded-xl px-5 font-bold text-white ring-1 ring-glacier-800 hover:bg-glacier-900">
                    Demander une démo sur WhatsApp
                  </a>
                )}
              </div>
              <p className="mt-3 text-sm text-glacier-300">Sans carte bancaire, sans engagement. Votre espace est ouvert en général dans la journée, avec un appel pour bien démarrer.</p>
            </div>
            <div className="relative mx-auto w-full max-w-[22rem] pb-24 lg:pb-16">
              <Phone src="/vente/facture.webp" alt="Une facture d'installation dans ClimTerrain, sur téléphone" priority className="ml-auto w-[78%]" />
              <div className="absolute bottom-0 left-0 lg:-left-16">
                <Nameplate />
              </div>
            </div>
          </div>
        </section>

        {/* Formats déjà gérés : la confiance par la conformité, sans faux logos */}
        <section className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-5 lg:flex-row lg:items-center lg:gap-6 lg:px-8">
            <p className="shrink-0 font-bold text-glacier-950">Déjà dans l&apos;application</p>
            <ul className="flex flex-wrap gap-2">
              {COMPLIANCE.map((c) => (
                <li key={c} className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-sm font-bold text-glacier-900 ring-1 ring-slate-200">
                  <Icon name="check" className="size-4 text-emerald-700" />
                  {c}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Avant / avec */}
        <section className="mx-auto max-w-6xl px-4 py-16 lg:px-8 lg:py-20">
          <h2 className="max-w-3xl font-display text-4xl font-bold leading-tight text-glacier-950 sm:text-5xl">Moins de papier le soir, plus de temps sur les chantiers.</h2>
          <div className="mt-10 overflow-hidden rounded-2xl ring-1 ring-slate-200">
            <div className="hidden grid-cols-2 bg-glacier-950 text-sm font-bold text-white sm:grid">
              <p className="px-5 py-3">Aujourd&apos;hui</p>
              <p className="px-5 py-3">Avec {APP_NAME}</p>
            </div>
            <ul className="divide-y divide-slate-200 bg-white">
              {BEFORE_AFTER.map((r) => (
                <li key={r.before} className="grid sm:grid-cols-2">
                  <p className="flex gap-3 px-5 pb-1 pt-4 text-slate-500 sm:py-4">
                    <Icon name="x" className="mt-0.5 size-5 shrink-0 text-slate-400" />
                    <span className="line-through decoration-slate-300">{r.before}</span>
                  </p>
                  <p className="flex gap-3 px-5 pb-4 pt-1 font-bold text-glacier-950 sm:bg-emerald-50/50 sm:py-4">
                    <Icon name="check" className="mt-0.5 size-5 shrink-0 text-emerald-700" />
                    {r.after}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Fonctions, avec de vraies captures */}
        <section className="mx-auto max-w-6xl px-4 pb-16 lg:px-8 lg:pb-24">
          <h2 className="max-w-2xl font-display text-4xl font-bold leading-tight text-glacier-950 sm:text-5xl">De la visite au paiement, sans ressaisir.</h2>
          <p className="mt-3 max-w-2xl text-lg text-slate-600">Captures de l&apos;espace de démonstration, avec des données fictives.</p>
          <div className="mt-12 space-y-16 lg:space-y-24">
            {FEATURES.map((f, i) => (
              <article key={f.title} className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
                <div className={i % 2 ? "lg:order-2" : ""}>
                  <h3 className="font-display text-3xl font-bold leading-tight text-glacier-950">{f.title}</h3>
                  <p className="mt-3 max-w-[34rem] text-lg leading-relaxed text-slate-700">{f.text}</p>
                  <ul className="mt-5 flex flex-wrap gap-2">
                    {f.points.map((p) => (
                      <li key={p} className="rounded-full bg-white px-3 py-1.5 text-sm font-bold text-glacier-900 ring-1 ring-slate-200">
                        {p}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className={`mx-auto w-[min(17rem,75vw)] ${i % 2 ? "lg:order-1" : ""}`}>
                  <Phone src={f.img} alt={f.alt} />
                </div>
              </article>
            ))}
          </div>
          <div className="mt-16 rounded-2xl bg-glacier-950 px-6 py-8 text-white lg:flex lg:items-center lg:justify-between lg:px-10">
            <p className="font-display text-3xl font-bold">Testez-le sur vos vrais chantiers pendant {TRIAL_DAYS} jours.</p>
            <Cta className="mt-5 w-full lg:mt-0 lg:w-auto" />
          </div>
        </section>

        {/* Et aussi */}
        <section className="border-y border-slate-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-14 lg:px-8">
            <h2 className="font-display text-3xl font-bold text-glacier-950">Et pour le reste de la semaine</h2>
            <ul className="mt-8 grid gap-x-10 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
              {MORE.map((m) => (
                <li key={m.text} className="flex gap-3">
                  <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
                    <Icon name={m.icon} className="size-5" />
                  </span>
                  <span className="text-slate-700">{m.text}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Pour qui */}
        <section className="mx-auto max-w-6xl px-4 py-16 lg:px-8 lg:py-20">
          <h2 className="font-display text-4xl font-bold text-glacier-950 sm:text-5xl">Fait pour les petites entreprises de clim</h2>
          <div className="mt-10 grid gap-6 lg:grid-cols-3">
            {PROFILES.map((p) => (
              <div key={p.title} className="rounded-2xl bg-white p-6 ring-1 ring-slate-200">
                <span className="grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-700">
                  <Icon name={p.icon} className="size-6" />
                </span>
                <h3 className="mt-4 text-xl font-bold text-glacier-950">{p.title}</h3>
                <p className="mt-2 text-slate-700">{p.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Facturation électronique : l'échéance, honnêtement */}
        <section id="facturation-electronique" className="scroll-mt-20 bg-white">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 lg:grid-cols-2 lg:px-8 lg:py-20">
            <div>
              <h2 className="font-display text-4xl font-bold leading-tight text-glacier-950 sm:text-5xl">Facturation électronique : préparez 2027 dès maintenant</h2>
              <p className="mt-4 text-lg leading-relaxed text-slate-700">
                {APP_NAME} produit déjà vos factures au format Factur-X, le format reconnu par l&apos;administration. Le raccordement à une plateforme agréée,
                qui transmettra vos factures, est en préparation pour être prêt avant l&apos;échéance.
              </p>
            </div>
            <ol className="relative space-y-6 border-l-2 border-copper-500 pl-6">
              {EINVOICE.map((e) => (
                <li key={e.date}>
                  <span className={`absolute -left-[0.55rem] mt-1.5 size-4 rounded-full ${e.done ? "bg-copper-500" : "bg-white ring-2 ring-copper-500"}`} />
                  <p className="font-display text-2xl font-bold text-glacier-950">{e.date}</p>
                  <p className="text-slate-700">{e.text}</p>
                </li>
              ))}
              <li>
                <span className="absolute -left-[0.55rem] mt-1.5 size-4 rounded-full bg-emerald-600" />
                <p className="font-display text-2xl font-bold text-glacier-950">Aujourd&apos;hui avec {APP_NAME}</p>
                <p className="text-slate-700">Factures PDF et Factur-X, numérotation continue, factures émises non modifiables.</p>
              </li>
            </ol>
          </div>
        </section>

        {/* Qui est derrière : la confiance par une vraie personne, faute d'avis à afficher */}
        <section className="bg-glacier-950 text-white">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 lg:grid-cols-[1.2fr_1fr] lg:px-8 lg:py-20">
            <div>
              <h2 className="font-display text-4xl font-bold leading-tight sm:text-5xl">Créé par un ancien patron d&apos;entreprise de clim</h2>
              <p className="mt-5 text-lg leading-relaxed text-white/80">
                {OFFER.founderName ? `${OFFER.founderName} a dirigé` : "Son créateur a dirigé"} une entreprise d&apos;installation, d&apos;entretien et de dépannage de
                climatisation en Guadeloupe. {APP_NAME} est l&apos;outil qu&apos;il aurait voulu avoir : pensé pour le terrain, la chaleur et les journées sans réseau, pas
                pour un bureau.
              </p>
              <p className="mt-4 text-lg leading-relaxed text-white/80">
                Pendant l&apos;essai, vous parlez directement avec lui. Vos remarques décident des prochaines fonctions.
              </p>
            </div>
            <ul className="space-y-4 self-center">
              {[
                ["Un appel pour démarrer", "Réglages de vos documents et import de votre catalogue, avec vous."],
                ["Une vraie personne à qui parler", "Pas de standard : la personne qui construit l'application vous répond."],
                ["Programme pionniers", "Les premières entreprises orientent l'application : ce que vous demandez passe en priorité."],
              ].map(([t, d]) => (
                <li key={t} className="flex gap-3 rounded-2xl bg-glacier-900 p-5">
                  <Check />
                  <span>
                    <span className="block font-bold">{t}</span>
                    <span className="text-glacier-300">{d}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* L'essai */}
        <section className="mx-auto max-w-6xl px-4 py-16 lg:px-8 lg:py-24">
          <h2 className="font-display text-4xl font-bold text-glacier-950 sm:text-5xl">Comment se passe l&apos;essai</h2>
          <ol className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="border-t-2 border-copper-500 pt-4">
                <span className="font-display text-5xl font-bold text-copper-500">{i + 1}</span>
                <h3 className="mt-1 text-lg font-bold text-glacier-950">{s.title}</h3>
                <p className="mt-1 text-slate-600">{s.text}</p>
              </li>
            ))}
          </ol>
          {price !== null && (
            <p className="mt-10 text-lg text-slate-700">
              Ensuite : <span className="font-bold text-glacier-950">{price.toLocaleString("fr-FR")} € HT par mois</span>, {OFFER.priceNote}.
            </p>
          )}
          <div className="mt-10">
            <Cta className="w-full sm:w-auto" />
          </div>
        </section>

        {/* Questions */}
        <section className="bg-white">
          <div className="mx-auto max-w-3xl px-4 py-16 lg:py-20">
            <h2 className="font-display text-4xl font-bold text-glacier-950">Vos questions</h2>
            <div className="mt-8 divide-y divide-slate-200 border-y border-slate-200">
              {FAQ.map((f) => (
                <details key={f.q} className="group py-1">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 text-lg font-bold text-glacier-950">
                    {f.q}
                    <Icon name="chevron" className="size-5 shrink-0 rotate-90 text-slate-400 transition-transform group-open:-rotate-90" />
                  </summary>
                  <p className="pb-5 pr-8 leading-relaxed text-slate-700">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Dernier appel */}
        <section className="bg-glacier-950 text-white">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-14 lg:flex-row lg:items-center lg:justify-between lg:px-8">
            <div>
              <h2 className="font-display text-4xl font-bold">Essayez-le sur votre prochain chantier.</h2>
              <p className="mt-2 text-glacier-300">
                {TRIAL_DAYS} jours gratuits, sans carte bancaire, sans engagement.
                {wa && (
                  <>
                    {" "}
                    Une question avant ?{" "}
                    <a href={`https://wa.me/${wa}`} className="font-bold text-white underline">
                      Écrivez-nous sur WhatsApp
                    </a>
                    .
                  </>
                )}
              </p>
            </div>
            <Cta className="w-full lg:w-auto" />
          </div>
        </section>
      </main>

      <footer className="bg-glacier-950 text-sm text-glacier-300" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2 border-t border-glacier-800 px-4 py-6 lg:px-8">
          <span>© 2026 {APP_NAME}, conçu en Guadeloupe</span>
          <Link href="/conditions" className="hover:text-white">
            Conditions
          </Link>
          <Link href="/confidentialite" className="hover:text-white">
            Confidentialité
          </Link>
          <Link href="/sous-traitance" className="hover:text-white">
            Sous-traitance des données
          </Link>
          <Link href="/connexion" className="hover:text-white">
            Se connecter
          </Link>
        </div>
      </footer>
    </div>
  );
}
