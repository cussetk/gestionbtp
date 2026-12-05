import type { Metadata } from "next";
import Link from "@/components/link";
import { APP_NAME } from "@/lib/config";
import { DraftNotice, Ed, EditorBlock } from "@/components/legal/editor";
import { SubprocessorList } from "@/components/legal/subprocessors";

export const metadata: Metadata = { title: "Sous-traitance des données" };

export default function DpaPage() {
  return (
    <>
      <DraftNotice />
      <h1>Contrat de sous-traitance des données</h1>
      <p className="text-slate-600">
        Article 28 du règlement général sur la protection des données (RGPD). Ce contrat complète les <Link href="/conditions">conditions de la bêta</Link> et
        s&apos;applique dès que vous les acceptez.
      </p>

      <h2>1. Les parties</h2>
      <p>
        <span className="font-bold">Le responsable du traitement</span> est l&apos;entreprise qui ouvre un espace {APP_NAME} (« vous »). Elle décide de la
        finalité des données de ses clients et de ses salariés qu&apos;elle y enregistre.
      </p>
      <p>
        <span className="font-bold">Le sous-traitant</span> est l&apos;éditeur de {APP_NAME} :
      </p>
      <EditorBlock />

      <h2>2. Objet, durée, nature et finalité</h2>
      <ul>
        <li>Objet : héberger et traiter vos données pour vous fournir le logiciel {APP_NAME}.</li>
        <li>Durée : celle de votre utilisation du service, puis jusqu&apos;à la suppression prévue à l&apos;article 10.</li>
        <li>Nature : stockage, consultation, calcul, mise en forme (PDF, exports), sauvegarde, suppression.</li>
        <li>
          Finalité : gestion commerciale et technique de votre activité (clients, devis, factures, interventions, contrats, fluides frigorigènes, achats,
          trésorerie, comptabilité).
        </li>
      </ul>

      <h2>3. Personnes et données concernées</h2>
      <ul>
        <li>
          Vos clients et leurs contacts : identité, adresses des sites, téléphone, e-mail, équipements installés, historique des interventions, documents
          commerciaux, règlements, signatures, photos d&apos;intervention.
        </li>
        <li>Vos salariés et collaborateurs : identité, contact, rôle, interventions réalisées, heures saisies.</li>
        <li>Vos fournisseurs et sous-traitants : identité, contact, factures d&apos;achat.</li>
      </ul>
      <p>
        Le service n&apos;est pas conçu pour des données sensibles (santé, opinions, etc.). N&apos;en saisissez pas, par exemple dans les notes libres.
      </p>

      <h2>4. Instructions</h2>
      <p>
        L&apos;éditeur traite les données uniquement sur vos instructions, données par l&apos;utilisation normale de l&apos;application et par ce contrat. Si une
        instruction lui semble contraire au RGPD, il vous en informe immédiatement. Il ne traite pas vos données pour son propre compte et ne les utilise pas pour
        entraîner un modèle d&apos;intelligence artificielle.
      </p>

      <h2>5. Confidentialité</h2>
      <p>
        Les personnes autorisées à accéder aux données pour l&apos;éditeur sont tenues à la confidentialité. Elles n&apos;y accèdent que lorsque c&apos;est
        nécessaire : assistance que vous demandez, correction d&apos;une anomalie, sécurité.
      </p>

      <h2>6. Sécurité</h2>
      <p>L&apos;éditeur met en œuvre des mesures adaptées au risque, notamment :</p>
      <ul>
        <li>chiffrement des échanges (https) ;</li>
        <li>cloisonnement de chaque entreprise dans la base de données ;</li>
        <li>mots de passe stockés sous forme d&apos;empreinte, blocage après 5 essais manqués, liens de réinitialisation à usage unique valables 24 heures ;</li>
        <li>droits d&apos;accès par rôle dans votre entreprise ;</li>
        <li>factures et règlements protégés contre la modification et l&apos;effacement ;</li>
        <li>sauvegarde quotidienne de la base, conservée 7 jours.</li>
      </ul>

      <h2>7. Sous-traitants ultérieurs</h2>
      <p>
        Vous autorisez l&apos;éditeur à faire appel aux prestataires ci-dessous. Il leur impose des obligations de protection équivalentes à celles de ce contrat.
        Tout ajout ou remplacement vous est annoncé au moins 30 jours à l&apos;avance ; vous pouvez vous y opposer pour un motif légitime et, à défaut
        d&apos;accord, arrêter le service et récupérer vos données.
      </p>
      <SubprocessorList />
      <p>
        Les données sont stockées dans l&apos;Union européenne. Lorsqu&apos;un prestataire est une société établie hors de l&apos;Union, le transfert repose sur une
        décision d&apos;adéquation (Data Privacy Framework UE–États-Unis) ou sur les clauses contractuelles types de la Commission européenne.
      </p>

      <h2>8. Droits des personnes</h2>
      <p>
        Vous répondez aux demandes de vos clients et salariés ; l&apos;application vous permet de consulter, corriger et archiver leurs données. L&apos;éditeur vous
        aide pour ce que vous ne pouvez pas faire seul et vous transmet sans délai toute demande qu&apos;il reçoit directement.
      </p>

      <h2>9. Violation de données</h2>
      <p>
        En cas de violation de données touchant votre espace, l&apos;éditeur vous prévient sans délai excessif, si possible dans les 48 heures après en avoir eu
        connaissance. Il vous indique ce qu&apos;il sait : nature de la violation, données et personnes concernées, conséquences probables, mesures prises. Vous
        pouvez ainsi, si nécessaire, notifier la CNIL dans les 72 heures.
      </p>

      <h2>10. Fin du contrat</h2>
      <p>
        À la fin de votre utilisation, vous disposez de 30 jours pour récupérer vos données (documents PDF, exports comptables, copie complète sur demande).
        L&apos;éditeur les supprime ensuite, sauvegardes comprises au plus tard 7 jours après, et vous le confirme par écrit si vous le demandez. Votre propre
        obligation de conserver factures et pièces comptables pendant 10 ans reste à votre charge.
      </p>

      <h2>11. Aide et contrôle</h2>
      <p>
        L&apos;éditeur vous aide, dans la mesure des informations dont il dispose, pour vos analyses d&apos;impact et vos échanges avec la CNIL. Il met à votre
        disposition les informations nécessaires pour démontrer le respect de ce contrat et accepte un audit, à vos frais, avec un préavis de 30 jours et sans
        accès aux données des autres entreprises.
      </p>

      <h2>12. Contact</h2>
      <p>
        Pour toute question sur vos données : <Ed field="email" label="e-mail de contact" />.
      </p>
    </>
  );
}
