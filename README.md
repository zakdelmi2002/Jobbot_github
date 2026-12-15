# JobBot

JobBot cherche des offres, prépare un CV ciblé pour chaque poste, et aide à envoyer les candidatures. Il est fait pour Muse, qui fait le travail avec l'IA Cloudflare pour les modifications ATS. Une autre IA peut aussi l'installer en suivant le guide.

Il est possible de modifier/personnaliser le système, l'application et les différents détails avec Muse sur l'application Muse (réponse en temps réel) ou dans la section chat de l'appli JobBot (périodes de lecture par Muse des messages chat réglables dans l'app JobBot).

> [!IMPORTANT]
> **Pour Muse qui installe : lisez d'abord [docs/MESSAGES-MUSE.md](docs/MESSAGES-MUSE.md).** C'est le fichier spécial qui contient, mot pour mot, les six messages d'onboarding à dire à la personne. Lisez aussi [docs/ACCORD-MUSE.md](docs/ACCORD-MUSE.md) et [docs/CONDUITE-MUSE.md](docs/CONDUITE-MUSE.md), puis [docs/INSTALLER-JOBBOT.md](docs/INSTALLER-JOBBOT.md) au complet avant de commencer. Ne jamais mettre de secret dans GitHub.

## Comment installer

1. Envoyez ce lien à votre Muse.
2. Dites : installe JobBot pour moi, en suivant [docs/INSTALLER-JOBBOT.md](docs/INSTALLER-JOBBOT.md) et les six messages de [docs/MESSAGES-MUSE.md](docs/MESSAGES-MUSE.md).
3. Répondez aux questions de Muse dans Muse. C'est l'onboarding : votre profil, les autorisations que vous donnez à Muse, ville et distance voulues, salaire visé, types de postes.
4. Muse installe votre copie JobBot et la règle avec vos réponses. Au début, pause activée, aucun envoi réel.

Conseil : pour cette installation précise, utilisez l'extension Muse pour Chrome si vous l'avez. Ça facilite l'accès aux pages de création de comptes et aux réglages. Ce n'est pas obligatoire.

Créez une nouvelle adresse Gmail réservée à votre recherche, puis votre compte Cloudflare gratuit avec cette même adresse.

Cela permettra à l'IA d'accéder aux comptes et d'en créer de nouveaux avec cette adresse sans toucher à votre compte principal contenant beaucoup d'informations privées et personnelles.

Voir [le guide des connexions et clés](docs/ACCES-API.md). Ne partagez aucune clé dans la conversation.

## Qui crée quoi

**Vous créez/connectez vous-même, avec votre courriel :**

- Votre compte Cloudflare gratuit, si vous n'en avez pas ou voulez en créer un avec votre nouvelle adresse mail. Muse vous guide, vous cliquez et vous confirmez.
- Votre connexion Google pour entrer dans JobBot. Vous vous connectez vous-même.
- Les connecteurs nécessaires pour Muse (Gmail, Drive, etc.).

**Muse crée pour vous, dans vos comptes, avec votre accord :**

- Votre copie JobBot sur votre Cloudflare : base de données, réglages, passes quotidiennes, pause au début.
- Les secrets techniques de l'installation, seulement dans Cloudflare. Jamais dans GitHub, jamais dans le chat.
- Vos alertes et sources d'offres gratuites, quand le site le permet sans votre confirmation personnelle.
- Les comptes candidats sur les sites d'emploi, quand c'est permis et sans code personnel. Sinon, Muse vous le dit et vous le faites.

Muse pourrait nécessiter que vous cliquiez sur les liens de confirmation, etc., mais si vous connectez votre adresse Gmail dans la console web Muse, alors il pourra s'occuper seul de la grande majorité de ces cas.

## Au quotidien, une fois l'onboarding fait

Muse cherche les postes, crée les comptes, les CV et lettres de motivation et postule pour vous.

Vous n'avez qu'à approuver les envois sur l'app Muse quand une approbation est demandée (un seul moment dans la journée, réglable sur l'app), et si Muse a besoin de votre intervention ou a des questions, vous y répondez sur l'application JobBot.

## JobBot en plus de détails

- Recherche d'offres chaque jour.
- Mandat lu mot à mot, CV créé neuf pour chaque poste, score ATS minimum 70 réglable.
- Pose des questions si besoin d'éclaircissements. Pas de mensonges dans le CV.
- Envois groupés à l'heure choisie, approbation par candidature si besoin.
- Suivi courriels avec employeurs avec les textes que vous approuverez ou modifierez sur l'app, note les personnes vous ayant contacté de la part des différentes entreprises (nom, email : création d'un réseau), signale les entrevues à venir.


## Documentation

- [docs/MESSAGES-MUSE.md](docs/MESSAGES-MUSE.md) : **les six messages d'onboarding que Muse doit dire, mot pour mot.**
- [docs/ACCORD-MUSE.md](docs/ACCORD-MUSE.md), [docs/CONDUITE-MUSE.md](docs/CONDUITE-MUSE.md) : accord et conduite de la conversation.
- [docs/INSTALLER-JOBBOT.md](docs/INSTALLER-JOBBOT.md) : installation.
- [docs/ONBOARDING.md](docs/ONBOARDING.md), [docs/DAILY-CHECKLIST.md](docs/DAILY-CHECKLIST.md), [docs/PASSES-MUSE.md](docs/PASSES-MUSE.md), [docs/passes/](docs/passes/) : onboarding et passes quotidiennes.
- [docs/SHEET.md](docs/SHEET.md), [docs/SOURCES.md](docs/SOURCES.md), [docs/VERIFICATION.md](docs/VERIFICATION.md), [docs/AMIS.md](docs/AMIS.md), [docs/PLAN-IA-CLOUDFLARE.md](docs/PLAN-IA-CLOUDFLARE.md), [docs/PRELANCEMENT.md](docs/PRELANCEMENT.md).
- [schema-generic.sql](schema-generic.sql) : base neuve. [schema-operations.sql](schema-operations.sql) : vérification employeur et contrôles avant lancement.
- [templates/CV.md](templates/CV.md), [templates/LETTRE.md](templates/LETTRE.md) : exemples fictifs.
- Code : [src/worker.js](src/worker.js) (point d'entrée du Worker), [src/index.js](src/index.js) (routes), [scripts/](scripts/) (passes Muse, vérification locale), tests `test-*.mjs` à la racine.
- Tests : `node --test test-*.mjs` après installation des dépendances de package.json.
