# Passes de Muse

## Installation et reprise

Pour une base existante à jour, sauvegarder D1 puis appliquer uniquement `schema-ats-review.sql` avant de basculer le Worker. Les tables sont additives. Tester d’abord sur une copie isolée. Pour une base neuve, `schema-generic.sql` les contient déjà. Conserver la configuration privée de chaque compte et ajouter la liaison Workers AI nommée `AI`. En cas de retour arrière, restaurer le Worker précédent, mettre les envois en pause et conserver les nouvelles tables pour l’audit.

Copier `scripts/muse-passes.mjs` dans l’environnement de Muse. Fournir à ses fonctions un adaptateur `api(chemin, corps?)` authentifié qui renvoie le JSON, traite 204 comme une file vide et lève une erreur sur tout autre échec. Chaque installation possède sa base, son identité et son coffre. Les callbacks pour le navigateur, les calendriers, les PDF et les comptes nécessitent les accès autorisés de Muse. Le Worker ne les exécute pas lui-même.

## Sheet Candidatures

Colonnes A à V : Date trouvée, Entreprise, Poste, Ville / Pays, Mode, Salaire, Score, Chance, Médical, Statut, Source, Offre, CV, Lettre, Mandat, Contact, Mail envoyé, Notes, ID, Date envoi, Score ATS (/100) en U, Détail score ATS en V. Il n’y a pas de colonne Réponse.

## Calendrier des passes

À l’installation et à chaque demande de type `schedule` dans `GET /api/voice`, lire `GET /api/passes/schedule` sous l’identité de Muse. Le champ `times` contient les heures locales demandées, `time_zone` le fuseau de l’installation et `confirmed` la dernière relecture. Utiliser la demande la plus récente. La surveillance Cloudflare toutes les quinze minutes ne lance aucune candidature.

Raccorder `api.calendar` à la lecture et à la mise à jour des seules tâches de cette installation. `syncPassSchedule(api, calendar)` compare le résultat de `calendar.read()` aux heures demandées. Si nécessaire, `calendar.replace({time_zone,times})` modifie les tâches en conservant leur état de pause. Relire les tâches réelles, puis transmettre au Worker par `POST /api/passes/schedule` les heures et le fuseau réellement relus. Une réponse 409 impose une nouvelle lecture. Sans accès au planificateur, laisser en attente et prévenir la personne. Ne jamais recopier une demande comme preuve.

Vérifier le raccordement sur une installation en pause avec un changement d’heure fictif, une relecture indépendante et un retour à l’heure initiale. Ne pas tester par un envoi réel.

## Passe Envoi et documents

Préparer tous les dossiers avant l’heure, sans les transmettre : validation, ATS, CV, lettre et réponses prêts. À l’heure locale confirmée, relire la pause et les plafonds, réserver les dossiers disponibles, puis lancer toutes les candidatures prêtes en parallèle (dix maximum, jamais deux sur le même compte, remplir chaque place libre) et appeler `requestSendCards(api, dossiers, present)` pour que toutes les cartes nécessaires soient demandées au même moment, au début. Jamais de traitement séquentiel ligne par ligne, jamais de cartes étalées pendant la passe. Un blocage est noté et traité plus tard, il ne bloque jamais les autres. Indiquer `single_upload_action:true` sur le dossier seulement après vérification d’une action unique acceptant les deux fichiers pour le même destinataire. Par défaut, les cartes sont séparées. L’adaptateur `present` passe par les autorisations natives de Muse. Il doit vérifier les documents, le site et le destinataire précis. Il doit lancer toutes les demandes disponibles en parallèle, au même moment. L’aide ne soumet aucune candidature et son résultat ne prouve aucun accord.

- Un accord par candidature au minimum. Regrouper CV et lettre quand le même destinataire accepte les deux en une seule opération. Pour deux champs distincts, présenter les deux actions à la même heure, sans réutiliser l’accord de l’une pour l’autre. Ne pas redemander un accord encore valide pour une action strictement identique.
- Aucune tentative avant l’heure. Une carte peut entraîner la transmission dès son approbation. Ne pas supposer de durée fixe. Respecter les contraintes du site et des comptes réservés. Vérifier de nouveau les autorisations et l’état de pause avant transmission.
- En cas de refus, expiration ou carte indisponible, libérer la réservation par `POST /api/apply/result` avec `outcome:manual` et `reason` égal à `approval_refused`, `approval_expired` ou `approval_unavailable`. Aucun nouvel essai automatique. Ne compter que les envois dont la réception a été confirmée par le site.

## Créer un compte

Avant installation, demander l’accord direct de la personne pour le site et l’adresse Gmail. Une fois JobBot installé, utiliser `POST /api/pending-actions` avec `{"kind":"account_create","payload":{"site":"https://example.invalid","email":"personne@example.invalid"}}`. L’adresse et le domaine sont affichés dans À faire. Seule la personne peut décider dans son navigateur. Au moment de l’action, Muse appelle `POST /api/pending-actions/{id}/consume` avec le même couple `site` et `email`. Une réponse 200 autorise cet usage unique. Tout autre résultat bloque la création. Cette route ne crée aucun compte. Aucun mot de passe, code de connexion ou jeton dans la demande.

## Recherche

1. Préparer le profil depuis le CV et les faits privés. Recueillir uniquement les réponses manquantes. Configurer les pays, quotas, salaire, distance, modes acceptés, expériences et exigences éliminatoires. Garder ces paramètres propres à la personne. Par exemple, une limite de trois ans élimine les offres exigeant quatre ans ou plus. Ne jamais gonfler les chances.
2. Lire `GET /api/search/strategy`. Regrouper chaque jour les alertes courriel et les infolettres gratuites, les sites d’emploi et des employeurs, les agences, contacts directs autorisés, offres d’enseignement et programmes étudiants ou jeunes diplômés. Préparer les alertes avec les autorisations de la personne. Pour les comptes candidats autorisés, utiliser le générateur et le coffre du navigateur. Ne demander aucun mot de passe dans JobBot.
3. Lire le mandat complet, contrôler que le lien est réel et ouvert. Dédupliquer. Envoyer à `POST /api/search/strategy` un objet avec `offers` (200 maximum), `profile` et `used` (nombre déjà retenu par pays). Traiter d’abord les offres proches à chances hautes ou moyennes. Faire préciser toute condition incertaine. Un tri ne déclenche aucune candidature.
4. Envoyer chaque offre retenue à `POST /api/search/intake` avec `offer` au singulier et le même `profile`. La route contrôle le domaine, le pays, le quota du jour, la pause, le modèle de CV et les doublons d’URL. Elle crée un dossier en attente. Ne jamais utiliser la route d’historique des envois pour une offre reçue.

Exemple fictif de structure à remplir après vérification.

```json
{
  "profile":{"allow_senior":false,"max_years":3},
  "offer":{
    "id":"offre-1","company":"Atelier","title":"Analyste","track":"Analyse","cv":"principal",
    "country":"Canada","place":"Ville Exemple","source":"infolettre","chance":"medium",
    "offer_url":"https://example.invalid/1","verified_url":"https://example.invalid/1",
    "mandate_text":"Texte intégral de l’offre","full_mandate_read":true,"closed":false,
    "senior":false,"years_required":2,"degree_met":true,"permit_met":true,
    "languages_met":true,"salary_met":true,"experience_met":true,
    "distance":"near","mode":"hybrid","hybrid_days":2
  }
}
```

Valeurs admises pour la distance et le mode de travail – `near` ou `far`, puis `onsite`, `hybrid`, `rotation` ou `remote`. À distance éloignée, vérifier le régime hybride de deux ou trois jours. Les conditions du profil sont vérifiées par Muse avant de transmettre ces valeurs.

## CV et validation

Lire `GET /api/ats/usage`. Au début de chaque journée UTC, vérifier le solde réellement disponible sur le compte gratuit, déduire les autres usages prévus et transmettre à `POST /api/ats/usage` les champs `day` (AAAA-MM-JJ UTC) et `free_neurons_remaining`. Si le solde ou l’absence de facturation est incertain, laisser zéro. Le compteur local ne mesure pas les autres applications du compte. Le Worker réserve au plus 90 % du solde annoncé et ne relève pas le plafond en cours de journée. Limites locales prudentes par installation – 60 appels, 30 renvois et 40 questions par jour, six questions par dossier. Chaque appel inclut une réserve pour la réponse, même en cas d’erreur. Vérifier la [tarification Cloudflare](https://developers.cloudflare.com/workers-ai/platform/pricing/) avant toute activation.

Lire `GET /api/ats/queue?after=0` par tranches de 50, puis reprendre au dernier identifiant. Utiliser `prepareCv(api,application_id,profile,{review,render,muse})`. Le profil CV comporte `profile_facts` (liste de faits affirmatifs vérifiés, par exemple `[{"id":"f1","text":"Excel"}]`) et `negative_profile` (liste de termes exclus). Les préparer depuis la banque privée de faits, sans coordonnées. Ne jamais réutiliser un profil entre installations. L’ancien appel libre avec seulement un titre et des mots manquants est refusé.

Le protocole `POST /api/ats/edits` utilise `application_id`, `action`, la dernière `version` renvoyée et le même profil pour chaque écriture. En cas de conflit, relire `status`. Si le mandat, les faits ou le modèle ont changé, arrêter et faire vérifier le dossier.

- `suggest` recalcule les manquants sur le texte du CV. Le modèle ne peut proposer que des opérations contrôlées. Tout rejet alimente le journal avec sa raison et au plus trois renvois par dossier.
- `review` reçoit `answers`. Pour chaque terme, fournir `term`, `answer` parmi `yes`, `no`, `unknown` et, pour oui, un `fact_id` qui atteste le terme dans son contexte. Vérifier le sens, l’employeur et la contribution réelle. Une compétence utilisée ailleurs ne prouve rien sur un emploi précis.
- `waiting` suspend le traitement. À la prochaine passe, `resume` reprend les réponses de la personne dans À faire. Une question ouverte interdit la génération finale.
- Si l’IA est en panne, `fallback` accepte une proposition de Muse dans `muse.edits`, soumise aux mêmes contrôles, ou `without_ai:true`. Sans budget, conserver uniquement les éléments déjà confirmés.
- `render` fournit le texte à mettre en page. Muse crée un vrai PDF d’une page, extrait son texte, ouvre les liens et vérifie le contenu des deux documents. Retourner via `rendered` les champs `cv_text`, `pages:1`, `document_verified:true`, `verified_offer_url`, `cv_link`, `letter_link`, `letter_verified:true` et `account_key` (identifiant opaque stable du compte candidat, identique entre sites partageant un compte). Le Worker compare le texte et recalcule le score. Il se fie à Muse pour l’ouverture du PDF, sa pagination et les liens.
- `ready` fournit le chemin `next` à réserver dans la même passe si l’envoi est autorisé. Sous le minimum, générer jusqu’à trois CV honnêtes puis traiter `rewrite` avec les termes manquants. Une réservation ne prouve jamais l’envoi.

## Suivi et vérification

Règle du 14/12/2026, pour toutes les installations : à chaque passe, mettre à jour dans JobBot les informations du sujet de cette passe, au même moment où elles changent. Pas seulement à la fin, et pas tout le site à chaque fois. Les passes de vérification complète restent séparées.

- Recherche : `found` dès que des offres sont retenues.
- Vérification, lettres et ATS : `letters`, `validated` et les blocages dès qu’ils changent.
- Envoi : `sent` après chaque envoi confirmé, jamais avant confirmation du site.
- Courriels : `updates.responses`, `updates.interviews`, `updates.refusals` et `updates.contacts` dès qu’une réponse est lue et classée.
- Contacts et relances : `updates.contacts`, `updates.followups`.
- Messages de l’application : `updates.messages`, `updates.questions`.

Dans le code, `work` reçoit `{update}` de `runPass`. Appeler `await update({sent:3})` ou `await update({updates:{responses:2,refusals:1}})` pendant la passe. Une mise à jour partielle ne marque jamais la passe comme terminée. Le bilan final reste envoyé à la fin.

Envelopper chaque passage avec `runPass(api,pass,work,verify)`. Déclarer le début, puis le bilan cumulé du jour, ou la fin sans bilan, ou l’échec. Utiliser les identifiants de `GET /api/passes/health` pour les horaires actifs. Muse confirme l’heure appliquée dans les réglages uniquement après modification réelle de son calendrier. Une passe sans signal reste inconnue. La fonction `verify` ne renvoie vrai que si la [liste de vérification](VERIFICATION.md) a été exécutée. En cas de blocage Access, documenter la partie non vérifiée.

Traiter les envois autorisés avec `byAccount`, dix au maximum, un par compte. Fournir une clé stable aussi pour les anciens dossiers. Remplacer chaque tâche terminée par la suivante et respecter chaque réservation Worker. Consulter le courrier matin et soir. Ajouter les contacts du jour, préparer les relances, noter les refus, contrôler les entrevues et vérifier toute fermeture avant retrait selon les autorisations.

Pour les longues réponses, appeler `GET /api/interviews?limit=3&offset=0`, reprendre à `next_offset` jusqu’à null. Rassembler séparément `interviews`, `upcoming` et `prep`. En cas de réponse incomplète, reprendre la même page avec une limite réduite.

Comparer un relevé complet de tous les domaines et périodes via `POST /api/applications/reconcile`, avec `complete:true` et `rows` contenant `line, track, company, title, offer_url, status`. Examiner les différences par ligne, les URL absentes et les doublons avant toute correction dans la source vérifiée. Aucun écrasement automatique. Les totaux par statut courant et les événements d’envoi du jour mesurent deux choses différentes.

## Contrôle du Worker avant publication

Le point d’entrée est `src/worker.js`. Il exporte uniquement le gestionnaire par défaut. Utiliser le dépôt de développement avec Wrangler et Miniflare installés localement pour contrôler le démarrage du moteur, la migration additive, le CV, la réservation fictive, le bilan et les entrevues longues.

```bash
npx wrangler deploy --dry-run --outdir /tmp/jobbot-check
node scripts/check-worker-local.cjs /tmp/jobbot-check/worker.js
```

Sur une installation autorisée, vérifier ensuite que `GET /api/status` répond avec `revision` égale à `ats-review-v1`. Le numéro de version général reste 5.15.

## Cas particuliers

Une installation neuve reste en pause tant que la personne n’a pas autorisé les envois. Une réponse incertaine crée une question même si la liaison IA est absente et que le budget du jour reste à définir. Le contrôle du PDF accepte les changements de puces, de tirets, de ligatures et de césures typographiques. Il conserve les nombres et les symboles techniques. En cas de refus, comparer les deux textes avant de refaire la mise en page.

Après trois essais, le statut `réécriture muse` est terminal pour le traitement automatique de ce dossier. Reprendre le CV en révision manuelle, vérifier à nouveau les faits et demander une nouvelle validation avant de remplacer le document. Conserver le dossier et son historique. Ne pas recréer la même offre pour contourner la limite.

Pour les anciennes lignes sans clé de compte dans `ats_review`, le Worker ne peut pas reconnaître deux comptes identiques. Regrouper ces lignes par compte vérifié avant de réserver, avec `byAccount`. Si l’identité commune est incertaine, traiter les dossiers successivement.

Si un cumul est surestimé, Muse peut corriger un jour existant via `POST /api/daily-counts` avec `date`, `sent`, `correct:true` et `reason`. Vérifier d’abord la source et corriger ses prochains bilans. L’ancien et le nouveau total sont journalisés. La correction ne retire aucun événement d’envoi confirmé.

## Répartition des candidatures par métier et pays

Dans une installation existante, vérifier l’ordre des domaines et le domaine autorisé avant la première modification. Le premier domaine reçoit la proposition initiale selon les quotas de recherche. Ouvrir la page ne change aucun envoi. Les autres domaines commencent à zéro. Vérifier la proposition avec la personne avant de l’enregistrer. Pour un changement de domaine principal, utiliser directement le nom voulu dans une requête de répartition pendant la pause.

Utiliser `POST /api/settings/volume` avec `changed` et `value`. Pour un total quotidien, choisir `daily_cap`. Pour une proportion, choisir `muse_pct`. Pour un domaine, utiliser `track_total` avec `track`. Pour un pays du domaine, choisir `track_country` avec `track` et `country`. Les noms doivent correspondre aux réglages. Vérifier le résultat dans `application_plan` de la réponse et de `GET /api/settings`.

Les lignes sont stockées dans `application_plan.rows`. Les valeurs de `limits` suivent l’ordre de `application_plan.countries`. Les poids de référence sont conservés entre déplacements de la jauge. Les nombres de recherche restent dans `jobs_per_country`. La jauge les redimensionne à partir du dernier choix explicite, dans la limite de 30 offres recherchées par pays. Un métier sans envoi peut rester surveillé séparément.

Prendre toutes les réservations via `GET /api/apply/next` après affectation des métiers. Cette route compte les envois confirmés et les réservations encore actives dans le même métier et pays, en plus du plafond global. Les anciens dossiers sans pays ni métier doivent être classés avant réservation. Les tâches historiques sans ces deux champs ne peuvent plus contourner les limites par la route de réservation des anciens jobs.

## Bilan du samedi

Raccorder à la passe `sweep_morning` de `runPass` le cinquième argument `readCompletedDay(day)`. Muse lit dans son environnement privé les exécutions JobBot de la journée locale terminée, les jetons par exécution et les envois distincts confirmés. Utiliser les mesures d’usage de chaque passe, sans compter les activités extérieures au projet. Transmettre une liste `runs` de lignes `{id, day, tokens}`, le nombre `applications`, et `complete:true` seulement après contrôle de la journée. Un identifiant apparaît une fois au total, avec son cumul le plus élevé.

Fournir `daily_budget` en jetons uniquement si un relevé de capacité de la personne permet de le déterminer. Sans relevé, omettre cette valeur. `syncMuseDay` envoie uniquement les totaux du jour terminé par `POST /api/muse/usage`. Utiliser le même appel pour rattraper les journées manquantes de la dernière semaine. Les relevés sont privés et globaux, sans attribution fictive de consommation à un métier.

Le minuteur existant du Worker clôt les sept jours du samedi au vendredi dans le fuseau de l’installation, dès son premier passage du samedi. Le rapport est recalculé si les derniers relevés arrivent après la clôture. Lire `GET /api/muse/usage` pour le bilan général. Avec sept mesures de capacité valides, le coût par candidature est la somme des fractions quotidiennes utilisées divisée par le nombre total d’envois confirmés. Sans ancrage, ne comparer que les jetons par envoi. Sans semaine complète ou sans envoi, conserver la dernière estimation. Les limites de la personne ne changent pas.

## Mise à niveau de l’IA

Avant une migration existante, vérifier `PRAGMA table_info(ats_usage)`. Si la colonne `ceiling` est obligatoire, la création conditionnelle ne la modifie pas. Sauvegarder et tester une migration de cette colonne vers le schéma nullable sur une copie. L’API de contrôle signale un schéma incompatible.

Les nouvelles installations utilisent `JOBBOT_MANAGED_AI=1` et le secret `JOBBOT_CV_PROFILES_JSON`. Le Worker choisit le profil du domaine du dossier et vérifie le libellé du CV. Les faits reçus dans une requête ne remplacent jamais la banque privée. En l’absence d’intégration de secours, une panne de l’IA conserve le texte validé. Pour les installations précédentes, le profil vérifié est toujours fourni par Muse. L’activation de Workers AI seule ne transfère ni les relances ni les contrôles des liens à Cloudflare.
## Notifications

Textes courts et lisibles : une ou deux phrases simples, le fait, puis l'action si elle existe. Pas de long paragraphe, pas de citation complète. Exemple : « Passe Envoi (10 h) : pas démarrée. » ou « Entrevue Acme (mardi 10 h). Brouillon prêt dans Accueil. »

## Aucun dossier complet ne reste en attente (règle 14/12/2026)

Cause du trou du 14/12 : la recherche écrivait les nouvelles lignes « En attente » avec mandat, lettre et CV complets, mais aucune étape ne changeait leur statut. La validation ne lisait que « vérification claude ». Les 30 du jour et les 30 de la veille sont donc restés intouchés. En plus, une ligne « réécriture muse » corrigée repartait en « vérification claude » pour le lendemain, et la boucle ATS (régénérer, re-noter, 3 essais) n'existait qu'à l'étape envoi, pour les lignes déjà envoyables.

Règle, pour tous les utilisateurs :

1. Recherche : dès que mandat, lettre et CV d'une ligne sont complets, son statut devient « vérification claude » dans la même passe. Jamais de ligne complète laissée « En attente ». Le contrôle final échoue si une ligne complète du jour est encore « En attente ».
2. Validation : lire « vérification claude » ET toute ligne « En attente » complète (mandat, lettre, CV présents). Ordre : les offres du jour d'abord, puis les plus anciennes, pour atteindre le quota d'envoi du jour.
3. Réécriture : corriger, puis noter ATS et régénérer le CV ciblé dans la même passe, jusqu'à 3 essais, mots-clés vrais seulement. Score 70 ou plus : « envoyable par muse » et envoi dans la même passe. Ne jamais renvoyer une ligne corrigée en « vérification claude » pour le lendemain, sauf fait incertain à confirmer.
4. « Réécriture muse » seulement après 3 essais ATS sous 70, ou fait faux non corrigeable, avec la raison exacte en notes. Jamais comme statut d'attente.
