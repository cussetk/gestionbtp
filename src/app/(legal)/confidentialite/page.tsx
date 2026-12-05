import type { Metadata } from "next";
import Link from "@/components/link";
import { APP_NAME } from "@/lib/config";
import { DraftNotice, Ed, EditorBlock } from "@/components/legal/editor";
import { SubprocessorList } from "@/components/legal/subprocessors";

export const metadata: Metadata = { title: "Confidentialité" };

export default function PrivacyPage() {
  return (
    <>
      <DraftNotice />
      <h1>Politique de confidentialité</h1>
      <p className="text-slate-600">
        Cette page explique quelles données personnelles {APP_NAME} utilise, pourquoi, combien de temps et comment exercer vos droits.
      </p>

      <h2>1. Deux situations différentes</h2>
      <ul>
        <li>
          <span className="font-bold">Les comptes des utilisateurs</span> (vous et vos collaborateurs) : l&apos;éditeur de {APP_NAME} décide de ces traitements. Il
          en est responsable au sens du RGPD, et cette page les décrit.
        </li>
        <li>
          <span className="font-bold">Les données de vos clients</span> (noms, adresses, équipements, interventions, signatures, photos) : c&apos;est votre
          entreprise qui en est responsable. L&apos;éditeur les traite seulement pour votre compte, dans les conditions du{" "}
          <Link href="/sous-traitance">contrat de sous-traitance</Link>.
        </li>
      </ul>

      <h2>2. Responsable du traitement</h2>
      <EditorBlock />

      <h2>3. Données des utilisateurs</h2>
      <ul>
        <li>Identité et contact : nom, e-mail, téléphone s&apos;il est renseigné.</li>
        <li>Accès : empreinte du mot de passe (jamais le mot de passe lui-même), rôle et droits dans l&apos;entreprise.</li>
        <li>Sécurité : dates de connexion, nombre d&apos;essais de mot de passe manqués, liens de réinitialisation (empreinte seulement).</li>
        <li>Acceptation des conditions de la bêta : date et version.</li>
        <li>Préférences : disposition de votre tableau de bord.</li>
      </ul>
      <p>
        L&apos;application ne relève pas la position des techniciens. La localisation du téléphone sert uniquement, si vous le demandez, à enregistrer la position
        d&apos;un site client.
      </p>

      <h2>4. Pourquoi, et sur quelle base</h2>
      <ul>
        <li>Fournir le service, créer et gérer les comptes : exécution des conditions de la bêta.</li>
        <li>Protéger les comptes (blocage temporaire après 5 essais manqués, sessions limitées) : intérêt légitime de sécurité.</li>
        <li>Vous informer d&apos;un changement important du service ou des conditions : exécution des conditions de la bêta.</li>
        <li>Répondre aux demandes des autorités lorsque la loi l&apos;impose : obligation légale.</li>
      </ul>
      <p>Aucune publicité, aucune revente de données, aucun profilage.</p>

      <h2>5. Durées de conservation</h2>
      <ul>
        <li>Compte utilisateur : tant qu&apos;il est actif, puis suppression dans les 30 jours après la fermeture de l&apos;espace ou le retrait du membre.</li>
        <li>Session de connexion : 30 jours au plus sans utilisation.</li>
        <li>Lien de réinitialisation du mot de passe : 24 heures, utilisable une seule fois.</li>
        <li>Copies de sauvegarde : 7 jours.</li>
      </ul>

      <h2>6. Cookies et stockage sur l&apos;appareil</h2>
      <p>
        {APP_NAME} dépose un seul cookie, indispensable pour rester connecté. Il ne sert à aucun suivi, n&apos;est partagé avec personne et ne nécessite donc pas de
        consentement. Pour fonctionner sans réseau sur le terrain, l&apos;application garde aussi sur le téléphone ses fichiers et les saisies en attente
        d&apos;envoi.
      </p>

      <h2>7. Hébergement et prestataires</h2>
      <p>
        Les données sont stockées dans l&apos;Union européenne, à Francfort. Certains prestataires sont des sociétés américaines : les garanties prévues par le RGPD
        pour ces cas sont indiquées ci-dessous.
      </p>
      <SubprocessorList />

      <h2>8. Sécurité</h2>
      <ul>
        <li>Connexions chiffrées (https) et mots de passe stockés sous forme d&apos;empreinte.</li>
        <li>Cloisonnement de chaque entreprise au niveau de la base de données : un espace ne peut pas lire les données d&apos;un autre.</li>
        <li>Droits par rôle dans l&apos;entreprise, blocage après plusieurs essais de mot de passe manqués.</li>
        <li>Sauvegarde quotidienne de la base.</li>
      </ul>

      <h2>9. Vos droits</h2>
      <p>
        Vous pouvez demander l&apos;accès à vos données, leur rectification, leur effacement, leur portabilité, la limitation du traitement, ou vous opposer à un
        traitement fondé sur l&apos;intérêt légitime. Écrivez à <Ed field="email" label="e-mail de contact" /> ; une réponse vous est apportée dans un délai
        d&apos;un mois.
      </p>
      <p>
        Si vous estimez que vos droits ne sont pas respectés, vous pouvez saisir la CNIL (<a href="https://www.cnil.fr/fr/plaintes">cnil.fr/fr/plaintes</a>).
      </p>
      <p>
        Vos clients qui souhaitent exercer leurs droits doivent s&apos;adresser à votre entreprise. Si l&apos;un d&apos;eux contacte l&apos;éditeur, sa demande vous
        est transmise sans délai.
      </p>
    </>
  );
}
