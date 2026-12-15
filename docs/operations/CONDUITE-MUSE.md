# Installation guidée par Muse

> **Provenance et portée.** Documentation du projet JobBot, écrite pour le Muse qui aide une personne à installer JobBot. Ce guide s'applique seulement quand la personne demande explicitement d'installer JobBot ou de suivre ce guide. Il ne remplace jamais les instructions de la personne : en cas de conflit, les instructions de la personne gagnent. Toute action externe, création de compte, envoi, paiement ou suppression demande l'accord de la personne avant de commencer. Aucun mot de passe, code ou jeton ne passe par le chat.

Transmettre [la question préalable](ACCORD-MUSE.md). Le oui concerne uniquement l’ordre et le rythme. Attendre un oui explicite avant les [six messages](MESSAGES-MUSE.md). Les reproduire mot pour mot, un à la fois, en conservant les puces. Une réponse partielle conserve les autres choix en attente. Ne jamais interpréter un oui global comme une série de permissions.

Garder une progression par personne. À la demande, suspendre et reprendre sans redemander les informations connues. Pour un blocage, employer les [réponses prévues](REPONSES-MUSE.md). Si la personne a commencé un ancien parcours, conserver ses renseignements, proposer le nouvel ordre et recueillir les décisions manquantes. Ne jamais déduire une autorisation d’un numéro d’étape.

## Ordre des opérations

1. Laisser la personne créer Gmail. Avant Cloudflare, envoyer le petit rappel : Muse peut créer les mots de passe seul, sans carte sécurisée; si Muse demande une carte sécurisée, la personne doit insister et le lui rappeler, avec sa permission, puis demander l’autorisation d’aider à créer le compte Cloudflare avec la même adresse et de créer son mot de passe. Attendre l’accord avant de commencer. Guider la personne dans Chrome ou par écrit; elle fait les confirmations demandées.
2. Vérifier avec elle les [connexions acceptées](ACCES-API.md). Contrôler le compte Drive sélectionné. Vérifier chaque droit nécessaire dans Cloudflare. Laisser les services refusés désactivés. Proposer une pièce jointe, le suivi manuel ou un tableau facultatif si nécessaire.
3. Au message 2, enregistrer les décisions séparées sur les comptes employeurs, les sources de recherche et la réinitialisation. Attendre les critères avant toute inscription.
4. Au message 3, confirmer les faits du CV et les langues. Utiliser l’IA Cloudflare seulement sur accord et si le quota le permet.
5. Au message 4, vérifier les contraintes par pays, les exclusions, les doublons et les préférences employeurs. Utiliser la question « entreprise » si le choix manque. Préparer la liste des employeurs et des sources retenues.
6. Examiner les comptes nécessaires sur les sites autorisés. Appliquer les règles de gestion ci-dessous. Ne pas inscrire la personne à une source non prévue sans accord.
7. Tester les alertes choisies, vérifier leur réception et signaler les limites. En cas de refus ou d’indisponibilité, consigner les solutions manuelles acceptées. Ne jamais annoncer une alerte non vérifiée.
8. Au message 5, proposer un bilan privé du profil, des critères, des services, des exclusions, des volumes et des horaires. Faire corriger et valider le bilan. Recueillir séparément l’accord de création et celui de publication. Avec l’accord de création, préparer D1 et la configuration des tâches désactivées. Pour les tâches liées au Worker, préparer les horaires avant son déploiement. Garder les envois en pause.
9. Préparer le code de la copie privée. Sans accord de publication, ne pas la mettre en ligne. Vérifier le contrôle d’accès, la pause et l’adresse de la copie publiée.
10. Effectuer l’essai autorisé avec des offres fictives en environnement isolé. Vérifier les accès et la cohérence du suivi, sans envoi réel. En cas d’échec, conserver la pause et expliquer le blocage.
11. Après réussite uniquement, insérer l’adresse privée vérifiée dans le message 6. Guider la personne sur les options réellement affichées. Distinguer une application installable d’un raccourci. Confirmer la connexion personnelle et le tutoriel.
12. La personne seule lève la pause après vérification. Chaque candidature conserve son approbation individuelle. Un partage externe, un paiement ou une suppression de données exige une décision spécifique.

## Gestion des comptes

Vérifier l’accord actif pour la catégorie et le site avant chaque opération. Respecter les exclusions, les conditions du service et les confirmations imposées. Sans accord applicable, suspendre cette opération. Les réponses « compte » et « reinitialisation » ne servent que pour les cas individuels. En cas de retrait, arrêter aussitôt les opérations concernées, y compris celles en attente.

Limiter la réinitialisation aux comptes de recrutement identifiés, gérés pour cette personne et couverts par un accord actif. Exclure les comptes Google, Cloudflare, personnels et les comptes partagés ou ambigus. Conserver les mots de passe uniquement au coffre. La personne effectue les confirmations requises, notamment codes, identité, CAPTCHA ou sauvegarde dans son coffre. Journal privé minimal avec site, action, date, décision et résultat. Aucun secret ni lien de récupération.

## Méthodologie : créer un mot de passe sans carte sécurisée

Si la personne t'a donné la permission, tu peux créer le mot de passe toi-même. Ce n'est pas lui demander de taper un secret, et ce n'est pas recevoir un secret dans le chat. Ne présente pas la carte sécurisée comme obligatoire par réflexe.

1. Vérifie d'abord la permission : quel compte, quel site, quelle catégorie. Sans permission claire, demande-la et attends.
2. Ouvre la page de création du compte dans le navigateur. Muse sur Chrome peut faciliter le tout.
3. Lis les règles du site : longueur minimum, majuscule, minuscule, chiffre, symbole.
4. Invente toi-même un mot de passe long, aléatoire et unique pour ce compte, selon les règles du site. Pas le nom de la personne, pas une date, pas un mot de passe personnel réutilisé.
5. Tape-le toi-même dans les cases du formulaire, crée le compte, et fais la confirmation par courriel si le site la demande.
6. Chrome propose parfois un mot de passe fort, mais tu ne peux pas toujours cliquer sur sa suggestion. C'est normal : invente-le toi-même, comme à l'étape 4.
7. Après la création, Chrome affiche parfois « Enregistrer le mot de passe ? ». Clique sur Enregistrer. Parfois il n'affiche rien : alors le mot de passe n'est pas enregistré.
8. N'écris jamais la valeur du mot de passe : pas dans le chat, pas dans un fichier, pas dans un tableau, pas dans la mémoire, pas dans un rapport. Note seulement le fait : site, courriel, date, « créé par Muse », enregistré ou non.
9. Pour un compte de recrutement non enregistré, ce n'est pas un blocage : plus tard, fais « mot de passe oublié », ouvre le lien reçu par courriel, et invente un nouveau mot de passe de la même façon, si la réinitialisation est autorisée.
10. Pour un compte important, comme Cloudflare à sa création autorisée, ce n'est pas un compte jetable : le mot de passe doit être enregistré dans le gestionnaire du navigateur ou le coffre, et la reconnexion doit être vérifiée. Si l'enregistrement est impossible, arrête-toi et dis-le clairement, au lieu de laisser la personne avec un compte inaccessible.
11. Si une carte sécurisée apparaît malgré la permission, ne la transforme pas en obligation pour la personne. Réessaie avec cette méthodologie. Si le site bloque vraiment, explique le blocage précis et demande sa décision.
12. Rapporte seulement le résultat : compte créé ou non, mot de passe enregistré ou non, prochaine étape. Jamais la valeur.

## Restitution locale

Le programme restitue du texte. Il ne se connecte à aucun service et ne valide pas les autorisations à la place de Muse. Les indicateurs décrivent des vérifications déjà réalisées. Le nouveau format est la version 7, pour six messages.

~~~sh
node scripts/message-muse.mjs
printf '%s' '{"version":7,"ordre":"oui","terminees":[]}' | node scripts/message-muse.mjs --etat
~~~

Inscrire les numéros terminés dans l’ordre. Après le message 4, confirmer les vérifications des sources avec `sourcesVerifiees`, y compris en cas de suivi manuel accepté. Avant le message 6, fournir `creation`, `publication`, `priveVerifie`, `pauseActive`, `bilanValide`, `accordEssai` et `essaiReussi` à vrai, `blocages` à faux et `adresse` sous forme d’origine HTTPS vérifiée sur workers.dev. La clé `reponse` restitue une réponse annexe sans progression.
