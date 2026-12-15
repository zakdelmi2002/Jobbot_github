# Passe Envoi (`send`)

**Déclencheur** : `pass_send_time` (10:00 par défaut). Les dossiers sont prêts AVANT cette heure.

**Entrées** : pause et plafonds (`/api/settings`), `GET /api/apply/next`, comptes candidats (coffre), dossiers `envoyable par muse`.

**Étapes**
1. `runPass(api,'send',…)`. Relire la pause. Pause active → rien n'est envoyé.
2. Finir les corrections CV/lettres encore ouvertes (cv-ats.md).
3. Réserver toutes les candidatures prêtes ; les traiter en parallèle, 10 au maximum, jamais 2 sur le même compte (`byAccount`).
4. Toutes les cartes d'approbation au même moment ; une autorisation par candidature, avec les fichiers réunis si le site le permet.
5. Un blocage sur une candidature ne bloque pas les autres.
6. Soumettre seulement si le bouton Soumettre est vu ; compter seulement si le site confirme la réception.
7. Refus d'approbation, expiration ou carte indisponible → `POST /api/apply/result` `outcome:manual` + raison. Pas de nouvel essai automatique.
7 bis. Échec **technique** (site en panne, erreur de formulaire) : jusqu'à 3 essais sur 2 jours (nombre réglable à l'onboarding), chaque essai noté « [JJ/MM] essai N/3 : cause » dans Notes, puis envoi manuel avec raison. Un blocage qui attend une action de la personne ne compte pas comme essai.
8. Comptes (si autorisé à l'onboarding ; relire l'autorisation avant la passe, ne jamais la redemander) : Muse crée ou réinitialise elle-même, ne demande jamais de mot de passe ni de code ; tente le CAPTCHA, sinon envoi manuel avec la raison.

**Sections de l'appli mises à jour** : Candidatures (statut envoyé + date), Aujourd'hui > Envoyées, À faire > Envois manuels (avec raison), notification de bilan.

**Mises à jour JobBot pendant la passe** : `update({sent:n})` après CHAQUE envoi confirmé ; Sheet : `envoyé` + Date envoi tout de suite.

**Fin** : chaque dossier réservé est `envoyé` ou `envoi manuel` avec raison. Nombre envoyé appli = Sheet.

**Échec** : heartbeat `failed` ; les réservations non utilisées sont libérées.

## Méthode éprouvée (3 mois d'usage)
- Soumission par navigateur par défaut ; courriel seulement si l'annonce le demande. Un contact direct n'est pas une candidature et ne compte pas dans le quota.
- Revérifier que l'offre est ouverte juste avant de soumettre ; fermée = libérée avec raison, jamais comptée, remplacement cherché si le quota le demande.
- Après un échec incertain, vérifier d'abord si la candidature est déjà reçue (compte candidat, courriel de confirmation) pour ne pas postuler deux fois. Noter le numéro de confirmation dans Notes.
- Lettre jointe seulement s'il y a un champ lettre ou si elle est demandée ; jamais collée dans un champ sans rapport.
- CV toujours en PDF. Vérifier le fichier joint : bonne personne, bon domaine, bonne langue, une page.
- Un même identifiant peut couvrir tous les portails d'un même fournisseur (ex. Workday) ; conserver la variante par site uniquement au coffre sécurisé de Muse. En cas de doute sur le périmètre du compte ou l’accord de réinitialisation, suspendre cette opération.
- Pour les confirmations personnelles, y compris par courriel ou SMS, laisser la personne intervenir et indiquer la raison du blocage.
- Pour un CAPTCHA, laisser la personne effectuer la vérification normale de la page. En cas de blocage, passer en manuel avec la raison.
- Avant un courriel : vérifier le compte actif ; après : vérifier dans les messages envoyés du bon compte. Jamais répondre à une adresse no-reply : écrire au recruteur.
- Question abandonnée par la personne : ne jamais la reposer ; les candidatures liées restent bloquées (envoi manuel ou abandon), jamais traitées comme répondues.

- Garder toute variante de mot de passe uniquement au coffre de Muse. Ne jamais la mettre dans Notes, le Sheet ou l’application.
- Utiliser le parcours normal pour les CAPTCHA, sans service payant ni contournement. En cas de blocage, laisser la main à la personne.
- Si un formulaire demande si une IA a été utilisée, répondre honnêtement ou laisser la personne répondre.
- Exiger un accord par candidature et vérifier l’accord actif pour la catégorie et le site avant de créer un compte.
