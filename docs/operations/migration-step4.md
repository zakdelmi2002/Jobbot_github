# Recette de migration — brouillon
- Ne jamais lancer sur la base réelle, ni déployer depuis cette branche.
- Préparer une copie SQLite privée, hors dépôt, et une clé de 32 octets dans un fichier privé hors dépôt. Les copies et sauvegardes restent sensibles.
- Fournir GOOGLE_CLIENT_ID dans l'environnement privé, puis lancer : node --experimental-sqlite scripts/migrate-existing.mjs --offline-copy /chemin/copie.sqlite --key-file /chemin/cle-privee.
- Le rapport JSON contient les comptes, la préservation des réglages et le contrôle ATS, jamais les jetons, CV ou valeurs de réglage.
- Toute divergence, moins de 50 scores vérifiables ou clé incorrecte empêche la validation. Le script annule ses écritures.
- Tests : node --experimental-sqlite --test test-step4-migration.mjs test-step4-integration.mjs.
- La clé VAPID publique de l'instance est conservée ; la clé privée et les autres secrets existants restent hors Git. wrangler.toml est privé, exclu de l'export générique.
- Recette de staging et éventuel déploiement uniquement après revue et autorisation explicite du propriétaire.
