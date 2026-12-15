# Comparer les propositions de l’IA de Cloudflare

## Ce qui a été vérifié

Le banc de la proposition nº 32 est séparé du code d’installation. Il contient 30 extraits anonymisés et 30 références relues par Muse. La simulation a exercé trois modèles, trois fois par offre, soit 270 réponses simulées. La vérification des accès au compte d’essai a échoué. Aucune mesure comparative réelle de qualité, de délai ou de consommation n’est disponible. Le banc et les extraits privés ne sont pas distribués ici.

Le module de préparation des CV est distinct du banc. L’IA propose des termes. Muse vérifie et le code calcule le score. Sans consentement ou sans budget autorisé, rester en traitement manuel. Aucun achat automatique.

## Vérification obligatoire par Muse

1. Retrouver chaque terme dans le mandat complet. Rejeter toute suggestion absente ou interdite par la personne.
2. Pour une compétence ou un sous-titre, retrouver le fait correspondant dans la banque privée validée et conserver sa référence. Une annonce ne prouve pas l’expérience de la personne. En cas de doute, poser la question dans « À faire ».
3. Ouvrir chaque lien avec les accès autorisés. Vérifier l’employeur, le poste et la destination réelle. Pour un document, contrôler aussi son contenu et son destinataire. Rejeter toute adresse inventée ou invérifiable. Une comparaison de chaînes ne prouve pas qu’une page est ouverte.
4. Relire le document final. En cas d’échec, suivre la procédure de reprise décrite dans [les passes](PASSES-MUSE.md). Les essais publics reproduisent les contrôles sur des données fictives.

## Pour mesurer sur un compte d’essai

Depuis la branche du banc uniquement, exécuter `node scripts/eval-workers-ai.mjs` puis `node --test test-eval-workers-ai.mjs`. Confirmer les références, les modèles accessibles et le solde gratuit. Utiliser les identifiants d’essai dans le coffre du processus et renseigner `AI_AVAILABLE_NEURONS`. Si les accès ou le quota ne suffisent pas, arrêter et noter la cause.

Après autorisation des essais réels, lancer `node scripts/eval-workers-ai.mjs --run`. Conserver les résultats dans `eval/RESULTATS.md` dans l’espace d’essai. Comparer rappel et précision, mots inventés avant filtrage, années d’expérience, langue, réponses invalides, stabilité, temps, consommation et écart de score. Examiner les cinq pires cas. Ne pas déclarer un modèle gagnant à partir d’une simulation.
