# Installer JobBot

Pour la personne : envoyez le lien de ce dépôt à votre Muse et dites installe JobBot pour moi. Répondez ensuite à ses questions dans Muse, c'est l'onboarding. Pour cette installation précise, Muse pour Chrome facilite l'accès aux pages de comptes et de réglages, si vous l'avez. Ce n'est pas obligatoire.

## Qui crée quoi

La personne crée elle-même, avec son courriel :
- Son compte Cloudflare gratuit, si elle n'en a pas. Muse guide, elle clique et confirme.
- Sa connexion Google pour entrer dans JobBot. Elle se connecte elle-même.
- Les comptes employeurs ou sites d'offres quand le site exige sa confirmation personnelle, un code ou un clic de vérification.

Muse crée pour elle, dans ses comptes, avec son accord :
- Sa copie JobBot sur son Cloudflare : base de données, réglages, passes quotidiennes, pause au début.
- Les secrets techniques, seulement dans Cloudflare. Jamais dans GitHub, jamais dans le chat.
- Les alertes et sources d'offres gratuites, quand le site le permet sans confirmation personnelle.
- Les comptes candidats sur les sites d'emploi, quand c'est permis et sans code personnel. Sinon, le dire clairement et laisser la personne le faire.

## Pour Muse qui installe

> [!IMPORTANT]
> **Commencez par [MESSAGES-MUSE.md](MESSAGES-MUSE.md)** : les six messages d'onboarding à dire à la personne, mot pour mot. Lisez aussi [ACCORD-MUSE.md](ACCORD-MUSE.md) (accord sur l'ordre et le rythme) et [CONDUITE-MUSE.md](CONDUITE-MUSE.md) (conduite de la conversation) avant le message 1.

1. Commencer par [le parcours guidé](CONDUITE-MUSE.md). Faire créer Gmail et Cloudflare par la personne, puis vérifier les [connexions et clés](ACCES-API.md) acceptées.
2. Après le profil et les critères, préparer les comptes et alertes autorisés. Vérifier les sources, les horaires et le bilan. Conserver les décisions par catégorie.
3. Seulement après accord de création, préparer D1, les tâches en pause et la copie du code. Copier wrangler.toml.example dans une configuration locale privée. Ne jamais versionner les valeurs réelles.
   Pour la base vide, appliquer `schema-generic.sql` puis `schema-operations.sql`. Suivre [la procédure de test](INTEGRATION.md) en pause.
4. Secrets seulement dans Cloudflare, jamais dans GitHub, jamais dans le chat.
5. Après accord distinct de mise en ligne, déployer le Worker, vérifier health, status, settings.
6. Configurer les passes quotidiennes, pause active au début, aucun envoi réel avant son accord.
7. Tester comme nouvel utilisateur en pause avant tout envoi réel.

## Valeurs à régler (wrangler.toml, partie `[vars]`)

`APP_NAME`, `ACCESS_TEAM`, `ACCESS_AUD` (application Cloudflare Access qui protège l'appli), `JOBBOT_TIME_ZONE` (ex. America/Toronto), `JOBBOT_DISPLAY_NAME`. Liaisons : `DB` (D1) et `AI` (Workers AI). Minuteur : `*/15 * * * *` (surveillance seulement, ne lance aucune candidature).

## Secrets (seulement avec `wrangler secret put`, jamais dans GitHub ni dans le chat)

| Secret | Rôle |
|---|---|
| `MUSE_SERVICE_TOKEN` | Identité de Muse pour les routes `/api/*` |
| `CHATGPT_SERVICE_TOKEN` | Optionnel : second agent |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Connexion Google (Drive, Gmail) |
| `GOOGLE_TOKEN_ENCRYPTION_KEY` | Chiffre le jeton Google enregistré |
| `GOOGLE_REFRESH_TOKEN` | Optionnel si la connexion passe par l'appli |
| `GOOGLE_GMAIL_READ_ALLOWED`, `GOOGLE_GMAIL_SEND_ALLOWED` | `1` seulement avec l'accord de la personne |
| `JOBBOT_SHEET_ID`, `JOBBOT_FOLDER_ID`, `JOBBOT_VOICE_SHEET_ID` | Sheet de suivi (voir SHEET.md), dossier Drive, historique vocal |
| `JOBBOT_CV_PROFILES_JSON` | Banque de faits par domaine (exemples/cv-profiles.example.json) |
| `JOBBOT_APPLY_PROFILE_JSON` | Réponses des formulaires (exemples/apply-profile.example.json) |
| `JOBBOT_MANAGED_AI` | `1` pour les nouvelles installations |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Notifications push sur téléphone |

## Ordre des documents

1. [ACCORD-MUSE.md](ACCORD-MUSE.md) (accord sur l'ordre et le rythme, hors numérotation), [CONDUITE-MUSE.md](CONDUITE-MUSE.md) (conduite de la conversation), puis [MESSAGES-MUSE.md](MESSAGES-MUSE.md) (les six messages d'onboarding, mot pour mot).
2. [ONBOARDING.md](ONBOARDING.md) (questions, une fois, classement interne des réponses).
3. Ce fichier (installation).
4. [SHEET.md](SHEET.md) (créer le Sheet) et [SOURCES.md](SOURCES.md) (sources d'offres et alertes).
5. [DAILY-CHECKLIST.md](DAILY-CHECKLIST.md) + [passes/](../passes/) (chaque jour), [VERIFICATION.md](VERIFICATION.md) (revue totale 00:00 et 12:00).
6. [PASSES-MUSE.md](../PASSES-MUSE.md) (référence des routes).

## Référence du code

- Point d'entrée du Worker : [`src/worker.js`](../../src/worker.js) (c'est le `main` de `wrangler.toml.example`). Il réexporte [`src/index.js`](../../src/index.js), qui contient les routes `/api/*`.
- Modules dans [`src/`](../../src/) : `ats.js` et `ats-review.js` (score ATS et modifications IA Cloudflare), `employer-review.js` et `launch-guards.js` (vérification employeur/défense et contrôles avant lancement), `ui-app.js` et `ui-page.js` (interface), `friends.js` (Amis), `v512.js` (rapport partiel par passe).
- Scripts dans [`scripts/`](../../scripts/) : `muse-passes.mjs` (passes quotidiennes de Muse), `check-worker-local.cjs` (vérification locale du Worker), `prelaunch.mjs` (contrôles avant lancement), `pack-install.sh` (paquet d'installation).
- Schémas à la racine : [`schema-generic.sql`](../../schema-generic.sql) (base neuve) puis [`schema-operations.sql`](../../schema-operations.sql) (vérification employeur et contrôles avant lancement).
- Tests à la racine : `test-*.mjs`, lancés par `node --test test-*.mjs` après installation des dépendances de `package.json`. Vérifier la syntaxe de chaque fichier modifié avant de déployer.
