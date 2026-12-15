# Sheet JobBot : onglets et colonnes

Créé par Muse à l'onboarding dans le Drive de la personne. Une ligne = une offre. Le lien du Sheet va dans Réglages (`sheetUrl`). Les valeurs sont écrites EXACTEMENT comme ci-dessous (minuscules comprises) pour que `POST /api/applications/reconcile` et les filtres marchent.

## Tableau existant

Relire la première ligne de chaque onglet. Les lettres ci-dessous décrivent uniquement les nouveaux tableaux. Des onglets plus anciens se terminent à ID ou placent le score ATS juste après la date d’envoi. Si « Réponse » manque, ne rien écrire à sa place. Signaler la colonne absente et proposer un ajout à la fin après sauvegarde et accord. Ne déplacer ni les scores ni les formules.

Pour le rapprochement, utiliser le domaine de l’application comme `track`. Envoyer les en-têtes par domaine dans `headers`. Transmettre le lien réel par `offer_url` ou la cellule avec son champ `hyperlink`. Le texte affiché sur le lien ne suffit pas. Le rapport `columns` donne les positions à partir de 1. Une valeur `null` indique une colonne absente. En cas d’identifiants en double ou de désaccord sur l’entreprise, le poste, le domaine ou le lien, demander une vérification. Ne jamais déduire une identité du numéro de ligne.

## Nouveau tableau de candidatures (un onglet par domaine, colonnes A à W)

| Col | Nom | Contenu | Valeurs permises |
|---|---|---|---|
| A | Date trouvée | date de la passe Recherche | JJ/MM/AAAA |
| B | Entreprise | nom réel | texte |
| C | Poste | titre exact de l'offre | texte |
| D | Ville / Pays | « Pays (Ville) » | texte |
| E | Mode | régime de travail | Sur site, Hybride, Rotation, Télétravail |
| F | Salaire | montant de l'offre | texte, ou « À vérifier » |
| G | Score | score interne de pertinence | nombre ou vide |
| H | Chance | grille de l'onboarding | haute, moyenne, tentative |
| I | Médical | secteur médical | Oui, Non |
| J | Statut | état du dossier | en attente, vérification claude, envoyable par muse, réécriture muse, envoi manuel, envoyé, entretien, refusé |
| K | Source | où l'offre a été trouvée | texte |
| L | Offre | lien vérifié ouvert | lien |
| M | CV | modèle + langue, lien du PDF | texte / lien |
| N | Lettre | lien, ou vide si non exigée | lien |
| O | Mandat | texte intégral de l'offre, mot à mot | texte |
| P | Contact | personne liée à l'offre | texte |
| Q | Mail envoyé | courriel direct envoyé | Oui, Non |
| R | Notes | journal daté « [JJ/MM] qui : quoi » | texte |
| S | ID | identifiant stable (ex. demo-007) | unique |
| T | Date envoi | date du dépôt confirmé | JJ/MM/AAAA |
| U | Réponse | dernière réponse reçue ; **Muse doit la mettre à jour à chaque passe Courriels**, en même temps que Statut | confirmation, refus, entrevue, autre + date |
| V | Score ATS (/100) | score du CV envoyé | 0 à 100 |
| W | Détail score ATS | source, termes couverts / manquants | texte |

Correspondance avec `reconcile` : `line`=n° de ligne, `track`=onglet, `company`=B, `title`=C, `offer_url`=L, `status`=J.

## Contacts reçus

Nom · Titre · Courriel · Téléphone · Entreprise · Catégorie · Poste concerné · Date du retour (AAAA-MM-JJ) · Moyen de contact · Fil Gmail (lien)

## Rappels

Date (AAAA-MM-JJ) · Rappel · Détails

## Notifications (journal historique)

Date · De · À · ID ligne · Message · Lu · Réponse à. Les nouveaux échanges passent par l'appli ; cet onglet reste en lecture.

## À ne pas copier

Onglets personnels propres à une personne (ex. un programme d'études précis) : hors modèle.
