import type { Metadata } from "next";
import Link from "@/components/link";
import { APP_NAME } from "@/lib/config";
import { DraftNotice, Ed, EditorBlock } from "@/components/legal/editor";
import { TRIAL_DAYS } from "@/lib/trial";

export const metadata: Metadata = { title: "Conditions de la bêta" };

export default function ConditionsPage() {
  return (
    <>
      <DraftNotice />
      <h1>Conditions d&apos;utilisation de la bêta</h1>
      <p className="text-slate-600">
        Ces conditions encadrent l&apos;accès gratuit à {APP_NAME} pendant sa phase de test, en essai ou en bêta pilote. Elles s&apos;appliquent avec la{" "}
        <Link href="/confidentialite">politique de confidentialité</Link> et le <Link href="/sous-traitance">contrat de sous-traitance des données</Link>.
      </p>

      <h2>1. Qui édite {APP_NAME}</h2>
      <EditorBlock />
      <p>Dans ces conditions, « l&apos;éditeur » désigne cette personne et « vous » l&apos;entreprise qui ouvre un espace, ainsi que les membres qu&apos;elle invite.</p>

      <h2>2. Ce que propose la bêta</h2>
      <p>
        {APP_NAME} est un logiciel en ligne de gestion pour les entreprises de climatisation et de froid : clients et sites, devis et factures, interventions,
        contrats d&apos;entretien, suivi des fluides frigorigènes, achats, trésorerie et export comptable.
      </p>
      <p>La bêta est réservée aux professionnels. L&apos;éditeur valide chaque espace avant son ouverture et peut limiter le nombre d&apos;entreprises.</p>

      <h2>3. Gratuité et durée</h2>
      <p>Selon la formule indiquée à l&apos;ouverture de votre espace :</p>
      <ul>
        <li>
          <span className="font-bold">Essai gratuit</span> : {TRIAL_DAYS} jours à partir de la validation de votre espace, avec toutes les fonctions. À la fin de
          l&apos;essai, l&apos;accès s&apos;arrête si vous n&apos;avez pas choisi de continuer. Vos données sont conservées 30 jours pour que vous puissiez les
          récupérer ou poursuivre.
        </li>
        <li>
          <span className="font-bold">Bêta pilote</span> : accès gratuit jusqu&apos;à ce que l&apos;éditeur annonce sa fin, avec un préavis d&apos;au moins 30
          jours par e-mail ou dans l&apos;application.
        </li>
        <li>Aucun moyen de paiement n&apos;est demandé, et aucun abonnement ne démarre sans votre accord écrit.</li>
      </ul>

      <h2>4. Un logiciel en cours de mise au point</h2>
      <p>
        La bêta sert à repérer les erreurs avant l&apos;ouverture commerciale. Des anomalies, des interruptions ou des changements de fonctionnement peuvent survenir.
        L&apos;éditeur s&apos;efforce de les corriger rapidement mais ne garantit ni une disponibilité permanente ni l&apos;absence d&apos;erreur.
      </p>
      <p>En conséquence, vous restez responsable :</p>
      <ul>
        <li>de vérifier vos devis, factures, avoirs, attestations et fiches d&apos;intervention avant de les envoyer ;</li>
        <li>de vos obligations fiscales, comptables et sociales, et de la relecture des exports par votre expert-comptable ;</li>
        <li>de vos obligations sur les fluides frigorigènes (attestation de capacité, registre, fiches d&apos;intervention) ;</li>
        <li>
          de la réception et de l&apos;émission des factures électroniques par une plateforme agréée : la bêta n&apos;en est pas une et ne transmet pas de factures
          électroniques à l&apos;administration.
        </li>
      </ul>

      <h2>5. Vos engagements</h2>
      <ul>
        <li>Garder vos identifiants confidentiels et inviter uniquement des personnes de votre entreprise ou de votre cabinet comptable.</li>
        <li>Saisir des informations exactes et utiliser l&apos;application dans le respect de la loi.</li>
        <li>Ne pas tenter d&apos;accéder aux données d&apos;une autre entreprise ni de perturber le service.</li>
        <li>Signaler à l&apos;éditeur toute anomalie ou tout accès suspect dès que vous le constatez.</li>
      </ul>

      <h2>6. Vos données</h2>
      <p>
        Vos données restent les vôtres. L&apos;éditeur les traite uniquement pour faire fonctionner le service, dans les conditions du{" "}
        <Link href="/sous-traitance">contrat de sous-traitance</Link>. Elles sont hébergées dans l&apos;Union européenne.
      </p>
      <ul>
        <li>Vos documents restent téléchargeables en PDF et votre comptabilité exportable (fichier des écritures comptables, CSV) à tout moment.</li>
        <li>Sur demande, l&apos;éditeur vous remet une copie complète de vos données dans un format courant, dans un délai de 30 jours.</li>
        <li>
          Les factures émises ne peuvent plus être modifiées ni supprimées, et les règlements enregistrés s&apos;annulent sans s&apos;effacer : c&apos;est voulu, pour
          respecter les règles d&apos;inaltérabilité.
        </li>
        <li>Une copie de sauvegarde de la base est réalisée chaque jour et conservée 7 jours.</li>
      </ul>

      <h2>7. Vos retours</h2>
      <p>
        Les remarques et idées que vous transmettez aident à améliorer {APP_NAME}. L&apos;éditeur peut les utiliser librement, sans contrepartie, pour faire évoluer
        le logiciel.
      </p>

      <h2>8. Responsabilité</h2>
      <p>
        Le service étant fourni gratuitement et à titre de test, la responsabilité de l&apos;éditeur est limitée, dans la mesure permise par la loi, aux dommages
        directs causés par une faute prouvée. Elle ne couvre pas les pertes d&apos;exploitation, de chiffre d&apos;affaires ou de clientèle. Cette limite ne
        s&apos;applique pas en cas de faute lourde ou intentionnelle.
      </p>

      <h2>9. Arrêt de l&apos;utilisation</h2>
      <ul>
        <li>Vous pouvez arrêter d&apos;utiliser la bêta à tout moment en le signalant à l&apos;éditeur.</li>
        <li>
          L&apos;éditeur peut suspendre un espace en cas de manquement grave à ces conditions, après vous avoir prévenu sauf urgence (sécurité, atteinte aux droits
          d&apos;un tiers).
        </li>
        <li>
          À la fin de l&apos;utilisation, vous disposez de 30 jours pour récupérer vos données. Elles sont ensuite supprimées, ainsi que leurs sauvegardes au plus
          tard 7 jours après. Pensez à conserver vos factures et pièces comptables pendant 10 ans.
        </li>
      </ul>

      <h2>10. Évolution des conditions</h2>
      <p>
        Ces conditions peuvent évoluer pendant la bêta. Toute modification importante vous est annoncée au moins 15 jours à l&apos;avance. Si vous la refusez, vous
        pouvez arrêter d&apos;utiliser le service dans les conditions de l&apos;article 9.
      </p>

      <h2>11. Droit applicable</h2>
      <p>
        Ces conditions sont soumises au droit français. En cas de désaccord, les parties cherchent d&apos;abord une solution amiable. À défaut, le litige est porté
        devant les tribunaux du ressort de <Ed field="court" label="ville du siège de l'éditeur" />.
      </p>
    </>
  );
}
