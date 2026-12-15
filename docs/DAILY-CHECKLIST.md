# Checklist quotidienne de Muse

Muse la parcourt à la fin de chaque passe et à la passe de 00:00 pour la veille. Une ligne n'est cochée qu'avec sa preuve. Heures par défaut ; les vraies heures sont celles confirmées dans `GET /api/passes/schedule`.

| Heure | Passe (`id`) | Fiche | Preuve exigée pour cocher |
|---|---|---|---|
| 00:00 | Lecture (`read_midnight`) | passes/lecture.md | `updates.messages/questions` envoyés ; vérification complète faite ; état « faite ✓ » dans `/api/passes/health` |
| 05:41 | Recherche + dossiers (`search`) | passes/recherche.md, passes/cv-ats.md | `found` = lignes ajoutées au Sheet aujourd'hui ; chaque dossier a un statut ; `letters`/`validated` envoyés |
| 09:00 | Courriels matin (`sweep_morning`) | passes/courriels.md | aucun courriel non classé ; `updates.responses/refusals/interviews/contacts` envoyés |
| 10:00 | Envoi (`send`) | passes/envoi.md | `sent` appli = lignes `envoyé` datées d'aujourd'hui dans le Sheet ; chaque non-envoi a une raison |
| 12:00 | Lecture (`read_noon`) | passes/lecture.md | comme 00:00 |
| 17:00 | Courriels soir (`sweep_evening`) | passes/courriels.md | comme 09:00 ; relances dues préparées |
| Samedi 09:00 | Bilan semaine (dans `sweep_morning`) | PASSES-MUSE.md « Bilan du samedi » | `POST /api/muse/usage` des 7 jours |

## Comptes et mots de passe (passe Envoi, et dès qu'un site l'exige)

Si la personne a donné l'autorisation à l'onboarding (relire la note privée AVANT chaque passe Envoi ; ne jamais la redemander) :
- [ ] Vérifier les accords actifs par catégorie et les exclusions du site dans le journal privé. Créer uniquement les comptes couverts. Garder les mots de passe au coffre.
- [ ] Réinitialiser seulement les comptes de recrutement gérés, identifiés et autorisés. Respecter immédiatement toute révocation. Laisser la personne effectuer les confirmations exigées par le site.
- Sans autorisation : demande dans À faire (`account_create`), rien n'est créé.

## Quelle passe met à jour quelle section de l'appli

Deux sortes de passes :
- **Passes de sujet** : chacune met à jour SES sections, au moment où l'information change, pas à la fin.
- **Passes de revue totale** (Lecture 00:00 et 12:00) : contrôlent toutes les sections, rattrapent ce qu'une passe de sujet a manqué, et vérifient le mobile.

| Section de l'appli | Recherche | CV/ATS | Envoi | Courriels | Revue 00/12 |
|---|---|---|---|---|---|
| Accueil > Aujourd'hui : Trouvées | **met à jour** | | | | contrôle |
| Accueil > Aujourd'hui : Lettres, Validées, Bloquées | | **met à jour** | finit | | contrôle |
| Accueil > Aujourd'hui : Envoyées | | | **met à jour** après chaque envoi confirmé | | contrôle |
| Accueil > Offres (nouvelles offres, CV créé, lettre créée, mandat) | **crée la ligne** | **ajoute CV + lettre + score** | | | contrôle |
| Accueil > Candidatures (statut envoyé, date) | | | **met à jour** | | contrôle |
| Accueil > Candidatures (statut refus / entrevue) | | | | **met à jour** | contrôle |
| Accueil > Entrevues à venir + préparation + brouillon de réponse | | | | **met à jour** | contrôle |
| Accueil > Aujourd'hui : réponses, refus, entrevues, contacts, relances | | | | **met à jour** | contrôle |
| À faire > Questions (oui / non, incertain) | pose | **pose** | | pose | relance + reprend les réponses |
| À faire > Envois manuels (avec raison) | | | **ajoute** | | contrôle |
| Boîte de réception > Messages | | | | | **répond** |
| Boîte de réception > Notifications (courtes) | si blocage | si blocage | bilan | entrevue, refus | si problème |
| Analyses (entonnoir, par mois, ATS) | | | | | contrôle les chiffres |
| Réglages > Passes (heures demandées / appliquées) | | | | | **applique + confirme** |
| Réglages > Pays et volume, domaines | | | | | contrôle |
| Sheet (mêmes infos que l'appli) | ligne | CV, lettre, score | envoyé + date | Réponse, Contacts reçus | appli = Sheet |

## Contrôle de fin de journée (passe de 00:00, sur la veille)

- [ ] Toutes les passes de la veille sont « faite ✓ » (sinon : raison notée)
- [ ] Trouvées, Lettres, Validées, Envoyées : appli = Sheet (relus, pas de mémoire)
- [ ] Postes comptés = postes ouverts et envoyables seulement
- [ ] Aucune question À faire de plus de 24 h sans relance
- [ ] Heures demandées = heures appliquées (`pending` faux partout)
- [ ] Budget IA du jour transmis (`POST /api/ats/usage`)

Règles communes : passes/regles-permanentes.md.
