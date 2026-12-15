# JobBot — audit des scénarios oubliés du 14 décembre 2026

## Conclusion

Sur la révision `d44217a`, les 331 tests existants réussissaient. Sur 20 scénarios ajoutés, 16 échouaient initialement. Plusieurs scénarios couvrent une même cause et l’un vérifie le nouveau mécanisme de pagination. **Les 351 tests passent après correction**, sans test ignoré. Un test d’interface existant couvre aussi deux nouvelles largeurs. Les résultats concernent la branche de correction.

Le cas prioritaire touche les accords. Sur la version initiale, répondre à une question générale pouvait remettre dans la file une candidature dont la carte avait été refusée. Le test prouve une remise en file. Il ne démontre aucune transmission à un employeur.

## Résultats par parcours

| Priorité et parcours | Cas reproduit en local | Comportement de la branche |
|---|---|---|
| Haute · Accords | Une réponse commune ou liée à un dossier réactivait un refus ou une expiration. | La réponse et la relance groupée excluent ces dossiers. La personne peut demander un réessai individuel qui nécessite un nouvel accord. |
| Haute · Réception | Muse ne disposait d’aucun motif précis pour isoler un envoi sans confirmation. | Le signal `submission_uncertain` place le dossier dans les envois manuels et bloque les relances. La confirmation se fait sur preuve. |
| Haute · Historique | Une page ancienne pouvait abandonner un envoi confirmé. Un retour tardif pouvait remplacer un abandon. | Le Worker vérifie l’état au moment d’écrire et refuse le changement devenu incompatible. |
| Haute · Documents | Deux adresses du même fichier ou un lien de lettre inutilisable occupaient une place. | JobBot compare les identifiants Drive avant réservation. Les autres dossiers restent accessibles. |
| Haute · Métier | Un CV existant associé à un autre métier consommait le quota avant le refus en validation. | Une installation gérée vérifie l’association à l’entrée. |
| Haute · Horaire | Lorsque la réponse était incomplète, des cartes pouvaient être présentées sans connaître la pause. | La présentation exige un fuseau explicite, une pause désactivée et une heure confirmée. |
| Moyenne · Score du CV | Un seuil relevé pouvait rendre un dossier invisible dans les deux files, y compris après expiration d’une réservation. | Le dossier réapparaît en vérification. Après trois essais, il passe à la réécriture sans quatrième essai automatique. |
| Moyenne · Envois manuels | Les lignes « échec » étaient relancées sans apparaître dans la liste comme les lignes « echec ». | Le même filtre reconnaît les deux écritures. Le bouton de groupe compte les dossiers relançables. |
| Moyenne · Pays et capacité | Après retrait du dernier pays, une modification pouvait annoncer un plafond différent de la valeur sauvegardée. La première mesure hebdomadaire pouvait laisser la jauge à zéro. | JobBot demande un pays avant de rétablir un plafond dans la répartition et crée la jauge si elle manque. |
| Moyenne · Petit écran | À 320 px, le titre, des boutons et le tableau par pays débordaient. | Les textes se répartissent sur plusieurs lignes. Les contrôles passent à 320, 360, 412 et 1 280 px. |

Les contrôles déjà concluants sur la version initiale couvrent le double clic sur **Envoyé**, le passage à l’heure d’été et à l’heure d’hiver à Toronto, les pauses indépendantes de deux installations et l’horaire déplacé sans confirmation.

## Vérifications reproductibles

- Dans une copie isolée, utiliser Node 24, `npm ci`, Chromium et `npm test`. Pour cibler les nouveaux cas, lancer `node --test test-audit-parcours.mjs`. Les tests utilisent des données fictives et des adaptateurs simulés. La comparaison initiale utilise le même fichier de tests ajouté à la révision de départ.
- Le test Chromium `test-verification.mjs` vérifie les largeurs et les interactions. L’essai de partage entre deux installations utilise des comptes simulés.
- Wrangler 4.173.1 a compilé `src/worker.js` sans publication. Avec Miniflare, 74 instructions du schéma générique et 10 requêtes locales ont vérifié les réservations, la réception incertaine, la confirmation manuelle, les relances et la file ATS. Les 28 fichiers du paquet d’installation correspondent aux sources attendues.
- La vérification des longues files couvre 131 dossiers mixtes et 601 dossiers pour le curseur. Une lecture ATS peut fournir `next_after` même avec zéro résultat. La réservation s’arrête avec `check_document_backlog` après douze lots de 32 sans résultat exploitable. Ces bornes limitent les requêtes D1 par appel. Muse doit traiter le signal et reprendre la vérification.

## Ce qui reste à valider sur une instance de test

1. Tester l’accès direct à Google sur un téléphone et une nouvelle installation protégée par Cloudflare Access. Vérifier aussi le compte refusé et la session expirée.
2. Vérifier que Muse utilise le protocole mis à jour. Avec un formulaire fictif, tester cartes groupées et séparées, refus, expiration et perte de la confirmation. Le Worker peut bloquer une réception incertaine uniquement si Muse réussit à lui signaler cet état. Une interruption totale avant ce signal reste un risque de doublon. Vérifier le portail avant toute reprise.
3. Vérifier les droits et le contenu des deux fichiers sur un Drive de test. Deux identifiants distincts ne garantissent ni des contenus différents ni un accès valide. Relire le calendrier de Muse après un déplacement, puis rétablir l’heure. Contrôler le modèle Workers AI dans les limites disponibles, avec un profil fictif.
4. Sur une copie autorisée, examiner les anciennes lignes déjà en file, les motifs de refus historiques et les compteurs du tableau. Les corrections ne réparent pas rétroactivement les données. Aucune candidature ni création de compte réelle n’a servi à ces essais.

## Méthode

Comparer le besoin au résultat visible, au stockage et à l’action suivante. Varier l’ordre des actions, les seuils, le nombre de dossiers et les données absentes. Ajouter les cas reproductibles à la [liste de vérification](VERIFICATION.md).

Références de méthode — [NASA, validation des exigences, annexe C](https://www.nasa.gov/wp-content/uploads/2018/09/nasa_systems_engineering_handbook_0.pdf), [ISTQB, techniques de test, chapitre 4](https://istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf) et [W3C, prévention des erreurs sur les données](https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data). Les limites techniques sont décrites dans la [documentation D1](https://developers.cloudflare.com/d1/platform/limits/).
