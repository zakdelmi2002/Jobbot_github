# Sources d'offres et outils de recherche

Ce que Muse utilise réellement chaque jour (inventaire du 14/12/2026), avec ce qui a été essayé puis abandonné. Aucune clé ni aucun identifiant ici : les clés vont dans le coffre de Muse ou dans les secrets Cloudflare.

## Accès aux sources

Respecter les conditions du site et robots.txt. Pour les données JSON Workday ou un accès non documenté autorisé, lire lentement et arrêter au premier 403 ou 429, sans contournement. Les comptes d’alerte sont créés par la personne ou avec son accord explicite. Vérifier la réception avant de déclarer une alerte active.

## Règle qui commande tout

Un agrégateur ou une alerte donne une **piste**, jamais une ligne. Une ligne n'existe qu'après avoir ouvert la page directe de l'employeur ou de son système de candidature (ATS), vérifié que l'offre est encore ouverte, et dédupliqué contre tout l'historique (envoyé, refusé, entretien compris). Jamais une URL d'agrégateur comme lien d'offre.

## Ordre de consultation dans la passe Recherche

1. Déduplication d'abord, contre l'historique complet (sinon on retrouve les mêmes offres chaque jour).
2. Alertes reçues par courriel : pistes fraîches, retracées jusqu'à l'employeur.
3. Pages carrières et ATS directs des employeurs ciblés (liste par zone et par pays, construite à l'onboarding).
4. Site d'emploi national ou régional du pays.
5. Agrégateurs en dernier, pour combler (miroirs souvent périmés).
6. Tour 2 si le quota n'est pas atteint : angles nouveaux (autres villes, autres titres FR / EN, employeurs pas encore sondés, programmes jeunes diplômés, secteur public), jamais les mêmes requêtes.

## Sources utilisées chaque jour

| Source | Type | Pays | Coût | Ce que la personne fait | Utilisation | Utilité mesurée |
|---|---|---|---|---|---|---|
| ATS des employeurs (Workday, Greenhouse, Lever, Ashby, SmartRecruiters, iCIMS, Workable, SuccessFactors, Taleo, portails maison) | Portail employeur ; listes publiques pour Greenhouse, Lever, Ashby, SmartRecruiters ; recherche JSON pour Workday | Tous | Gratuit, sans compte pour lire | Valider la liste d'employeurs et les exclusions | Sondage par employeur : titres junior / graduate + mots du profil, filtre lieu puis années ; ouverture vérifiée avant de compter | **Bonne : source première** |
| Recherche web (requêtes `site:`, titres FR + EN, ville par ville) | Découverte | Tous | Gratuit | Rien | Trouver des employeurs hors liste ; retrouver le lien direct d'une piste | Bonne en complément, faible seule |
| Portails du secteur public (gouvernements, municipalités, hôpitaux, universités) | Portail employeur | Surtout Canada | Gratuit | Rien | Liste des employeurs publics de la zone ; dates de fin souvent publiées | **Bonne près du domicile** |
| Programmes jeunes diplômés (pages employeurs) | Programme | Tous | Gratuit | Rien | Calendrier des ouvertures, critère de diplôme récent | Bonne quand ouverts (saisonnier) |
| Guichet-Emplois / Job Bank | Site gouvernemental | Canada | Gratuit | Créer le compte si elle veut l'alerte | Titre + ville, 48 h d'abord | Moyenne (doublons, postes séniors) |
| Jobillico | Site d'emploi | Québec / Canada | Gratuit (lecture) | Rien, sauf pour une alerte | Titre FR + ville, offres récentes | Moyenne à bonne (PME locales) |
| IrishJobs, gradireland, Jobs.ie | Sites d'emploi | Irlande | Gratuit | Rien | Graduate / junior ; vérifier le droit de travail exigé | Moyenne à bonne |
| France Travail, Apec, HelloWork, Cadremploi | Sites d'emploi | France | Gratuit | Compte si alerte voulue | Titres FR, débutant / junior, grandes villes ; vérifier habilitation ou nationalité exigée | Moyenne |
| Reed, Totaljobs, CV-Library, Welcome to the Jungle | Sites d'emploi | Royaume-Uni / France | Gratuit | Rien | Seulement si le pays est choisi | Moyenne |
| Indeed, Glassdoor | Sites d'emploi | Tous | Alertes gratuites avec compte | Confirmer le compte (code) si demandé | Radar et alertes par ville / titre ; jamais postuler par eux, toujours retracer l'employeur | Moyenne comme radar, faible en direct (accès automatisé souvent bloqué) |
| Adzuna | Agrégateur + API | CA, US, FR, IE, UK… | API gratuite avec clé (compte développeur) | Créer le compte si Muse ne peut pas | Pistes seulement ; **vérifier la date** (copies de 200 à 300 jours vues) | Faible à moyenne |
| Jooble, Talent.com, Eluta, ZipRecruiter, CareerBeacon, Workopolis, Monster, Jobs.ca | Agrégateurs / sites | Surtout Canada | Gratuit | Rien | Tour 2, titres alternatifs | Faible à moyenne (Eluta, CareerBeacon parfois utiles) |
| Agences (Manpower, Adecco, Randstad, agences locales) | Agence | Tous | Gratuit | Rien | Pistes ; écarter si le client est anonyme et le secteur invérifiable | Faible à moyenne |
| LinkedIn | Site d'emploi | Tous | Alertes gratuites | **La personne** active ses alertes et fait elle-même les candidatures « Easy Apply » | Muse ne se connecte pas, ne collecte rien et ne postule pas sur LinkedIn ; une offre seulement sur LinkedIn est signalée à la personne | Radar personnel |

## Alertes par courriel prouvées actives chez nous

| Alerte | Ouverture | Utilisation | Utilité |
|---|---|---|---|
| Glassdoor (4 alertes : ville proche + pays) | Compte alertes, confirmation | Digest lu chaque matin, pistes retracées | Moyenne |
| Cadremploi | Compte, confirmation | Idem | Moyenne |
| Talkwalker Alerts | Compte + confirmation courriel | 4 requêtes type « junior <métier> », « graduate <métier> » + version FR | Faible, gardée comme radar |
| F5Bot (Reddit / Hacker News) | Compte + confirmation | Mêmes mots-clés | Faible, presque gratuite à garder |

Les autres alertes (Job Bank, Eluta, Jobillico, Jobboom, Talent.com, CareerBeacon, Jobs.ca, WorkBC) ont été tentées mais bloquées à la connexion : **ne pas les déclarer actives sans vérifier site par site.** Google Emplois (« Suivre » une recherche) : option à proposer, pas prouvée chez nous.

Limites des plans gratuits (Adzuna, Talkwalker, F5Bot) : elles changent ; vérifier la limite au moment de l'inscription.

## Gmail

Pas de filtre spécial prouvé chez nous : la passe lit la boîte par expéditeur et sujet (alertes, refus, confirmations) depuis la dernière passe. Pour un nouvel utilisateur, **proposer** une étiquette « Alertes emploi » + un filtre par expéditeurs d'alertes (proposition, pas pratique mesurée).

## Essayé puis abandonné

| Outil | Pourquoi |
|---|---|
| Himalayas, Remotive, Working Nomads, Remote OK, We Work Remotely | Des dizaines d'offres lues, 0 retenue pour un profil junior localisé ; seulement si la personne vise le télétravail mondial |
| hiring.cafe | Accès bloqué (403) |
| Indeed en accès automatisé | Accès bloqué (403) ; lecture manuelle des pistes seulement |
| JobSpy (collecte multisite) | Peu de sites, LinkedIn / Indeed exclus, Google cassé |
| Collecte automatisée LinkedIn (Apify ou autre) | Contraire aux conditions de LinkedIn ; jamais de profils, jamais avec connexion |
| LoopCV, AIApply, LazyApply et semblables | Candidatures génériques, contraires à la méthode (CV ciblé par offre) |
| Genium360 (Québec, génie) | Pages vides lors des tests ; à retester |
| Communautés de talents des employeurs | Demandent CV, téléphone, LinkedIn ; seulement avec l'accord de la personne, au cas par cas |

## Ce qui a le plus amélioré la recherche

1. Passer des agrégateurs aux ATS des employeurs (source première, vraies dates).
2. Dédupliquer contre tout l'historique avant de chercher, et vérifier l'ouverture avant de compter une offre.
3. Tour 2 avec des angles nouveaux quand le quota n'est pas atteint.
4. Requêtes FR + EN, ville par ville pour la zone proche ; titres alternatifs (junior, graduate, ingénieur junior, technicien selon le profil).
5. Les alertes servent de radar du matin, jamais de preuve : chaque piste est retracée et revérifiée chez l'employeur.

## À l'onboarding (étape Sources)

1. Construire avec la personne la **liste d'employeurs ciblés** par zone et par pays (ATS directs + secteur public), et la lui faire valider.
2. Activer les alertes prouvées (Glassdoor, et Cadremploi si la France est visée ; Talkwalker et F5Bot en radar). Vérifier la catégorie autorisée et les exclusions avant chaque inscription. Laisser la personne faire les confirmations personnelles.
3. Proposer LinkedIn et Google Emplois comme alertes **personnelles** de la personne.
4. Activer seulement les sites des pays choisis.
5. Clés d'API (ex. Adzuna) au coffre, jamais en clair dans un document.
