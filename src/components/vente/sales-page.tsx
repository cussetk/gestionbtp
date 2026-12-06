/**
 * Page de vente (visiteurs non connectés sur « / ») : essai gratuit de 14 jours, ouvert après validation.
 * Thème sombre, 3D et mouvements au défilement (vente.css, motion.tsx).
 * Les captures viennent de l'espace de démonstration (données fictives) : public/vente/*.webp.
 */
import Link from "@/components/link";
import { Icon, type IconName } from "@/components/ui";
import { APP_NAME } from "@/lib/config";
import { OFFER, whatsappLink } from "@/lib/offer";
import { TRIAL_DAYS } from "@/lib/trial";
import { FeatureScroller, type Feature } from "./feature-scroller";
import { Faq } from "./faq";
import { Reveal, ScrollScene, Spotlight } from "./motion";
import { PhoneFrame, Screen } from "./phone";
import { Pricing } from "./pricing";
import { ProductTour, type TourStep } from "./product-tour";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "./vente.css";

const CTA = `Démarrer mon essai gratuit de ${TRIAL_DAYS} jours`;
const DEMO_TEXT = "Bonjour Kévin, je suis climaticien et je voudrais une démo de ClimTerrain.";

const HERO_TITLE = "Vos devis, vos interventions et vos fluides, dans votre téléphone.";
const HERO_POINTS = ["Devis signé chez le client, facture envoyée le soir même", "Registre des fluides et CERFA 15497 remplis pour vous", "Fonctionne sur le téléphone, même sans réseau"];

const PLATE: [string, string][] = [
  ["Durée", `${TRIAL_DAYS} jours`],
  ["Carte bancaire", "Non demandée"],
  ["Ouverture", "Validée sous 24 h"],
  ["Données", "Hébergées dans l'UE"],
  ["Sans réseau", "Oui"],
  ["Engagement", "Aucun"],
];

const TOUR: TourStep[] = [
  { img: "/vente/facture.webp", alt: "Facture d'installation de deux splits", caption: "Le devis signé chez le client devient facture." },
  { img: "/vente/acompte.webp", alt: "Facture d'acompte payée", caption: "Acompte demandé, payé, pointé." },
  { img: "/vente/fluides.webp", alt: "Contrôles d'étanchéité à faire", caption: "Les fluides et le CERFA 15497 se remplissent seuls." },
  { img: "/vente/contrats.webp", alt: "Contrats d'entretien à facturer", caption: "Les contrats d'entretien ne s'oublient plus." },
  { img: "/vente/tresorerie.webp", alt: "Trésorerie prévisionnelle", caption: "Votre trésorerie, 13 semaines à l'avance." },
];

const FEATURES: Feature[] = [
  {
    img: "/vente/acompte.webp",
    alt: "Facture d'acompte tirée d'un devis, payée par carte bancaire",
    title: "Le devis chez le client, la facture le soir même",
    text: "Composez le devis depuis votre catalogue, faites-le signer sur l'écran, transformez-le en facture d'un geste et envoyez-la par WhatsApp. Numérotation, mentions obligatoires et TVA des DOM sont gérées pour vous.",
    points: ["PDF et Factur-X", "Acomptes et avoirs", "Marge affichée"],
  },
  {
    img: "/vente/fluides.webp",
    alt: "Liste des contrôles d'étanchéité à faire, par équipement",
    title: "Les fluides frigorigènes sans paperasse",
    text: "Chaque intervention alimente le registre : charge, récupération, bouteille utilisée. La fiche CERFA 15497 se remplit toute seule et les contrôles d'étanchéité à venir sont listés.",
    points: ["Registre et bouteilles", "CERFA 15497 prérempli", "Bilan annuel"],
  },
  {
    img: "/vente/contrats.webp",
    alt: "Contrats d'entretien avec visites à planifier",
    title: "Des contrats d'entretien qui ne s'oublient plus",
    text: "Les visites à planifier remontent d'elles-mêmes et les factures périodiques sont préparées à l'avance. Vous vérifiez, vous validez : rien ne part sans vous.",
    points: ["Visites à planifier", "Facturation périodique", "Rapport signé sur place"],
    tag: "Pro",
  },
  {
    img: "/vente/tresorerie.webp",
    alt: "Prévision de trésorerie sur 13 semaines",
    title: "Savoir où en sera votre compte dans trois mois",
    text: "Factures à encaisser, achats à payer, contrats à venir : la trésorerie se projette sur 13 semaines. Votre comptable récupère ses écritures sans vous redemander les pièces.",
    points: ["Prévision sur 13 semaines", "Pointage bancaire", "Export FEC"],
    tag: "Expert",
  },
];

const COMPLIANCE = ["Factur-X", "Fichier FEC", "CERFA 15497", "TVA des DOM", "Données dans l'UE"];

const BEFORE_AFTER: { before: string; after: string }[] = [
  { before: "Devis tapés le soir sur Word ou Excel", after: "Devis fait chez le client, signé sur l'écran" },
  { before: "Fiches fluides et CERFA remplis à la main", after: "Registre tenu à chaque intervention, CERFA prérempli" },
  { before: "Contrats d'entretien suivis de tête", after: "Visites et factures périodiques qui remontent seules" },
  { before: "Relances oubliées, factures impayées", after: "Devis en attente et retards listés chaque matin" },
  { before: "Sac de factures pour le comptable", after: "Export comptable prêt, banque pointée au fil de l'eau" },
];

const MORE: { icon: IconName; text: string }[] = [
  { icon: "calendar", text: "Planning de l'équipe, droits choisis pour chacun" },
  { icon: "camera", text: "Fiche d'intervention avec photos et signature" },
  { icon: "tag", text: "Parc d'équipements avec QR code sur chaque appareil" },
  { icon: "box", text: "Achats, commandes fournisseurs et stock" },
  { icon: "upload", text: "Grilles de prix fournisseurs lues par l'IA, validées par vous" },
  { icon: "globe", text: "Sans réseau : tout part dès que le téléphone capte" },
];

const PROFILES: { icon: IconName; title: string; text: string }[] = [
  { icon: "user", title: "Vous travaillez seul", text: "Tout depuis le téléphone : devis, intervention, facture, encaissement. Le soir, il ne reste rien à ressaisir." },
  { icon: "users", title: "Vous êtes 2 à 5", text: "Planning partagé, fiches par technicien, droits choisis : le technicien ne voit pas les marges." },
  { icon: "doc", title: "Vous avez un comptable", text: "Invitez-le avec un accès comptable : il récupère lui-même les journaux et le fichier FEC." },
];

const STEPS = [
  { title: "Vous créez votre espace", text: "Nom de l'entreprise, e-mail, mot de passe : deux minutes." },
  { title: "Nous l'ouvrons", text: "En général dans la journée. Sur demande, un appel pour régler vos documents et importer votre catalogue." },
  { title: `${TRIAL_DAYS} jours, tout inclus`, text: "Toutes les fonctions de l'offre Expert, avec votre équipe, sur vos vrais chantiers." },
  { title: "Vous choisissez", text: "Une formule, ou rien : sans abonnement l'accès s'arrête, rien n'est prélevé, vos données restent récupérables 30 jours." },
];

const FAQ = [
  { q: "Est-ce compliqué à prendre en main ?", a: "L'application est pensée pour être utilisée debout, sur le chantier, avec un téléphone. Si vous le souhaitez, Kévin vous appelle à l'ouverture de votre espace pour régler vos documents et importer votre catalogue avec vous." },
  { q: "Puis-je arrêter quand je veux ?", a: "Oui. Pendant l'essai, aucun moyen de paiement n'est demandé. En formule mensuelle, il n'y a pas d'engagement." },
  { q: "Que deviennent mes données après l'essai ?", a: "Elles sont conservées 30 jours, le temps de décider ou de les récupérer. Vos documents se téléchargent en PDF et votre comptabilité s'exporte à tout moment." },
  { q: "Où sont stockées mes données ?", a: "Dans l'Union européenne, à Francfort. Elles restent les vôtres et ne sont jamais revendues." },
  { q: "Et quand il n'y a pas de réseau sur le chantier ?", a: "Les fiches, clients et équipements déjà ouverts restent consultables, et ce que vous saisissez est envoyé dès que le téléphone capte à nouveau." },
  { q: "Combien coûte un utilisateur en plus ?", a: "10 € HT par mois en Essentiel, 7 € en Pro et 5 € en Expert. Chaque membre a son accès et les droits que vous choisissez." },
  { q: "Puis-je reprendre mon catalogue fournisseur ?", a: "Oui : envoyez la grille de prix de votre fournisseur, l'IA la lit et vous validez les lignes une par une avant qu'elles n'entrent dans votre catalogue." },
  { q: "Et la facturation électronique obligatoire ?", a: "Réception obligatoire depuis le 1er septembre 2026, émission pour les TPE et PME au 1er septembre 2027. ClimTerrain produit déjà des factures Factur-X ; le raccordement à une plateforme agréée est en préparation." },
  { q: "Je suis aux Antilles ou à La Réunion : c'est adapté ?", a: "Oui, l'application est pensée avec et pour les DOM : heure locale sur le planning et les documents, taux de TVA à 8,5 % et 2,1 %." },
  { q: "Faut-il installer quelque chose ?", a: "Non. ClimTerrain s'ouvre dans le navigateur et s'ajoute à l'écran d'accueil du téléphone comme une application." },
];

function Check() {
  return (
    <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-copper-300 text-[#07141c] shadow-[0_0_16px_rgba(226,180,138,0.55)]">
      <Icon name="check" className="size-4" />
    </span>
  );
}

function Cta({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/inscription"
      className={`inline-flex min-h-14 items-center justify-center rounded-xl bg-copper-300 px-6 text-center text-lg font-bold sm:whitespace-nowrap text-[#07141c] shadow-[0_0_40px_-6px_rgba(226,180,138,0.7)] transition-transform active:scale-[0.98] ${className}`}
    >
      {CTA}
    </Link>
  );
}

function Nameplate() {
  return (
    <div className="nameplate w-[16.5rem] rounded-lg p-4 text-[#0c2433] sm:w-[17.5rem]">
      <div className="mb-2 flex items-baseline justify-between border-b border-[#0c2433]/25 pb-2">
        <span className="font-display text-xl font-bold uppercase tracking-wider">{APP_NAME}</span>
        <span className="font-display text-sm font-semibold">Essai gratuit</span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {PLATE.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-[#0c2433]/70">{k}</dt>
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

function SectionTitle({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <Reveal className="max-w-3xl">
      <h2 className="font-display text-[2.5rem] font-bold leading-[1.02] text-white sm:text-6xl">{children}</h2>
      {sub && <p className="mt-4 text-lg leading-relaxed text-white/70">{sub}</p>}
    </Reveal>
  );
}

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

export function SalesPage() {
  return (
    <div className="vente flex min-h-dvh flex-col">
      <a
        href="#facturation-electronique"
        className="relative z-30 block bg-copper-300 px-4 py-2 text-center text-sm font-bold text-[#07141c]"
        style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
      >
        Facturation électronique : obligatoire pour les TPE le 1er septembre 2027
      </a>
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#07141c]/70 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-brand-600 shadow-[0_0_20px_rgba(56,189,248,0.45)]">
              <Icon name="drop" className="size-5" />
            </span>
            <span className="text-lg font-bold">{APP_NAME}</span>
          </Link>
          <nav className="flex items-center gap-1">
            <a href={whatsappLink(DEMO_TEXT)} className="grid size-10 place-items-center rounded-lg text-emerald-400 hover:bg-white/10" aria-label="Nous écrire sur WhatsApp">
              <Icon name="whatsapp" className="size-6" />
            </a>
            <Link href="/connexion" className="rounded-lg px-3 py-2 font-bold text-white/75 hover:text-white">
              Se connecter
            </Link>
            <Link href="/inscription" className="hidden rounded-lg bg-copper-300 px-4 py-2 font-bold text-[#07141c] sm:inline-block">
              Essai gratuit
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1 overflow-x-clip">
        {/* 1. Accroche : la caméra tourne autour du téléphone pendant qu'on descend */}
        <ScrollScene as="section" mode="exit" className="relative">
          <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden="true" />
          <span className="orb -left-24 top-10 size-80 bg-sky-500" aria-hidden="true" />
          <span className="orb -right-20 top-64 size-72 bg-[#c07a3f]" style={{ animationDelay: "-6s" }} aria-hidden="true" />
          <div className="relative mx-auto grid max-w-6xl gap-10 px-4 pb-20 pt-10 lg:min-h-[calc(100svh-6rem)] lg:grid-cols-[1.1fr_1fr] lg:items-center lg:px-8 lg:pt-6">
            <div>
              <p className="rise text-white/65" style={d(0)}>
                Conçu en Guadeloupe pour les entreprises de climatisation de 1 à 5 personnes, en métropole et dans les DOM
              </p>
              <h1 className="hero-words mt-4 font-display text-[2.75rem] font-bold leading-[1] [perspective:600px] sm:text-7xl">
                {HERO_TITLE.split(" ").map((w, i) => (
                  <span key={i} className="w" style={{ "--i": i } as React.CSSProperties}>
                    {w}&nbsp;
                  </span>
                ))}
              </h1>
              <ul className="mt-7 space-y-3 text-lg">
                {HERO_POINTS.map((p, i) => (
                  <li key={p} className="rise flex gap-3" style={d(700 + i * 120)}>
                    <Check />
                    <span className="text-white/90">{p}</span>
                  </li>
                ))}
              </ul>
              <div className="rise mt-8 flex flex-col gap-3 sm:flex-row sm:items-center" style={d(1100)}>
                <Cta />
                <a href={whatsappLink(DEMO_TEXT)} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl px-5 font-bold text-white ring-1 ring-white/25 hover:bg-white/10">
                  <Icon name="whatsapp" className="size-5 text-emerald-400" />
                  Demander une démo
                </a>
              </div>
              <p className="rise mt-3 text-sm text-white/60" style={d(1200)}>
                Sans carte bancaire, sans engagement. Ouverture en général dans la journée.
              </p>
            </div>
            <div className="hero-camera relative mx-auto w-full max-w-[22rem] pb-20 lg:pb-10">
              <div className="hero-phone relative ml-auto w-[76%]">
                <span className="phone-halo" aria-hidden="true" />
                <PhoneFrame>
                  <Screen src="/vente/facture.webp" alt="Une facture d'installation dans ClimTerrain, sur téléphone" priority />
                </PhoneFrame>
              </div>
              <div className="hero-plate absolute bottom-0 left-0 lg:-left-16">
                <Nameplate />
              </div>
            </div>
          </div>
        </ScrollScene>

        {/* 2. Vidéo de présentation dès le deuxième écran */}
        <section className="relative mx-auto max-w-6xl px-4 pb-20 lg:px-8">
          <Reveal>
            <p className="font-display text-xl font-semibold text-copper-300">Voir avant d&apos;essayer</p>
            <h2 className="mt-1 font-display text-[2.4rem] font-bold leading-[1.02] sm:text-5xl">ClimTerrain en action</h2>
          </Reveal>
          <Reveal className="mt-8" delay={120}>
            <ProductTour steps={TOUR} videoSrc={OFFER.vslSrc || undefined} poster={OFFER.vslPoster || undefined} />
          </Reveal>
        </section>

        {/* 3. Déjà dans l'application */}
        <section className="border-y border-white/10 bg-white/[0.03]">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 lg:flex-row lg:items-center lg:gap-6 lg:px-8">
            <p className="shrink-0 font-bold text-white/80">Déjà dans l&apos;application</p>
            <ul className="flex flex-wrap gap-2">
              {COMPLIANCE.map((c, i) => (
                <Reveal as="li" key={c} delay={i * 70} className="flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-sm font-bold ring-1 ring-white/15">
                  <Icon name="check" className="size-4 text-emerald-400" />
                  {c}
                </Reveal>
              ))}
            </ul>
          </div>
        </section>

        {/* 4. Aujourd'hui / avec ClimTerrain */}
        <section className="relative mx-auto max-w-6xl px-4 py-20 lg:px-8 lg:py-28">
          <SectionTitle>Moins de papier le soir, plus de temps sur les chantiers.</SectionTitle>
          <ul className="mt-10 space-y-3">
            {BEFORE_AFTER.map((r, i) => (
              <Reveal as="li" key={r.before} delay={i * 60} className="glass grid overflow-hidden rounded-2xl sm:grid-cols-2">
                <p className="flex gap-3 px-5 pb-1 pt-4 text-white/45 sm:py-4">
                  <Icon name="x" className="mt-0.5 size-5 shrink-0" />
                  <span className="line-through decoration-white/25">{r.before}</span>
                </p>
                <p className="flex gap-3 px-5 pb-4 pt-1 font-bold text-white sm:bg-emerald-400/[0.07] sm:py-4">
                  <Icon name="check" className="mt-0.5 size-5 shrink-0 text-emerald-400" />
                  {r.after}
                </p>
              </Reveal>
            ))}
          </ul>
        </section>

        {/* 5. Fonctions : téléphone fixe, écrans qui changent */}
        <section className="relative mx-auto max-w-6xl px-4 lg:px-8">
          <SectionTitle sub="Captures de l'espace de démonstration, avec des données fictives.">De la visite au paiement, sans ressaisir.</SectionTitle>
          <div className="mt-6">
            <FeatureScroller features={FEATURES} />
          </div>
        </section>

        {/* 6. Et aussi */}
        <section className="mx-auto max-w-6xl px-4 py-20 lg:px-8">
          <Reveal as="h2" className="font-display text-3xl font-bold sm:text-4xl">
            Et pour le reste de la semaine
          </Reveal>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {MORE.map((m, i) => (
              <Reveal as="li" key={m.text} delay={(i % 3) * 80}>
                <Spotlight className="glass flex h-full gap-3 rounded-2xl p-4">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sky-400/15 text-sky-300">
                    <Icon name={m.icon} className="size-5" />
                  </span>
                  <span className="self-center text-white/85">{m.text}</span>
                </Spotlight>
              </Reveal>
            ))}
          </ul>
        </section>

        {/* 7. Pour qui */}
        <section className="mx-auto max-w-6xl px-4 pb-20 lg:px-8">
          <SectionTitle>Fait pour les petites entreprises de clim</SectionTitle>
          <div className="mt-10 grid gap-4 lg:grid-cols-3">
            {PROFILES.map((p, i) => (
              <Reveal key={p.title} delay={i * 90}>
                <Spotlight className="glass h-full rounded-3xl p-6">
                  <span className="grid size-12 place-items-center rounded-2xl bg-copper-300/15 text-copper-300">
                    <Icon name={p.icon} className="size-6" />
                  </span>
                  <h3 className="mt-4 text-xl font-bold">{p.title}</h3>
                  <p className="mt-2 text-white/75">{p.text}</p>
                </Spotlight>
              </Reveal>
            ))}
          </div>
        </section>

        {/* 8. Facturation électronique */}
        <section id="facturation-electronique" className="scroll-mt-20 border-y border-white/10 bg-white/[0.03]">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 lg:grid-cols-2 lg:px-8">
            <SectionTitle sub="ClimTerrain produit déjà vos factures au format Factur-X, le format reconnu par l'administration. Le raccordement à une plateforme agréée, qui transmettra vos factures, est en préparation pour être prêt avant l'échéance.">
              Facturation électronique : préparez 2027 dès maintenant
            </SectionTitle>
            <ScrollScene as="ol" className="relative space-y-8 pl-8">
              <span className="absolute bottom-0 left-[7px] top-2 w-0.5 bg-white/15" aria-hidden="true" />
              <span
                className="timeline-fill absolute bottom-0 left-[7px] top-2 w-0.5 bg-gradient-to-b from-copper-300 to-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.8)]"
                aria-hidden="true"
              />
              {[
                ["1er septembre 2026", "Toutes les entreprises doivent pouvoir recevoir des factures électroniques."],
                ["1er septembre 2027", "Les TPE et PME doivent émettre leurs factures en format électronique."],
                [`Aujourd'hui avec ${APP_NAME}`, "Factures PDF et Factur-X, numérotation continue, factures émises non modifiables."],
              ].map(([date, text], i) => (
                <Reveal as="li" key={date} delay={i * 100} className="relative">
                  <span className="absolute -left-8 top-1.5 size-4 rounded-full bg-[#07141c] shadow-[0_0_14px_rgba(226,180,138,0.8)] ring-2 ring-copper-300" />
                  <p className="font-display text-3xl font-bold">{date}</p>
                  <p className="text-white/75">{text}</p>
                </Reveal>
              ))}
            </ScrollScene>
          </div>
        </section>

        {/* 9. Qui est derrière */}
        <section className="relative overflow-hidden">
          <span className="orb -right-32 top-0 size-96 bg-sky-600" style={{ opacity: 0.3 }} aria-hidden="true" />
          <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-20 lg:grid-cols-[1.15fr_1fr] lg:px-8 lg:py-28">
            <div>
              <SectionTitle>Créé par un patron d&apos;entreprise de clim</SectionTitle>
              <Reveal delay={100}>
                <p className="mt-6 text-lg leading-relaxed text-white/80">
                  {OFFER.founderName} dirige lui-même une entreprise d&apos;installation, d&apos;entretien et de dépannage de climatisation en Guadeloupe. {APP_NAME} est
                  l&apos;outil qu&apos;il aurait voulu avoir plus tôt : pensé pour le terrain, la chaleur et les journées sans réseau.
                </p>
                <p className="mt-4 text-lg leading-relaxed text-white/80">Pendant l&apos;essai, vous parlez directement avec lui. Vos remarques décident des prochaines fonctions.</p>
              </Reveal>
            </div>
            <ul className="space-y-3 self-center">
              {[
                ["Un appel pour démarrer, si vous le souhaitez", "Réglages de vos documents et import de votre catalogue, avec vous."],
                ["Une vraie personne à qui parler", `Sur WhatsApp au ${OFFER.phoneDisplay} : c'est celui qui construit l'application qui vous répond.`],
                ["Tarif pionnier bloqué", `Les ${OFFER.pioneerSeats} premières entreprises abonnées gardent leur tarif tant qu'elles restent abonnées.`],
              ].map(([t, text], i) => (
                <Reveal as="li" key={t} delay={i * 110}>
                  <Spotlight className="glass flex gap-3 rounded-2xl p-5">
                    <Check />
                    <span>
                      <span className="block font-bold">{t}</span>
                      <span className="text-white/70">{text}</span>
                    </span>
                  </Spotlight>
                </Reveal>
              ))}
            </ul>
          </div>
        </section>

        {/* 10. Tarifs */}
        <section id="tarifs" className="relative scroll-mt-20 overflow-hidden border-y border-white/10 bg-white/[0.02]">
          <span className="orb left-1/2 top-1/3 size-[28rem] -translate-x-1/2 bg-sky-500" style={{ opacity: 0.22 }} aria-hidden="true" />
          <div className="relative mx-auto max-w-6xl px-4 py-20 lg:px-8 lg:py-28">
            <Reveal className="mx-auto max-w-2xl text-center">
              <h2 className="font-display text-[2.5rem] font-bold leading-[1.02] sm:text-6xl">Un prix clair, une formule pour chaque taille</h2>
              <p className="mt-4 text-lg text-white/70">Prix HT. L&apos;essai de {TRIAL_DAYS} jours donne accès à tout, sans carte bancaire. Vous choisissez à la fin.</p>
            </Reveal>
            <div className="mt-10">
              <Pricing />
            </div>
            <Reveal className="mx-auto mt-6 max-w-2xl text-center text-sm text-white/60">
              Tarif pionnier : les {OFFER.pioneerSeats} premières entreprises abonnées gardent ce prix tant qu&apos;elles restent abonnées.
            </Reveal>
          </div>
        </section>

        {/* 11. L'essai */}
        <section className="mx-auto max-w-6xl px-4 py-20 lg:px-8 lg:py-28">
          <SectionTitle>Comment se passe l&apos;essai</SectionTitle>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <Reveal as="li" key={s.title} delay={i * 100}>
                <Spotlight className="glass h-full rounded-3xl p-6">
                  <span className="font-display text-6xl font-bold text-transparent [-webkit-text-stroke:1.5px_#e2b48a]">{i + 1}</span>
                  <h3 className="mt-2 text-lg font-bold">{s.title}</h3>
                  <p className="mt-1 text-white/70">{s.text}</p>
                </Spotlight>
              </Reveal>
            ))}
          </ol>
          <Reveal className="mt-10">
            <Cta className="w-full sm:w-auto" />
          </Reveal>
        </section>

        {/* 12. Questions */}
        <section className="mx-auto max-w-3xl px-4 pb-20 lg:pb-28">
          <Reveal as="h2" className="font-display text-[2.5rem] font-bold sm:text-5xl">
            Vos questions
          </Reveal>
          <div className="mt-8">
            <Faq items={FAQ} />
          </div>
        </section>

        {/* 13. Dernier appel */}
        <section className="relative overflow-hidden border-t border-white/10">
          <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden="true" />
          <span className="orb left-1/4 top-0 size-80 bg-[#c07a3f]" style={{ opacity: 0.35 }} aria-hidden="true" />
          <Reveal className="relative mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-20 lg:flex-row lg:items-center lg:justify-between lg:px-8">
            <div>
              <h2 className="font-display text-[2.5rem] font-bold leading-[1.02] sm:text-5xl">Essayez-le sur votre prochain chantier.</h2>
              <p className="mt-3 text-white/70">
                {TRIAL_DAYS} jours gratuits, sans carte bancaire. Une question avant ?{" "}
                <a href={whatsappLink(DEMO_TEXT)} className="font-bold text-white underline">
                  WhatsApp {OFFER.phoneDisplay}
                </a>
              </p>
            </div>
            <Cta className="w-full lg:w-auto" />
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-white/10 text-sm text-white/55" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2 px-4 py-6 lg:px-8">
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
