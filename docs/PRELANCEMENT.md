# Contrôles de lancement

Travailler sur une copie isolée et en pause. Sauvegarder la base puis réappliquer le script additif `schema-operations.sql` avant ce Worker. Garder la version précédente disponible. Ne jamais exécuter le schéma neuf sur une base existante.

## Choix d’entreprise

À la recherche et de nouveau avant l’envoi, Muse vérifie l’offre et les autres activités de l’entreprise. Joindre à `POST /api/search/check` un objet `employer` avec les champs ci-dessous. Utiliser une page justificative HTTPS sans paramètres privés. Le serveur vérifie la structure et conserve la preuve. La lecture et la vérification des sources reviennent à Muse.

- `company_activity`, `role`, `other_activity` et `source` décrivent la société, le rôle, les autres activités et la source.
- `activity` vaut `civil`, `generic_component`, `protection`, `unknown`, `restricted_support`, `harmful` ou `excluded`. Les trois dernières catégories sont exclues. Un usage de protection ou un fournisseur généraliste ne suffit pas pour prononcer une exclusion. Un soutien avéré à une activité exclue reste exclu.
- `relationship` vaut `none`, `civil`, `general_distribution`, `unknown`, `restricted_military_client` ou `targeted_military_distribution`. Les deux dernières catégories désignent dans cette politique un client militaire israélien confirmé ou une distribution spécifiquement destinée à ce marché militaire. Une présence civile ou une vente par un distributeur généraliste ne suffit pas. Il s’agit de relations commerciales documentées, jamais de la nationalité d’une personne.
- Définir les exclusions de cette installation dans le secret Worker facultatif `JOBBOT_EXCLUDED_EMPLOYERS`, un nom par ligne, variantes juridiques incluses. Aucune entreprise réelle n’est exclue par défaut. Après modification, refaire le contrôle des dossiers en attente avant de reprendre les envois. Les dossiers historiques sont conservés. Un dossier sans justification suffisante reste exclu du décompte. Lorsqu’un cas est incertain, conserver les éléments connus et préciser ce qui reste incertain.
- Avec l’option de révision active, seul le propriétaire connecté peut répondre. Après un oui, refaire le contrôle avant de compter et avant de transmettre. Un non reste bloquant pour la même preuve. Une modification exige un nouvel examen. Ne pas utiliser l’ancienne file des emplois pour réserver.
- L’option est active par défaut, une base par personne. Le préréglage privé `scripts/owner-review-off.sql` est réservé au propriétaire qui a demandé de désactiver la question supplémentaire. Ne pas le distribuer aux autres installations. Le réglage dans l’application est prioritaire. L’approbation de transmission reste distincte.

## Cinq contrôles obligatoires

Copier `templates/pilot-prelaunch.json` hors du dépôt et remplir chaque rubrique avec des références aux preuves du projet, sans secrets. Exécuter `node scripts/prelaunch.mjs chemin-vers-la-fiche.json`. Un code de sortie non nul bloque le lancement. Une fiche remplie ne remplace pas la vérification indépendante de ses justificatifs.

1. **Dépenses.** Configurer `JOBBOT_DAILY_REQUEST_CAP` et le limiteur `JOBBOT_RATE` de l’installation. Activer `JOBBOT_REQUIRE_LIMITS=1` pour refuser les requêtes si la configuration manque. Sans ces trois paramètres, le comportement historique reste actif. Vérifier le plafond choisi et l’arrêt effectif chez le fournisseur. Le compteur des requêtes admises ne plafonne ni les coûts réseau ni les frais de base de données. L’IA possède déjà une réservation de budget, des limites journalières et un plafond de tentatives. Ne rien activer de payant.
2. **Accessibilité.** Vérifier le focus, Tab, Entrée et Espace sur toutes les vues. Examiner le sens des textes alternatifs et tester au lecteur d’écran. Les contrôles automatiques ne valident pas la pertinence des descriptions.
3. **Données.** Comparer toutes les tables à l’inventaire du test. D1 est accessible au Worker, jamais directement au navigateur. Vérifier les autorisations par route et par installation, y compris les échanges entre amis et les liens temporaires. Contrôler séparément les droits réels du compte et la séparation de deux installations.
4. **SMS.** Le canal est désactivé. Pour tout futur pilote qui envoie des textos, exiger la preuve d’un accord écrit pour ce destinataire et cet usage et tester son retrait avant chaque mise en service.
5. **Boucles.** Le minuteur conserve le dernier créneau en base. Fournir à `runPass` un identifiant stable en sixième argument et réutiliser le même adaptateur. La mémoire des 128 dernières exécutions est locale au processus. Après redémarrage ou sur plusieurs instances, le planificateur doit aussi garantir l’unicité. Tester le rejeu et la pagination sur données fictives.

Exécuter les tests de pré-lancement, des opérations et du navigateur avant la revue. N’autoriser aucune transmission durant ces tests.
