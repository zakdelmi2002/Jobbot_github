# Vérification complète de l'appli (passes Lecture 00:00 et 12:00)

`verify()` de `runPass` ne renvoie vrai que si chaque ligne ci-dessous est faite. Une ligne impossible (ex. blocage Access) est notée « non vérifié : raison » dans la note de la passe ; la passe reste alors `failed` avec cette note.

Faire chaque contrôle **sur ordinateur ET sur téléphone** (largeur 360 px, pas de défilement horizontal).

## 1. Santé
- [ ] `GET /api/health` et `GET /api/status` répondent ; `revision` attendue.
- [ ] `GET /api/google/status` : `connected`. Sinon notification courte.
- [ ] `GET /api/passes/health` : chaque passe passée du jour est « faite ✓ » ; sinon raison connue.

## 2. Accueil
- [ ] Bandeau Google : absent si connecté.
- [ ] Carte À faire : nombres = `GET /api/needs` + envois manuels.
- [ ] Aujourd'hui : Trouvées, Lettres, Validées, Envoyées = lignes du Sheet du jour (relues).
- [ ] « Mis à jour pendant les passes » : présent si une passe de sujet a tourné.
- [ ] Bloquées : chaque raison a un nombre juste.
- [ ] Entrevues à venir : chaque entrevue du Sheet (`entretien`) est là, avec date, préparation, brouillon.
- [ ] Offres et Candidatures : statuts = colonne Statut du Sheet ; liens Offre, CV, Lettre s'ouvrent.
- [ ] Lien vers le Sheet ouvre le bon fichier.

## 3. À faire
- [ ] Chaque question a un contexte (entreprise, poste) et une échéance.
- [ ] Les réponses données depuis la dernière passe ont relancé leur dossier.
- [ ] Envois manuels : chaque ligne a sa raison et un lien.
- [ ] Boutons « Réessayer cette candidature » et « Réessayer toutes » répondent.

## 4. Boîte de réception
- [ ] Chaque message a l'état Envoyé / Lu par Muse / Traité + réponse.
- [ ] Notifications : courtes (une ou deux phrases), pas de doublon du jour.

## 5. Analyses
- [ ] Entonnoir et Par mois : totaux = Sheet (statuts courants, pas événements du jour).
- [ ] Score ATS : les candidatures envoyées depuis la veille ont un score.

## 6. Réglages
- [ ] Passes : heures demandées = heures appliquées ; sinon appliquer, relire, confirmer.
- [ ] Pays et volume : résumé de 1–2 lignes par pays ; jauge et nombres liés cohérents.
- [ ] Domaines : ordre et répartition = `GET /api/settings`.
- [ ] Pause : état affiché = réglage.
- [ ] Notifications push : un essai reçu sur téléphone (une fois par semaine suffit).

## 7. Concordance
- [ ] `POST /api/applications/reconcile` (`complete:true`) : aucune différence non expliquée.

## Sortie
Note de la passe, une ligne : « Vérifié : N sections OK, X corrigées (liste), Y signalées. »
