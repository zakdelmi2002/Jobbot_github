# Étape CV et ATS (dans la passe Recherche, finie au besoin dans la passe Envoi)

**Entrées** : `GET /api/ats/queue?after=0` (tranches de 50), profil CV (`profile_facts`, `negative_profile`), budget IA du jour (`/api/ats/usage`).

**Étapes** (`prepareCv`)
1. `suggest` : l'IA Cloudflare propose des modifications contrôlées.
2. Muse supervise : seulement des faits vrais, rien de la liste négative. Une invention est rejetée et renvoyée, 3 renvois maximum par dossier.
3. Question oui/non à la personne si un terme n'est pas prouvé ; incertain → À faire (`waiting`). Une question ouverte bloque la génération finale.
4. `render` : vrai PDF d'une page, texte extrait et comparé, liens ouverts, lettre vérifiée.
5. Score ATS ≥ 70 (réglable). Sinon jusqu'à 3 CV honnêtes, puis `réécriture muse` (terminal pour l'automatique).
6. Lettre seulement si le score est ≥ 70.

**Limites par jour et installation** : 60 appels IA, 30 renvois, 40 questions, 6 questions par dossier, 90 % du solde gratuit annoncé.

**Sections de l'appli mises à jour** : sur la ligne de l'offre, CV créé, lettre créée, score ATS ; Aujourd'hui > Lettres, Validées, Bloquées ; À faire > Questions.

**Mises à jour JobBot** : `update({letters,validated,blocked:{ats_lt70,caveat,waiting_cv}})` à chaque changement.

**Fin** : chaque dossier du jour est `ready`, `waiting` (question posée) ou `rewrite`. Aucun dossier sans statut.

## Méthode éprouvée
- Modifications minimales et ciblées : ajouter seulement les mots-clés vrais qui manquent, ne pas réécrire le CV. Un modèle canonique par domaine et par langue, une page.
- Style propre à la personne (note de style de l'onboarding) : titres d'expérience exacts, mots interdits, moyenne (GPA) oui ou non, inscription professionnelle affichée ou non.
- PDF rendu vérifié avant envoi : une page, texte extractible, coordonnées présentes, aucun mot interdit, aucun fait hors banque de faits.
- Langue du CV et de la lettre = langue de l'offre, sauf règle contraire de la personne.
- Écriture humaine : phrases naturelles, voix de la personne, aucun marqueur de texte généré, aucun détail inventé sur les anciens employeurs.
