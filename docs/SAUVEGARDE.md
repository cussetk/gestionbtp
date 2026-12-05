# Sauvegarde et restauration

## Ce qui protège les données

1. **Historique Neon** (offre gratuite : 6 heures) : retour de la base à n'importe quel instant des 6 dernières heures.
2. **Sauvegarde quotidienne** : chaque nuit à 7 h UTC (3 h aux Antilles), le cron Vercel appelle `/api/sauvegarde`,
   qui crée la branche Neon `sauvegarde-AAAA-MM-JJ`, copie figée de la production. Les 7 dernières sont gardées,
   les plus anciennes supprimées automatiquement. Les données restent chez Neon, à Francfort.

## Mise en route (une fois)

Dans Vercel, projet gestionbtp, Settings, Environment Variables (Production) :

| Variable | Valeur |
| --- | --- |
| `NEON_API_KEY` | clé créée dans Neon : Account settings, API keys (ou une clé d'organisation) |
| `NEON_PROJECT_ID` | `icy-butterfly-48639426` |
| `CRON_SECRET` | une longue chaîne aléatoire (16 caractères au moins) |

Puis redéployer. Vérifier le lendemain dans Neon, Branches : une branche `sauvegarde-…` doit apparaître.
En cas d'échec, Vercel, Logs : rechercher `[sauvegarde]`.

Si Neon passe sur une offre payante, on peut remplacer ce mécanisme par les sauvegardes planifiées de Neon
(Backup & restore, Edit schedule : quotidienne, conservation 7 à 35 jours) et retirer le cron.

## Restaurer

**Erreur récente (moins de 6 heures)** : Neon, Backup & restore, choisir l'heure, Preview data pour vérifier,
puis Restore. L'état actuel est conservé dans une branche `main_old_…`.

**Erreur plus ancienne** :

1. Neon, Branches, ouvrir `sauvegarde-AAAA-MM-JJ` du jour voulu, vérifier les données (Tables ou SQL Editor).
2. Pour remettre toute la base dans cet état : sur la branche `main`, Restore, source = la branche de
   sauvegarde. L'état actuel est conservé sous un autre nom. L'adresse de connexion ne change pas.
3. Pour ne récupérer qu'une entreprise ou quelques lignes : copier les lignes depuis la branche de sauvegarde
   (SQL Editor) vers `main`, sans toucher au reste. Préférable quand une seule entreprise est concernée.

Après une restauration complète, prévenir les entreprises bêta : les saisies faites après l'heure restaurée
sont perdues (les téléphones hors ligne renverront leurs saisies en attente).
