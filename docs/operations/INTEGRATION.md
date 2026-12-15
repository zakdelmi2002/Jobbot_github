# Activer les contrôles dans une installation de test

La version en révision ne change aucune tâche Muse existante. Garder les envois en pause pendant la migration. Les essais locaux utilisent Node 24, SQLite et Chromium. La version publique fournit une configuration d’exemple sans secrets.

1. Pour une base vide, appliquer une seule fois `schema-generic.sql`. Sur une base existante, faire une sauvegarde et vérifier la présence des tables des passes et du schéma ATS. Ne pas y appliquer le schéma initial.
2. Appliquer `schema-operations.sql` sur la copie de test. La migration est additive, y compris pour les rencontres déjà attestées. Vérifier `operations_revision = verified-queue-v1` dans `GET /api/status`. L’ancien mode de compatibilité ne protège pas la file. Ne pas reprendre les envois tant que le nouveau mode n’est pas actif.
3. Configurer les domaines, pays, quotas de recherche et volumes. Donner une règle de lieu pour chaque pays. La migration laisse les postes non vérifiés hors du décompte. Aucun rendez-vous passé ne devient une présence par déduction.
4. Raccorder les tâches réelles à `runPass` dans `scripts/muse-passes.mjs`. Une tâche de lecture doit fournir à chaque contrôle de `VERIFICATION.md` un résultat avec `ok` et une preuve textuelle `evidence`, sinon le contrôle échoue. N’inscrire aucune donnée personnelle dans les motifs. `dailyChecklist(settings)` et la santé utilisent le même registre. Un horaire confirmé sans signal est signalé en retard après le délai de grâce. Tester le changement d’heure avec `changePassTime`, relire le calendrier et vérifier `confirmed` avant toute reprise.
5. Tester les deux lectures, la recherche et un envoi simulé sans transmission. Comparer les totaux avec le tableau complet et examiner les lignes ambiguës une à une. En cas de problème, suspendre les tâches, restaurer le Worker précédent et conserver la sauvegarde. Faire relire les différences avant de reprendre.

## Réglages et recherche

`POST /api/settings` accepte `queue_limit` de 1 à 30 indépendamment du volume quotidien, `retry_policy` avec `attempts` et `days`, `followup_days`, `review_passes` et `search_profile` avec les champs texte non confidentiels `salary`, `modes`, `exclusions` et `chance`. Conserver les secrets hors du profil. Les passes optionnelles sont validation, contacts et ats. La liste vide les masque. En mode géré elles sont intégrées aux autres tâches.

`locations` contient une règle par pays. L’interface permet aussi de modifier une règle avec `location`. Les champs sont `country`, `scope` (any, cities ou major_metros), `cities`, `periphery_ok`, `radius_km`, `remote_ok` et `min_population` (700000 par défaut). Muse vérifie la commune et son aire dans la table officielle du pays et fournit la preuve. L’application ne télécharge pas les répertoires géographiques.

Avant la recherche, renouveler les vérifications périmées des dossiers en file. Pendant la passe, ouvrir l’offre et vérifier l’accès au formulaire. Envoyer une preuve à `POST /api/search/check` et lire `included`. Exemple fictif à remplacer par les faits observés.

```json
{"application_id":7,"stage":"search","verified_url":"https://example.invalid/job/7","open":true,"form":true,"account":true,"quota_ok":true,"duplicate":false,"place":{"country":"France","city":"Villeurbanne","metro":"Lyon","core":false,"population":1000000,"distance_km":5,"source":"INSEE-AAV2020"}}
```

Pour les autres pays pris en charge, les codes de source sont `StatCan-CMA` et `OMB-MSA`. Pour un poste à distance, indiquer `place.remote`. L’application ne peut pas observer le site à la place de Muse. Une offre inaccessible reste hors file. Le plafond limite le décompte même en cas de vérifications simultanées.

Avant réservation, refaire le contrôle avec `stage=send` puis appeler `GET /api/apply/next?application_id=7` dans les cinq minutes. Avant toute transmission, appeler `verifyBeforeSend` avec une nouvelle inspection et vérifier la carte native de la même action. Pour un nouvel essai, confirmer `receipt_checked=true`, `already_received=false` et `same_action_approved=true`. À la moindre incertitude, arrêter et signaler le cas. Le statut `failed` exige `technical=true` et une raison. Le statut `manual` couvre l’attente d’une personne, le refus et l’expiration. Le statut `submitted` exige la confirmation du site.

## Rapports et concordance

Les rapports de chaque domaine comportent `track` et des compteurs cumulés du jour. Signaler les écarts avec `shortfall_reason`. Ne terminer la passe qu’après tous les domaines. Le total retient le maximum entre le cumul global et la somme des maxima par domaine. Après une correction justifiée, contrôler le compteur journalier séparément des statuts historiques.

Parcourir `/api/applications` et `/api/interviews` avec `readPages`. Ne jamais considérer une réponse interrompue comme un tableau complet. Sur `POST /api/applications/reconcile`, fournir tous les onglets avec `complete=true` avec `headers` par domaine et les lignes `{track,line,cells,offer_url}` selon [les en-têtes de chaque onglet](SHEET.md). Le rapprochement est en lecture seule. Ne pas remplacer les données à partir des seuls totaux. Les réponses confirmées peuvent être enregistrées par Muse sur `POST /api/applications/response` avec `application_id`, `expected_updated_at`, `evidence_verified=true`, `status` (refusé ou entretien) et `interview_at` en secondes Unix si connu. Relire en cas de conflit 409, puis vérifier les colonnes Statut et Réponse avant toute écriture autorisée. Si Réponse est absente, ne pas écrire à sa place. La personne confirme sa présence dans Entrevues passées. Le compteur suit la période de postulation du dossier et le domaine sélectionné. Plusieurs rencontres datées et confirmées sur un même dossier comptent séparément.
