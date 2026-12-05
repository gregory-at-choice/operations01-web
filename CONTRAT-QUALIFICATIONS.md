# Contrat — Lecture des justificatifs (`choice-qualifications.json`)

Le rapprochement bancaire (Finances → Rapprochement) ne s'appuie pas sur le nom des fichiers ni sur une
extraction approximative : il s'appuie sur la **lecture vérifiée de chaque justificatif**. Cette
lecture est produite hors de l'app (par l'assistant, sur le Mac mini ou en session), déposée dans un
seul fichier du Drive, puis recopiée par le script banque dans `operations01-banque.json`, que l'app
lit. Ce document décrit ce fichier. Il ne contient aucune donnée : le fichier, lui, ne doit jamais
quitter le Drive de Grégory (ce dépôt est public).

## 1. Où, qui, quand

| | |
|---|---|
| Nom | `choice-qualifications.json` |
| Emplacement | n'importe où sur le Drive du compte du script banque ; rangé dans `soft/src-json` |
| Propriétaire | le compte du script banque (un fichier partagé par un tiers est ignoré) |
| Lu par | `appsscript-banque.gs` v11 et suivantes, à chaque passage (toutes les heures) |
| Effet | recopié dans `operations01-banque.json` : `qualifs`, `fx`, `cartesPerso`, `titulaires`, `qualifsLe`, `qualifsMarque` |

S'il existe plusieurs fichiers de ce nom, le plus récent gagne. Pour le mettre à jour : remplacer le
contenu du fichier existant, ou en déposer un nouveau. L'app affiche les nouvelles lectures après le
passage suivant du script (bouton « Actualiser » dans Finances → Rapprochement).

## 2. Forme

```json
{
  "version": 1,
  "genereLe": "AAAA-MM-JJTHH:MM:SSZ",
  "source": "texte libre",
  "cartesPerso": ["1234"],
  "titulaires": { "societe": ["NOM DE LA SOCIETE"], "dirigeant": ["NOM DU DIRIGEANT"], "autres": ["PRENOM D'UN PROCHE"] },
  "fx": { "source": "texte libre", "taux": { "USD": { "AAAA-MM-JJ": 1.0834 } } },
  "qualifs": { "<clé>": { …lecture… } }
}
```

- `cartesPerso` : quatre derniers chiffres des cartes **personnelles** connues. Une pièce payée avec
  l'une d'elles est une dépense payée personnellement, sans doute possible.
- `titulaires` : motifs (expressions régulières, sans tenir compte de la casse) qui disent à qui une
  pièce est adressée. `societe` : la pièce est au nom de la société ; `dirigeant` : au nom de son
  dirigeant ; `autres` : noms qui, même accompagnés de celui du dirigeant, désignent quelqu'un d'autre.
  Toute pièce adressée à un autre nom est « au nom d'un tiers » et n'est pas rapprochée. Ces noms ne
  figurent que dans ce fichier, jamais dans le code de l'app.
- `fx.taux` : taux de référence de l'euro publiés par la BCE, **en unités de devise pour 1 €**, un par
  jour ouvré et par devise. Pour convertir un montant du jour J, l'app prend le taux de J, à défaut le
  dernier publié dans les dix jours précédents ; sans taux, elle ne convertit pas et le dit. Toute
  devise rencontrée sur une pièce doit y figurer pour toute la période couverte.
- `qualifs` : une entrée par justificatif. La **clé** est :
  - l'identifiant Drive du fichier, pour une pièce présente sur le Drive ;
  - `mail:<identifiant Gmail du message>`, pour un reçu qui n'existe que dans le corps d'un mail (pas
    de pièce jointe). Le script en fait alors un PDF dans `Justificatifs/Reçus mails`, et l'app
    retrouve la lecture par l'identifiant du message.

## 3. Une lecture

| Champ | Valeurs | Sens |
|---|---|---|
| `nature` | `facture`, `recu`, `ticket_cb`, `avoir`, `releve`, `devis`, `bon_commande`, `contrat`, `bulletin_paie`, `fiscal_social`, `autre` | ce qu'est le document |
| `justificatif` | `true` / `false` | `true` seulement si le document prouve un achat ou une vente : émetteur, date et montant lisibles. Un devis, un bon de commande, une confirmation sans montant, une annonce de remboursement à venir : `false` |
| `sens` | `achat`, `vente`, `null` | `vente` pour les factures émises par la société |
| `emetteur`, `destinataire` | texte ou `null` | tels qu'imprimés. Le destinataire décide si la pièce est au nom de la société, du dirigeant ou d'un tiers |
| `numero` | texte ou `null` | numéro de facture, de reçu, de transaction. Comparé sans espaces ni ponctuation (`F-2026 00 42` = `F20260042`) |
| `references` | liste de textes | numéros d'autres documents du **même achat** que la pièce cite : l'avoir que constate un reçu de remboursement, la facture que solde un reçu. Deux pièces de même date et de même montant dont l'une cite le numéro de l'autre sont réunies en un seul achat (les deux sont gardées). Jamais le numéro d'une facture récapitulative, que toutes ses lignes partagent |
| `date` | `AAAA-MM-JJ` ou `null` | date de l'achat : celle de la pièce (pour un ticket de carte, date du paiement). Jamais la date d'édition d'un duplicata |
| `exercice` | année (nombre) | seulement quand la pièce est le **paiement, cette année, d'une facture d'un exercice clos** (numéro de facture d'une année antérieure) : la dépense a pu entrer dans le compte courant d'associé de cet exercice, l'app ne la propose alors qu'« à vérifier » |
| `heure` | `HH:MM` ou `null` | sert à distinguer deux achats identiques le même jour |
| `devise` | code ISO (`EUR`, `USD`, `SGD`, `ZAR`…) | devise du total |
| `ttc`, `ht`, `tva` | nombres ou `null` | jamais calculés ni devinés : `null` si la mention manque. `ttc` est le montant réellement réglé (après points, miles, avoirs) |
| `taux_tva` | liste de nombres | taux imprimés |
| `pourboire` | nombre ou `null` | s'il est imprimé |
| `pays` | code ISO ou `null` | pays de l'émetteur |
| `paiement` | `carte`, `especes`, `virement`, `prelevement`, `cheque`, `autre`, `inconnu` | moyen imprimé sur la pièce |
| `carte4`, `carte_type` | texte ou `null` | quatre derniers chiffres et réseau, s'ils sont imprimés |
| `objet`, `periode` | texte | ce qui a été acheté, période couverte |
| `autres_totaux` | liste de `{ libelle, montant, devise }` | autres montants imprimés qu'une banque peut débiter : acompte, solde, total converti par le terminal, part réglée par carte |
| `pieces` | liste | quand un même fichier contient plusieurs achats (plusieurs tickets numérisés ensemble, **facture récapitulative** dont chaque ligne est un achat fait à sa date) : un élément par achat supplémentaire, avec `nature`, `date`, `heure`, `ttc`, `ht`, `tva`, `devise`, `carte4`, `carte_type`, `paiement`, `numero`, `objet`, `remarque`. La lecture principale décrit alors le premier achat (son numéro de document, sa date, son montant), jamais le total de la facture : la somme des pièces du fichier est le total imprimé |
| `confiance` | `haute`, `moyenne`, `basse` | qualité de la lecture |
| `lecture` | `texte`, `scan`, `mail` | PDF textuel, image numérisée, corps de mail. Deux numéros différents lus dans du texte ne sont jamais pris pour une erreur de lecture |
| `remarque` | texte | toute réserve utile à l'utilisateur (240 caractères gardés) |
| `sha` | texte | empreinte du contenu : deux fichiers de même empreinte sont le même fichier |
| `mail` | `{ de, sujet, date }` | pour une clé `mail:` |
| `depot` | `false` | pour une clé `mail:` dont la pièce existe déjà sur le Drive : le script n'en fait pas de PDF |

Règles de lecture, sans exception :

1. **Rien n'est déduit.** Un montant, une date, un numéro, une carte ne sont renseignés que s'ils sont
   imprimés. Dans le doute, `null` et une `remarque`.
2. **Une lecture par document, relue une seconde fois** de façon indépendante ; tout désaccord est
   tranché en rouvrant la pièce. `confiance: "basse"` si un doute demeure.
3. **Un document qui n'est pas une pièce comptable est dit tel** (`justificatif: false`) : il n'entre
   ni dans les doublons, ni dans le rapprochement.
4. **Une pièce = un achat.** Une facture récapitulative (ou son duplicata, édité des semaines plus
   tard) qui reprend plusieurs achats faits à des dates différentes se lit ligne par ligne (`pieces`),
   chaque ligne avec son numéro de document, sa date et son montant. Le reçu arrivé par mail le jour
   de l'achat et la ligne de la facture portent alors le même numéro : ils ne font qu'un achat, et
   rien n'est compté deux fois — ni au rapprochement, ni en compte courant d'associé.
5. **Un avoir n'est jamais réuni à un achat.** Tout document qui constate un remboursement se lit
   `nature: "avoir"` ; s'il y en a deux pour le même remboursement (l'avoir et son reçu), l'un cite
   l'autre dans `references`.

## 4. Ce que l'app en fait

Le moteur (`rapprochement.js`, sans réseau, testable seul) reçoit les opérations des relevés, les
lectures, les taux et les écritures. Il rend, sans rien écrire :

- les **doublons** : même fichier, même pièce reçue ou numérisée deux fois, pièces d'un même achat ;
- les **rapprochements certains** : montant identique au centime dans la devise du paiement, date
  concordante, et aucune autre pièce ni opération pour prétendre au même lien ;
- les **propositions** (un doute subsiste) et les pièces dont l'opération est déjà prise ;
- les **dépenses payées personnellement** (carte personnelle, espèces, aucun débit sur les comptes),
  converties au cours BCE du jour du paiement quand elles sont en devise ;
- les **pièces jointes qui ne correspondent pas** à leur transaction, et les **dépenses saisies deux
  fois** (une écriture saisie à la main et la même opération importée du relevé).

Un fichier qui contient plusieurs pièces est suivi pièce par pièce : l'écriture qui en justifie une
(champ `bankPieceIds`) laisse les autres à traiter, et le fichier n'est proposé au rangement que si
chacune de ses pièces a son double dans un fichier gardé.

Rien n'est appliqué sans un clic : ni lien, ni fusion, ni écriture en compte courant d'associé, ni
rangement de fichier.

## 5. Tenir le fichier à jour

Un justificatif nouveau (déposé sur le Drive ou reçu par mail) apparaît dans l'app comme « pièce
récente pas encore lue » tant qu'il n'a pas d'entrée. Pour l'ajouter : lire la pièce selon le
tableau ci-dessus, ajouter l'entrée, compléter `fx.taux` jusqu'à la date du jour pour les devises
utilisées, mettre `genereLe` à jour, remplacer le fichier. Les entrées existantes ne sont jamais
réécrites sans avoir rouvert la pièce.
