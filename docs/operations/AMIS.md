# Amis — vérifications avant publication

Chaque installation est réservée à un seul propriétaire. L’écran Amis est dans l’en-tête. Les permissions sont définies séparément pour chaque ami et chaque domaine. Un ami ajouté ne voit rien tant que la personne n’a pas choisi de partager. Les noms saisis sont des surnoms locaux. Le destinataire du lien doit le coller dans sa propre application. Le lien contient un secret après le signe #. Ne pas le publier.

## Installation de test

1. Utiliser deux installations distinctes sur leurs adresses HTTPS de la forme `https://nom.compte.workers.dev`. Les domaines personnalisés ne sont pas activés. La clé secrète de 32 octets `GOOGLE_TOKEN_ENCRYPTION_KEY` et `GOOGLE_CLIENT_ID` doivent être présents sur chacune. Les jetons d’amitié sont chiffrés avec un contexte propre à la relation.
2. Pour une base déjà installée, sauvegarder la base et appliquer uniquement `schema-amis.sql` sur une copie. Les trois tables sont aussi dans `schema-generic.sql` pour les nouvelles installations. Pour les copies manuelles, inclure `src/friends.js` et `src/friends-ui.js` avec les autres modules.
3. Conserver `compatibility_flags = ["nodejs_compat"]` dans wrangler.toml comme dans le guide. La comparaison en temps constant des empreintes utilise `timingSafeEqual` de `node:crypto`. Vérifier le chargement du Worker avec Wrangler avant publication.
4. Seuls `GET /api/share` et `POST /api/friends/accept` ont besoin d’être joignables entre installations sans connexion interactive. Faire vérifier la configuration Cloudflare Access par Claude sur les installations de test. Une exception de chemin Access peut aussi couvrir les sous-chemins. Le Worker réserve donc les échanges aux deux chemins exacts et contrôle lui-même la méthode et le jeton ou l’invitation. Ne jamais journaliser les en-têtes, liens ou corps.
5. Vérifier sans session que `GET /api/share/x`, `POST /api/friends/accept/x` et `GET /api/friends` renvoient 401 ou 403 au niveau du Worker, même sans protection en amont. Le test automatique vérifie également les variantes de méthode et la barre oblique finale.
6. Vérifier sans session que les routes de gestion ne sont pas accessibles et que la lecture sans jeton échoue. Tester ensuite une invitation dans les deux sens et le retrait. Une redirection vers une page de connexion sur les deux routes d’échange empêche le partage. Ne pas élargir les exceptions.

## Limites à prendre en compte

- Lecture de la période active uniquement, par nom exact du domaine. Toute modification de la liste des domaines réinitialise les autorisations pour éviter une transmission lors d’un changement d’affectation.
- Les totaux portent sur la période entière. Les détails sont limités aux 50 candidatures les plus récentes par domaine. Les seules colonnes descriptives sont l’entreprise, le poste et le statut normalisé. Éviter toute information personnelle dans les noms de domaine, d’entreprise et de poste.
- Au plus trois échanges simultanés par ouverture de la liste, avec conservation de l’ordre des cartes. Un seul rafraîchissement par ami en 15 minutes, sauf invalidation explicite lors d’un changement de permission. Limite de douze consultations par minute et par jeton. Pas de collecte en arrière-plan.
- Le retrait bloque immédiatement le jeton local. Si l’autre installation est joignable, elle supprime aussi les accès et le cache. Hors ligne, une copie déjà affichée ne peut pas être rappelée. La notification est réessayée à la prochaine ouverture d’Amis. Une lecture refusée (401) coupe également la relation. Si la clé de chiffrement est perdue, rétablir les liens depuis les deux installations.
- Le lien est valable sept jours et à usage unique. Un échange interrompu après consommation nécessite une nouvelle invitation. Supprimer les entrées incomplètes.
- Si le déploiement est annulé, retirer les exceptions pour ces deux chemins avant de rétablir la version antérieure. Conserver les tables pour éviter une perte de données.

Tests locaux avec `node --test test-amis.mjs`. Les essais entre installations Cloudflare réelles restent à faire.
