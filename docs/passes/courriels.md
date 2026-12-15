# Passe Courriels et contacts (`sweep_morning`, `sweep_evening`)

**Déclencheur** : `pass_sweep_morning_time` (09:00) et `pass_sweep_evening_time` (17:00).

**Entrées** : Gmail JobBot (lecture), onglets Candidatures et Contacts reçus, `GET /api/interviews` (par pages de 3).

**Étapes**
1. `runPass(api,'sweep_morning'|'sweep_evening',…)`. Le samedi matin : bilan de la semaine (`readCompletedDay`).
2. Lire les nouveaux courriels : confirmation, refus, entrevue, demande d'info, autre.
3. Classer chaque courriel sur la bonne ligne (ID). Refus → statut `refusé`. Entrevue → `entretien` + date.
4. Contacts : ajouter chaque recruteur ou personne dans Contacts reçus (10 colonnes), retrouver les coordonnées manquantes.
5. Relances : préparer les brouillons dus. Remerciements : brouillon seulement, envoi seulement avec OK.
6. Entrevue à venir : préparation (entreprise, poste, questions probables) dans l'appli.
7. Offre fermée découverte : vérifier avant de retirer.

**Sections de l'appli mises à jour** : Candidatures (refus, entrevue), Entrevues à venir (date, préparation, brouillon de réponse), Aujourd'hui > réponses / refus / entrevues / contacts / relances, notifications courtes. Dans le tableau, vérifier les en-têtes de chaque onglet avant de mettre à jour Réponse et Contacts reçus. Si Réponse manque, signaler le problème et préserver les autres colonnes.

**Mises à jour JobBot pendant la passe** : `update({updates:{responses,interviews,refusals,contacts,followups}})` dès qu'un courriel est classé.

**Notifications** : une ou deux phrases. Ex. « Entrevue Acme (mardi 10 h). Brouillon prêt dans Accueil. »

**Fin** : aucun courriel JobBot non classé depuis la dernière passe.

## Méthode éprouvée
- Relances : au délai convenu après l'envoi sans réponse, une relance courte ; jamais vers une entreprise exclue ni après un refus clair.
- Tests et évaluations en ligne : noter l'échéance et la signaler à temps ; ne jamais faire à la place de la personne un test évalué quand c'est interdit.
- Réponse aux demandes d'entrevue : brouillon dans l'appli, la personne le modifie et l'envoie elle-même (elle choisit ses créneaux).
