# Passe Lecture des messages (`read_midnight`, `read_noon`)

**Déclencheur** : heures `pass_read_midnight_time` (00:00) et `pass_read_noon_time` (12:00), confirmées dans le calendrier Muse.

**Entrées** : `GET /api/voice` (messages et demandes, dont type `schedule`), `GET /api/needs` (questions À faire), `GET /api/pending-actions`, `GET /api/passes/health`.

**Étapes**
1. `runPass(api,'read_midnight'|'read_noon',work,verify)`.
2. Lire tous les messages non traités. Répondre le jour même. Une demande de changement d'heure : appliquer au vrai calendrier, relire, confirmer (`syncPassSchedule`).
3. Reprendre les réponses de la personne dans À faire : relancer les dossiers liés (`resume`).
4. Vérification complète de l'appli : chaque onglet, chaque bouton et réglage, version mobile. Liste dans `VERIFICATION.md`.
5. Corriger ce qui est permis, sinon signaler en une phrase.

**C'est une passe de revue totale** : elle parcourt toutes les sections du tableau de DAILY-CHECKLIST.md, compare chaque nombre au Sheet, corrige ce qu'une passe de sujet a oublié et note ce qu'elle a corrigé.

**Mises à jour JobBot pendant la passe** : `update({updates:{messages:n,questions:m}})` après chaque lot traité.

**Fin** : tous les messages ont une réponse ou un accusé ; vérification complète faite ; `verify()` vrai.

**Échec** : heartbeat `failed` avec la partie non vérifiée (ex. blocage Access).
