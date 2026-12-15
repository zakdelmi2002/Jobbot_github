# Onboarding JobBot (Muse)

**Pour Muse.** Commencer par [la question sur l’ordre et le rythme](ACCORD-MUSE.md), hors numérotation. Attendre un oui avant le [message 1 sur 6](MESSAGES-MUSE.md). Suivre [la conduite de la conversation](CONDUITE-MUSE.md) et transmettre chaque texte mot pour mot. La préférence pour ce rythme ne donne aucun accès. Seul le message concerné demande l’autorisation correspondante.


À faire une seule fois, avant toute passe. Chaque réponse va dans un endroit nommé (colonne « Va dans »). Ne jamais deviner une réponse : si la personne ne sait pas, noter « à confirmer » et créer une question dans À faire.

Ces neuf rubriques servent au classement interne. L’ordre des questions est celui des six messages. Les envois restent en pause jusqu’au démarrage décidé par la personne.

## 1. Comptes et accès (la personne agit, Muse guide)

| Question / action | Va dans |
|---|---|
| Adresse Gmail dédiée à JobBot (conseillée) | Coffre Muse, `account_key` des comptes candidats |
| Compte Cloudflare gratuit : petit rappel mots de passe envoyé, autorisation demandée avant d’aider à créer le compte et son mot de passe, confirmations faites par la personne | Installation (INSTALLER-JOBBOT.md) |
| Connexion Google à JobBot faite par la personne | `GET /api/google/status` doit répondre `connected` |
| Connecteurs Muse : Gmail (lecture), Drive, Chrome si possible | Environnement Muse |
| Préférences pour les comptes et les courriels. Accords révocables par catégorie pour les comptes de recrutement et les réinitialisations. Accord individuel avant chaque envoi. | Réglages privés et demande individuelle |

Jamais de mot de passe, code ou jeton dans le chat ou dans JobBot (les mots de passe restent dans le coffre de Muse).

## 2. Profil vrai et banque de faits

| Question | Va dans |
|---|---|
| CV actuels (un par domaine si besoin) | Drive de la personne, lien dans Documents |
| Faits vérifiés : diplômes, emplois (employeur, dates, tâches réelles), outils, langues, permis de travail par pays | `profile_facts` dans `JOBBOT_CV_PROFILES_JSON` (secret ; modèle : exemples/cv-profiles.example.json), jamais dans GitHub |
| Ce que la personne n'a PAS fait ou ne veut pas voir écrit | `negative_profile` |
| Années d'expérience réelles ; accepte des postes séniors ? limite d'années exigées | `profile.max_years`, `profile.allow_senior` |
| Ce qu'il ne faut pas écrire sur le CV (ex. mots interdits, GPA) | `negative_profile` + note de style CV |

## 3. Domaines, postes et situation

| Question | Va dans |
|---|---|
| Domaines visés, dans l'ordre de priorité (ex. génie, enseignement) | Réglages > domaines (`tracks`) |
| Titres de postes visés et titres à éviter, par domaine | Profil → tri de la recherche |
| Type : emploi permanent, contrat, stage, temps plein / partiel | Profil → condition éliminatoire |
| Date à partir de laquelle la personne peut commencer | Profil → réponse aux formulaires |
| Modèle de CV par domaine, et langue du CV et de la lettre par pays (FR / EN) | `cv` de chaque domaine, `JOBBOT_CV_PROFILES_JSON` |
| Titre ou inscription professionnelle à afficher (ex. ordre professionnel) et mots à ne pas mettre sur le CV | Note de style CV + `negative_profile` |

## 3 bis. Ce dont la personne a besoin pour que les envois partent bien

| Question | Va dans |
|---|---|
| Coordonnées à mettre dans les formulaires (téléphone, ville, liens LinkedIn / GitHub / portfolio) | Secret `JOBBOT_APPLY_PROFILE_JSON` (`first_name`, `last_name`, `email` obligatoires ; modèle : exemples/apply-profile.example.json) |
| Réponses types des formulaires : autorisation de travail, besoin de parrainage, permis de conduire, prêt à déménager, attentes salariales, questions facultatives (diversité : « préfère ne pas répondre » par défaut si la personne le veut) | `JOBBOT_APPLY_PROFILE_JSON` (une clé par réponse, ex. `work_authorization_canada`) |
| Références : noms et accord pour être contactés, ou « sur demande » | Coffre Muse |
| Candidatures déjà envoyées hors JobBot (pour ne pas postuler deux fois) | Importées dans le Sheet avec statut `envoyé` |
| Entreprises et personnes à ne jamais contacter (employeur actuel, refus récent) | Profil → exclusions |
| Structure Drive : un dossier par domaine, CV canoniques par domaine et par langue | Drive de la personne + `cv` de chaque domaine |
| Étiquettes Gmail pour les alertes d'offres | Gmail JobBot |
| Règle des essais après échec technique (par défaut 3 sur 2 jours) et délai de relance après envoi | Réglages > Pays et volume, `retry_policy` et `followup_days` |
| Limite de file (nombre maximum de dossiers prêts en attente) | Réglages |

## 4. Géographie (règle du 14/12/2026)

Pour chaque pays :
- Des villes en particulier ?
- Seulement la ville, ou la périphérie compte aussi ?
- Jusqu'où la personne est prête à aller (km ou temps) ?
- Proche / loin : quel régime accepté loin (hybride 2 ou 3 jours, rotation, télétravail) ?

| Va dans |
|---|
| Réglages > Pays et volume : résumé d'une ou deux lignes par pays, jamais le texte brut. Exemple : « Canada : grandes villes et périphéries. » |
| Modèle de données par utilisateur (champs prévus : villes, `periphery_ok`, `radius_km`) |

## 5. Chances et volume

| Question | Va dans |
|---|---|
| Grille de chance : qu'est-ce qui est « haute », « moyenne » ? (« tentative » seulement si la personne l'accepte) | Note privée Muse, utilisée pour `offer.chance` |
| Candidatures par jour (total) ou % de la consommation Muse | `POST /api/settings/volume` (`daily_cap` ou `muse_pct`) |
| Répartition par domaine et par pays | `POST /api/settings/volume` (`track_total`, `track_country`) |

## 6. Conditions éliminatoires

| Question | Va dans |
|---|---|
| Salaire minimum par pays (ou « pas de minimum ») | Profil privé Muse → `offer.salary_met` |
| Modes acceptés : sur site, hybride, rotation, télétravail | Profil → `offer.mode` |
| Exclusions de valeurs (ex. défense, armement) et entreprises exclues | Profil → refus avant le compte de la file |
| Langues, permis de travail par pays, diplômes | Profil → `languages_met`, `permit_met`, `degree_met` |

## 7. Sources d'offres

Suivre **SOURCES.md, section « À l'onboarding »** : liste d'employeurs ciblés validée par la personne, alertes prouvées activées et confirmées, LinkedIn et Google Emplois proposés comme alertes personnelles, sites des seuls pays choisis, clés d'API au coffre. Lire aussi `GET /api/search/strategy`. Demander : alertes déjà en place, sites à éviter, agences acceptées, programmes jeunes diplômés.

## 8. Heures et approbations

| Question | Va dans |
|---|---|
| Heures des passes (lecture 00 h / 12 h, recherche, envoi, courriels matin / soir) | Réglages > Passes, puis Muse applique au vrai calendrier et confirme (`POST /api/passes/schedule` avec les heures relues) |
| Moment unique des cartes d'approbation | Heure de la passe Envoi |
| Notifications voulues | Réglages > notifications |
| **Proposer de laisser les notifications de l'app Muse activées sur le téléphone** : c'est ainsi que la personne sait quand Muse attend son autorisation pour postuler (cartes d'approbation). Sans elles, les cartes expirent et les candidatures passent en envoi manuel | Téléphone de la personne (réglage de l'app Muse) ; vérifié pendant le test en pause |
| Notifications push de JobBot (questions À faire, entrevues) : les proposer, puis les activer sur demande | Réglages > notifications push |

## 9. Test en pause, puis départ

1. `GET /api/health`, `/api/status`, `/api/settings` répondent.
2. Sur une copie isolée, tester la recherche avec trois offres fictives et vérifier la concordance du tableau si choisi. Garder la vraie installation en pause.
3. Un changement d'heure fictif est appliqué, relu, puis remis.
3 bis. Sur une simulation isolée, vérifier les pièces du dossier et l’arrêt avant transmission. Ne rien déposer chez un employeur.
4. Résumé à la personne, court : ce qui est réglé, ce qui reste « à confirmer », et ce qui se passera demain (heure de recherche, heure des cartes d'approbation, nombre de candidatures visé).
5. La personne lève la pause elle-même.

Sortie de l'onboarding : aucune ligne « à confirmer » bloquante (étapes 2, 3, 3 bis, 4, 5, 6).

## Contrôle « point de vue de la personne » avant de lever la pause

- [ ] Elle sait quand elle doit agir (cartes d'approbation, À faire) et rien d'autre.
- [ ] Elle peut relire dans l'appli ce que Muse utilise : pays et villes, volume, heures. Vérifier les autres critères sur sa fiche privée.
- [ ] Son CV de base et ses faits sont validés par elle.
- [ ] Aucune candidature ne partira vers une entreprise exclue ou déjà postulée.
