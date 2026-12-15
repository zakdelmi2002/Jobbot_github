# Connexions et clés de JobBot

Commence par les connecteurs de Muse. Utilise un compte dédié à ta recherche et vérifie le compte affiché dans chaque service. Les secrets d’une installation ne doivent jamais apparaître dans une conversation, un fichier partagé, un dépôt, un journal ou une capture d’écran.

## Connexions de Muse

- Connecte Gmail, Drive, Docs et Sheets depuis Muse si ces services sont proposés. Vérifie les droits demandés par chacun. Si Drive affiche un autre compte, vérifie l’effet d’un changement avant de le remplacer.
- Connecte Cloudflare avec la même adresse. Vérifie la disponibilité de Workers, D1, des secrets et des tâches planifiées avant d’annoncer que Muse peut les configurer. Le connecteur peut ne couvrir qu’une partie de ces opérations.
- Pour un connecteur personnalisé, explique le fournisseur, les données et les droits nécessaires. Obtiens l’accord correspondant avant de le connecter. Si un accès manque, laisse la fonction concernée en attente.

## Installation du Worker

Ces accès sont distincts des connecteurs de Muse. La personne qui installe JobBot les configure dans ses propres comptes.

| Besoin | Où obtenir l’accès | Où le conserver |
|---|---|---|
| Déployer sur Cloudflare | Utiliser la connexion autorisée. Si un outil exige un jeton, consulter [la procédure Cloudflare](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/). Limiter les droits aux ressources et à la durée nécessaires. | Dans le coffre de l’outil de déploiement, jamais dans le code du Worker. |
| Authentifier Muse auprès de JobBot | Générer un secret aléatoire propre à cette installation dans un gestionnaire de mots de passe. Ne pas réutiliser un jeton Cloudflare. | Dans le coffre du connecteur et le secret Worker nommé `MUSE_SERVICE_TOKEN`. |
| Connecter Google dans JobBot | Dans [Google Cloud](https://console.cloud.google.com/auth/clients), créer un client OAuth de type application Web. Activer les API utilisées. Déclarer l’origine HTTPS de la copie suivie de `/api/google/callback`. Voir [le guide Google](https://developers.google.com/identity/protocols/oauth2/web-server). | Secrets Worker `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET`. Générer séparément `GOOGLE_TOKEN_ENCRYPTION_KEY` avec 32 octets aléatoires encodés en base64url. |
| Recherche facultative sur Adzuna | Suivre [Register sur le portail Adzuna](https://developer.adzuna.com/overview) pour obtenir `app_id` et `app_key`. Vérifier le pays, les quotas et les conditions avant usage. | Coffre du connecteur qui interroge Adzuna. Cette inscription seule ne crée pas d’intégration dans JobBot. |

Pour les [secrets du Worker](https://developers.cloudflare.com/workers/configuration/secrets/), utiliser le tableau de bord ou la saisie interactive de Wrangler dans le bon projet. Les accès Gmail en lecture et en envoi sont indépendants. N’autoriser que les fonctions acceptées. Vérifier la connexion avec un essai fictif, sans imprimer de valeur sensible.

Une alerte par courriel ne nécessite pas forcément une API. Si une source ne propose pas d’interface autorisée, conserver les alertes acceptées ou la consultation manuelle. Ne jamais demander de clé GitHub pour une simple installation depuis le dépôt public.

## Retirer un accès

Signale à Muse l’action ou le site à arrêter. Révoque aussi le connecteur ou le jeton concerné chez son fournisseur. Pour un compte de recrutement, tu peux changer le mot de passe. Si une clé a été exposée, révoque-la et remplace-la avant de reprendre.
