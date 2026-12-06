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
  { title: "Nous l'ouvrons", text: "En général dans la journée. Si vous le souhaitez, on vous appelle pour bien démarrer." },
  { title: `Vous l'utilisez ${TRIAL_DAYS} jours`, text: "Toutes les fonctions, avec votre équipe, sur vos vrais chantiers." },
  { title: "Vous décidez", text: "Sans abonnement, l'accès s'arrête simplement. Rien n'est prélevé, vos données restent récupérables 30 jours." },
];

const FAQ = [
  {
    q: "Où sont stockées mes données ?",
    a: "Dans l'Union européenne, à Francfort. Elles restent les vôtres : vos documents se téléchargent en PDF et votre comptabilité s'exporte à tout moment.",
  },
  {
    q: "Et quand il n'y a pas de réseau sur le chantier ?",
    a: "Les fiches, clients et équipements déjà ouverts restent consultables, et ce que vous saisissez est envoyé dès que le téléphone capte à nouveau.",
  },
  {
    q: "Mon comptable peut-il y accéder ?",
    a: "Oui : invitez-le avec un accès comptable. Il consulte les journaux, pointe la banque et télécharge le fichier des écritures (FEC) lui-même.",
  },
  {
    q: "Et la facturation électronique obligatoire ?",
    a: "Les entreprises doivent pouvoir recevoir des factures électroniques depuis le 1er septembre 2026, et les TPE et PME devront en émettre à partir du 1er septembre 2027. ClimTerrain produit déjà des factures au format Factur-X ; le raccordement à une plateforme agréée est en préparation.",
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
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="bg-glacier-950 text-white" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-brand-600">
              <Icon name="drop" className="size-5" />
            </span>
            <span className="text-lg font-bold">{APP_NAME}</span>
          </Link>
          <Link href="/connexion" className="rounded-lg px-3 py-2 font-bold text-glacier-300 hover:text-white">
            Se connecter
          </Link>
        </div>
      </header>

      <main className="flex-1">
        {/* Accroche */}
        <section className="overflow-hidden bg-glacier-950 text-white">
          <div className="mx-auto grid max-w-6xl gap-12 px-4 pb-16 pt-8 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:px-8 lg:pb-24 lg:pt-14">
            <div>
              <p className="mb-4 text-glacier-300">Pour les entreprises de climatisation de 1 à 5 personnes, en métropole et dans les DOM</p>
              <h1 className="font-display text-[2.6rem] font-bold leading-[1.02] sm:text-6xl">Vos devis, vos interventions et vos fluides, dans votre téléphone.</h1>
              <p className="mt-5 max-w-xl text-lg leading-relaxed text-glacier-300">
                Devis et factures conformes, fiches d&apos;intervention signées sur place, registre des fluides et CERFA 15497 remplis pour vous. Même là où le
                réseau ne passe pas.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Cta />
              </div>
              <p className="mt-3 text-sm text-glacier-300">Sans carte bancaire. Votre espace est ouvert après un rapide contrôle, en général dans la journée.</p>
            </div>
            <div className="relative mx-auto w-full max-w-[22rem] pb-24 lg:pb-16">
              <Phone src="/vente/facture.webp" alt="Une facture d'installation dans ClimTerrain, sur téléphone" priority className="ml-auto w-[78%]" />
              <div className="absolute bottom-0 left-0 lg:-left-16">
                <Nameplate />
              </div>
            </div>
          </div>
        </section>

        {/* Fonctions, avec de vraies captures */}
        <section className="mx-auto max-w-6xl px-4 py-16 lg:px-8 lg:py-24">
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
                {TRIAL_DAYS} jours gratuits, sans carte bancaire.
                {OFFER.whatsapp && (
                  <>
                    {" "}
                    Une question avant ?{" "}
                    <a href={`https://wa.me/${OFFER.whatsapp}`} className="font-bold text-white underline">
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
          <span>© 2026 {APP_NAME}</span>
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
