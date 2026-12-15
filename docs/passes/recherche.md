# Passe Recherche + dossiers (`search`)

**Déclencheur** : `pass_search_time` (05:41 par défaut). Doit finir avant la passe Envoi.

**Entrées** : `GET /api/settings` (pays, quotas, répartition, lieux par pays), profil privé, `GET /api/search/strategy`, `GET /api/ats/usage`, onglet Candidatures du Sheet (doublons).

**Étapes**
1. `runPass(api,'search',…)`. Lire les quotas du jour par domaine et pays.
2. Chercher dans toutes les sources (alertes, sites, employeurs, agences, programmes jeunes diplômés).
3. Pour chaque offre : lien réel et ouvert, mandat lu au complet et copié mot à mot, pays ET ville conformes au résumé du pays, conditions éliminatoires, exclusions de valeurs, doublon (URL + entreprise + titre).
4. **Vérifier avant de compter** (règle 14/12) : seuls les postes ouverts et envoyables comptent dans la file. Un poste fermé ou bloqué ne compte pas ; on en cherche un autre.
5. Trier : proches d'abord, chance haute puis moyenne. `POST /api/search/strategy` puis `POST /api/search/intake` (une offre à la fois).
6. Écrire la ligne dans le Sheet (voir SHEET.md) : statut `En attente`.
7. Dossier : CV neuf ciblé + lettre + mandat. Suivre `docs/passes/cv-ats.md`. Statut final : `envoyable par muse`, `envoi manuel` ou `réécriture muse`.

**Sections de l'appli mises à jour** : Accueil > Offres (une ligne par offre retenue, avec mandat), Aujourd'hui > Trouvées, À faire > Questions si un critère est incertain.

**Mises à jour JobBot pendant la passe** : `update({found:n})` dès qu'une offre est retenue ; `update({letters,validated,blocked})` dès qu'un dossier change.

**Fin** : quota atteint en postes envoyables, ou sources épuisées (dire combien manquent et pourquoi). Sheet et appli donnent les mêmes nombres.

**Échec** : heartbeat `failed` + raison courte ; les dossiers déjà prêts restent prêts.
