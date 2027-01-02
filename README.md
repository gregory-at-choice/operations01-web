# choice — web app (PWA) de pilotage : projets, tâches, temps, finances, courrier. (Anciennement Operations01 ; les fichiers Drive et les scripts gardent ce nom.)

Version web installable d'Operations01. Application **web** autonome : les données sont
stockées **localement dans le navigateur** (fonctionne hors ligne, aucune installation de
serveur). C'est un point de départ ; les autres modules (Finances, Dashboard…) suivront.

## Vue d'ensemble : comment tout tient ensemble

Quatre couches. Les scripts Apps Script n'en sont qu'une ; le cœur du montage, c'est le couple
**Drive (données)** + **GitHub Pages (code)**.

```
  iPhone / Mac / navigateur            Google Drive (soft/src-json)              Comptes Google
  ┌─────────────────────────┐          ┌────────────────────────────┐            ┌──────────────────────┐
  │ app choice (PWA)        │ lit/écrit│ operations01-data.json     │ lisent /   │ Apps Script, par     │
  │ cache local (hors ligne)│ ◄──────► │ -evenements / -assistant   │ écrivent   │ compte : relais,     │
  │ fusion entre appareils  │ drive.file│ -mails(-boîte) / -banque  │ ◄────────► │ mails ×4, correspon- │
  │ service worker (vNNN)   │          │ backups, copies « conflit »│            │ dances, banque,      │
  └───────────┬─────────────┘          └────────────────────────────┘            │ rappels              │
              │ code servi par                                                   └──────────┬───────────┘
              ▼                                                                             │ GET/POST relais
  ┌─────────────────────────┐   copie des fichiers,   ┌─────────────────────────┐  (secret) │ ◄── Gmail ──►
  │ GitHub Pages            │ ◄── commit sur main ─── │ dépôt web-choice        │           ▼
  │ dépôt operations01-web  │                         │ (branche de travail)    │ ┌──────────────────────┐
  │ branche main            │ ── .gs déployés par ──► │ app + .gs + contrats .md│ │ Mac mini (Assistants)│
  └─────────────────────────┘    clasp, ≤ 10 min      └─────────────────────────┘ │ classe, rédige,      │
                                 (Mac mini)                                       │ transcrit, applique  │
                                                                                  │ Messages / WhatsApp  │
                                                                                  └──────────────────────┘
```

1. **L'app (PWA sur GitHub Pages).** HTML, CSS, JavaScript sans serveur, servis depuis la branche
   `main` du dépôt `operations01-web` à une adresse unique pour tous les appareils. Le service
   worker met les fichiers en cache ; chaque version porte un numéro (`APP_VERSION`, `?v=NNN`,
   cache `operations01-vNNN`) pour qu'un rechargement remplace l'ancien cache.
2. **Les données (Drive, copie maîtresse).** Chaque appareil garde une copie locale dans le
   navigateur (hors ligne) ; Drive est la copie durable et partagée. Connexion par identifiant OAuth
   (`config.js`), portée `drive.file` : l'app ne voit que les fichiers qu'elle a créés (plus, si on
   l'accorde, la lecture seule du Drive pour afficher les pièces — voir « Aperçu des pièces »). Passage d'un
   appareil à l'autre : avant d'écrire, l'app relit la date du fichier distant ; si un autre appareil
   a écrit entre-temps, elle **fusionne** les deux états et conserve les deux versions en copies
   « conflit ». Sauvegarde datée quotidienne par appareil, 14 conservées (détails plus bas).
3. **Les scripts Google (Apps Script), un par compte.** Ils tournent dans tes comptes Google, pas
   dans l'app, et lisent/écrivent les mêmes fichiers JSON du Drive. Ce sont les seuls ponts vers
   Gmail (l'app n'écrit jamais dans les boîtes). Leur code vit dans le dépôt ; le Mac mini le
   déploie par `clasp` dans les dix minutes après chaque commit sur `main`
   (`CONTRAT-DEPLOIEMENT.md`). Les réglages propres à un compte restent saisis en ligne.
4. **Le Mac mini (session Assistants).** Il lit l'export du relais toutes les cinq minutes, classe
   les messages, rédige les propositions, transcrit les réunions, applique les décisions Messages et
   WhatsApp, et confirme au relais. Les contrats `.md` du dépôt (`ASSISTANT-REPONSES.md`,
   `CONTRAT-DEPLOIEMENT.md`, `CONTRAT-NYT.md`) sont sa feuille de route.

**Commit des changements.** Le développement se fait dans `web-choice` (branche de travail) ; au
déploiement, les fichiers changés sont copiés dans `operations01-web` et poussés sur `main` : deux
dépôts, deux commits. GitHub Pages publie l'app, le Mac mini publie les `.gs`.

## Contenu

| Fichier | Rôle |
|---|---|
| `index.html` | Structure de la page (le « squelette ») |
| `styles.css` | Mise en forme (code couleur de l'app, responsive, clair/sombre) |
| `app.js` | Toute la logique : données locales, navigation, missions, historique, chrono |
| `manifest.webmanifest` | Déclare l'app à Chrome (nom, icônes, mode plein écran) → rend l'app **installable** |
| `service-worker.js` | Met l'app en cache → **fonctionnement hors ligne** |
| `icons/` | Icônes de l'application |
| `apercu.js` | Aperçu d'une pièce (facture, reçu) dessiné par l'app : PDF page par page, photo, agrandissement |
| `rapprochement.js` | Moteur du rapprochement bancaire : pur calcul, sans réseau ni affichage (testable seul) |
| `rapprochement-ui.js` | Écran Finances → Rapprochement |
| `CONTRAT-QUALIFICATIONS.md` | Format du fichier de lecture des justificatifs (`choice-qualifications.json`) |

## Comment l'INSTALLER via Chrome

Une PWA doit être servie en **HTTPS** pour être installable (un simple double-clic sur le
fichier ne suffit pas). Deux façons simples :

### Option 1 — Netlify Drop (le plus rapide, sans compte technique)
1. Allez sur **https://app.netlify.com/drop**
2. **Glissez-déposez le dossier `webapp`** entier dans la page.
3. Netlify vous donne une **adresse HTTPS** (ex. `https://xxxx.netlify.app`).
4. Ouvrez cette adresse dans **Chrome** → une icône d'installation apparaît dans la barre
   d'adresse (ou menu ⋮ → **Installer Operations01**). L'app s'ajoute à votre bureau /
   écran d'accueil.

### Option 2 — GitHub Pages (puisque le code est déjà sur GitHub)
1. Sur le dépôt GitHub, **Settings → Pages**.
2. Choisissez la branche et le dossier `/webapp`, enregistrez.
3. GitHub fournit une URL `https://<compte>.github.io/<repo>/` → ouvrez-la dans Chrome et
   installez comme ci-dessus.

## Tester en local (facultatif, pour développer)
Depuis le dossier `webapp` :
```
python3 -m http.server 8000
```
Puis ouvrez `http://localhost:8000` (l'installation PWA fonctionne aussi sur `localhost`).

## Réintégrer vos données existantes (depuis l'app native)

Vos missions de l'app native (iOS/macOS) ne sont **jamais perdues** : la web app est un
logiciel séparé. Pour les **retrouver dans la web app** :

1. Dans l'**app native**, écran **Missions** → bouton **« Exporter (JSON pour la web app) »**
   → enregistrez le fichier `operations01-data.json` (Fichiers, AirDrop, Mail…).
2. Dans la **web app**, écran **Missions** → **« Importer »** → choisissez ce fichier.
3. Vos missions et leur historique apparaissent. L'import **ajoute** les données (il
   n'efface rien de ce qui est déjà présent).

Vous pouvez aussi **« Exporter »** depuis la web app à tout moment pour faire une sauvegarde.

## Activer la sauvegarde sur Google Drive

Par défaut, les données sont dans le navigateur. Pour les stocker **sur votre Google Drive**
(et les retrouver sur tout navigateur) :

1. **Hébergez l'app** (voir plus haut) pour obtenir une adresse HTTPS fixe (ex. `https://xxxx.netlify.app`).
2. Créez un **identifiant OAuth Google** :
   - Allez sur **https://console.cloud.google.com/** → créez un projet.
   - **APIs & Services → Enabled APIs** → activez **Google Drive API**.
   - **APIs & Services → Identifiants** → **Créer des identifiants → ID client OAuth** →
     type **Application Web**.
   - Dans **Origines JavaScript autorisées**, ajoutez l'adresse de votre app (ex. `https://xxxx.netlify.app`).
   - Copiez l'**ID client** (se termine par `.apps.googleusercontent.com`).
3. Ouvrez **`config.js`** et collez-le : `googleClientId: "VOTRE_ID.apps.googleusercontent.com"`.
   Re-déployez.
4. Dans l'app, en bas de la barre latérale : **« Se connecter à Google Drive »** → autorisez.
   Un fichier `operations01-data.json` est créé dans votre Drive et mis à jour automatiquement.

> À savoir : la portée demandée est **drive.file** — l'app n'accède **qu'aux fichiers qu'elle
> crée**, rien d'autre dans votre Drive. Le navigateur garde une copie locale (hors ligne) ;
> Drive est la copie durable et partagée entre navigateurs. Deux accords facultatifs, en lecture
> seule, ne sont demandés que sur un geste explicite : Gmail (« Relier Gmail ») et la lecture du
> Drive (« Autoriser l'aperçu », pour afficher les factures dans l'app).

**Où sont les fichiers.** L'app crée ses fichiers à la racine du Drive ; le script
`appsscript-mails.gs` les range ensuite dans le dossier `soft/src-json` (constante `DOSSIER_JSON`),
l'app les retrouve par leur nom quel que soit le dossier. On y trouve `operations01-data.json`
(sociétés, contacts, projets, tâches, factures, temps), `operations01-evenements.json` (messages à
traiter, décisions, demandes), `operations01-assistant.json` (classements et propositions du Mac
mini), `operations01-mails.json` (index des mails et des correspondances) et
`operations01-banque.json` (mouvements bancaires), plus les copies de sûreté :
`operations01-backup-<jour>.json` (une par jour et par appareil, 14 conservées) et
`operations01-conflit-<horodatage>[-local].json` (les deux versions avant une fusion entre
appareils, uniquement si cet appareil avait des modifications non écrites, au plus une paire par
quart d'heure, 20 conservées). Une simple relecture périodique ne crée jamais de copie « conflit ».

## « Traité » : marqué lu, classé ou supprimé dans la boîte d'origine (v163–v167, mails v6, relais v25)

Dans « À traiter », **Traité** ne se contente plus de ranger la ligne dans l'app :
- **SMS, iMessage, WhatsApp** : la conversation est marquée lue dans Messages / WhatsApp, par le Mac mini
  (contrat `ASSISTANT-REPONSES.md` §11).
- **Mail** : un dialogue « Marquer lu et classer » propose les dossiers de la boîte (étiquettes Gmail
  exportées par le script mails, dossiers déjà utilisés, et le dossier choisi la dernière fois pour cet
  expéditeur, présélectionné). « Classer » marque le mail lu, lui met l'étiquette (créée si besoin) et le
  retire de la boîte de réception (case décochable) ; « Marquer lu seulement » ne classe pas. Plusieurs
  mails cochés d'un coup (« Tout traité ») : un seul dossier pour tous.
- Créer une action ou une tâche depuis un message, ou cocher le message dans le brief, marque le mail lu
  sans demander de dossier.
- **Supprimer** (mails seulement, v166) : après confirmation, le mail passe en traité et le script mails met **ce
  seul message** (pas le fil) à la **corbeille** de la boîte, récupérable 30 jours ; rien n'est jamais supprimé
  définitivement. Sans Message-ID exact, le message n'est supprimé que si expéditeur, objet et date (à dix
  minutes près) correspondent ; sinon la ligne indique « à supprimer à la main ». Pas de suppression pour les
  SMS, iMessage et WhatsApp.

L'app n'écrit jamais dans les boîtes (accès en lecture seule) : elle note la décision dans le fichier de
données (`evClassement`), et c'est le **script mails v4** de chaque compte Google (toutes les 15 minutes ;
le compte perso gy.arbia@gmail.com reçoit aussi les mails Outlook, transférés) ou le **Mac mini** (SMS,
iMessage, WhatsApp, confirmations envoyées au relais v25) qui l'applique puis confirme. Sous « Traité le … », la ligne
affiche le dossier choisi avec ⏳ en attendant, ✓ une fois appliqué, ou l'erreur. Les décisions sont
oubliées après 30 jours.

## Rapprochement bancaire (Finances → Rapprochement) (v168–v170, banque v11)

L'onglet confronte **toutes les pièces** (Drive et mails) à **toutes les opérations** des relevés lus.
Il s'appuie sur la lecture vérifiée de chaque justificatif (`choice-qualifications.json`, voir
`CONTRAT-QUALIFICATIONS.md`), que le script banque recopie dans `operations01-banque.json`. Le calcul
est fait dans le navigateur par `rapprochement.js`. **Rien n'est écrit sans un clic.**

- **À valider** : les liens certains — montant identique au centime dans la devise du paiement
  (le relevé donne le montant d'origine des achats en USD, SGD, ZAR…), date concordante, et aucune
  autre pièce ni opération pour prétendre au même lien. « Appliquer » ou « Tout appliquer » pose la
  pièce sur l'écriture (créée si l'opération n'était pas importée). Un paiement groupé (« 3 PAIEMENTS
  COFIROUTE ») reçoit ses trois tickets d'un coup. Pour un achat en devise, l'écriture garde le
  montant d'origine et le cours de la banque.
- **À confirmer** : les propositions où un doute subsiste (date éloignée, pourboire, conversion), et
  les **pièces jointes à vérifier** — une transaction qui porte déjà une pièce dont le montant ne
  correspond pas au débit. L'app montre la pièce qui correspond et propose de remplacer.
- **Doublons** : les **dépenses saisies deux fois** (une écriture saisie à la main et la même
  opération importée du relevé : « Fusionner » garde l'écriture saisie et lui rattache l'opération) ;
  les pièces qui se ressemblent sans rien pour trancher (une question par cas) ; les **copies d'une
  même pièce**, que le script range dans `Justificatifs/Doublons` sur demande (rien n'est supprimé,
  « Remettre » les replace).
- **Payées personnellement** : pièces réglées avec une carte personnelle ou en espèces, ou dont le
  débit ne figure sur aucun relevé de la société. « Compte courant » crée l'écriture au nom de
  l'associé, convertie au cours BCE du jour du paiement si la pièce est en devise ; « Tout passer en
  compte courant » le fait pour toute la liste ; « Personnel » écarte une dépense qui n'est pas celle
  de la société. Les virements entre la société et l'associé y sont proposés comme remboursement ou
  apport en compte courant.
- **Opérations sans pièce** et **Autres pièces** (en attente d'un relevé, antérieures aux
  relevés, au nom d'un tiers, illisibles…).

**La règle du compte courant d'associé (v173).** Une dépense payée — quelle que soit la carte — dont
le débit ne figure ni sur un relevé Crédit Mutuel ni sur un relevé Société Générale a été réglée par
l'associé : elle va en compte courant d'associé. Le numéro de la carte ne sert plus à trancher. Parce
que la règle conclut d'une absence, le moteur ne l'applique que si l'absence est établie :

- les relevés de **tous** les comptes doivent couvrir la date de la pièce et les 8 jours suivants (3 jours
  d'écart possible entre la pièce et l'achat, puis jusqu'à 5 jours avant le débit d'une carte). Une pièce
  plus récente, ou datée d'une période dont un relevé manque (un trou de plus de 5 jours entre deux
  relevés d'un compte, ou un compte dont le premier relevé ne part pas d'un solde nul), reste « en
  attente d'un relevé » ; le relevé manquant est nommé en tête de l'onglet ;
- un **débit sans pièce du même commerçant**, aux mêmes dates mais d'un autre montant (deux tickets pour
  un seul débit, pourboire, frais), laisse la pièce « à vérifier » : le tiroir montre ce débit, et
  « Ce n'est pas le même achat » lève le doute ;
- deux pièces qui se ressemblent (même commerçant, même heure, même montant) restent « à vérifier » tant
  que l'onglet Doublons n'a pas dit si c'est le même achat — sinon la dépense entrerait deux fois ;
- une pièce qui porte une **carte de la société** n'est jamais passée en compte courant : son débit
  existe forcément, il reste à trouver (« Carte de la société, opération introuvable ») ;
- une **facture sans preuve de paiement** (virement, prélèvement, mode inconnu) n'est pas une dépense
  payée : elle reste dans « Factures sans paiement trouvé ».

Les pièces « à vérifier » ne sont jamais passées en série.

**Périmètre (v169).** Le rapprochement porte sur la période des relevés lus. Une pièce datée d'avant le
premier relevé et restée sans paiement est « hors périmètre » : elle ne compte dans aucune pastille et
se retrouve à part, en bas des onglets Doublons (replié) et Autres pièces. Les copies de la période
sont listées et rangées d'abord ; celles d'avant ont leur propre bouton.

**Un achat n'est compté qu'une fois (v170).** Une facture récapitulative (ou son duplicata, édité des
semaines plus tard) est lue ligne par ligne : chaque ligne est un achat, avec son numéro de document et
sa date. Le reçu arrivé par mail le jour de l'achat rejoint la ligne qui porte son numéro ; les lignes
d'un même fichier ne sont jamais réunies entre elles ; l'écriture créée pour une ligne laisse les autres
à traiter (`bankPieceIds`). Un avoir n'est jamais réuni à un achat, et l'avoir et le reçu d'un même
remboursement ne font qu'un. Le paiement, cette année, d'une facture d'un exercice clos n'est proposé en
compte courant qu'« à vérifier » : il a pu y entrer au titre de cet exercice. « Personnel » ne vaut que
pour la pièce choisie. Le motif imprimé sur le relevé (« Remboursement CCA ») est affiché sur les
virements entre la société et l'associé, et gardé sur le mouvement.

**Compte courant d'associé.** Le solde part du **solde d'ouverture** (Finances → Compte courant
d'associé → « + Mouvement » → « Solde d'ouverture » : le solde des comptes annuels de l'exercice
précédent, négatif si l'associé doit à la société), auquel s'ajoutent les dépenses passées en compte
courant et dont se retranchent les remboursements. Un mouvement se modifie en cliquant sa ligne.

Les décisions (liens refusés, doublons confirmés ou écartés, rangements) sont dans
`state.rapDecisions`, synchronisées entre appareils. Les demandes de rangement sont écrites dans
`operations01-rangement.json`, lu par le script banque : il ne déplace un fichier que sur une décision
prise dans l'app, et note ce qu'il a fait dans `ranges`.

**Script banque v11** (aucune nouvelle autorisation) : recopie les lectures (v11 : champs `references` et `exercice`), dépose en PDF dans
`Justificatifs/Reçus mails` les reçus qui n'existent que dans le corps d'un mail, range les copies
demandées dans `Justificatifs/Doublons` (ou `Écartés`), et ne relit que les factures nouvelles ou
modifiées.

## Aperçu des pièces dans l'app (v171)

Partout où une facture ou un reçu s'affiche (volet du rapprochement, volet d'une transaction,
fenêtres d'aperçu, pièce jointe d'un mail), c'est l'app qui dessine la pièce (`apercu.js`) : un PDF
page par page avec pdf.js (15 pages au plus, la suite dans Drive), une photo telle quelle. On
agrandit en touchant la page ou le bouton « + » ; l'agrandissement et le défilement sont gardés
quand l'écran se redessine, et les six dernières pièces ouvertes restent en mémoire.

**Pourquoi.** Jusqu'à la v170, l'aperçu était le cadre « /preview » de Google. Ce cadre n'affiche un
fichier privé que si le navigateur lui laisse ses cookies dans une page tierce : Safari (iPhone,
iPad, Mac) et Firefox les bloquent, et Google répondait par une page d'erreur « 400 » à la place
de la facture.

**L'accord « lecture du Drive ».** Les fichiers créés par l'app se lisent d'emblée. Les autres
(factures rangées à la main, reçus déposés par les scripts) lui sont invisibles avec `drive.file` :
la première fois, une carte propose **« Autoriser l'aperçu »**. Ce bouton demande à Google la portée
`drive.readonly` — lecture seule de tout le Drive, aucune écriture ni suppression possible. Un
accord par appareil ; sur iPhone la page part chez Google puis l'app se rouvre sur la même pièce
(l'onglet et le volet ouverts sont mémorisés pour tout aller-retour chez Google). Refuser ne
déconnecte rien : la carte reste, avec « Ouvrir dans Drive ». L'accord se retire dans le compte
Google (Sécurité → Accès tiers) ; l'app le constate au renouvellement suivant du jeton.
Sur Chrome et Edge, tant que l'accord n'est pas donné, le cadre Google reste affiché (il y
fonctionne), avec un lien discret pour passer à l'aperçu de l'app. Les scripts Google ne sont pas
concernés : aucune portée nouvelle de leur côté.

## Transactions : la vue façon Pennylane (Finances → Transactions)

C'est l'onglet qui s'ouvre par défaut dans Finances. Chaque ligne est une opération d'un relevé lu sur le Drive, avec sa date, son libellé lisible, sa catégorie, son montant (vert pour les encaissements, rouge pour les décaissements) et l'état de son justificatif :

- **✓ Justifiée** : l'écriture existe et un justificatif y est attaché ;
- **À justifier** : l'écriture existe mais aucun justificatif n'est relié ;
- **Sans justificatif** : l'écriture est marquée comme n'en exigeant pas (frais bancaires, URSSAF, échéance de prêt…) ;
- **À importer** : l'opération est sur le relevé mais pas encore dans l'app ; **Ignorée** : écartée volontairement.

En haut : un bouton par compte (avec le dernier solde connu), des filtres par état, une recherche (libellé, tiers, montant), le mois, et le sens (encaissements / décaissements). Les totaux de la sélection s'affichent au-dessus du tableau, qui est regroupé par mois.

**Un clic sur une ligne ouvre un volet à droite** :

- si la transaction est justifiée, le justificatif s'affiche directement (aperçu Drive), avec « Ouvrir » et « Détacher » ;
- sinon l'app **propose des rapprochements** : les factures du Drive au même montant (datées jusqu'à 120 jours avant / 30 jours après le paiement), puis celles au montant proche (± 2 %) ou du même tiers dans les 90 jours. « Aperçu » montre la facture dans le volet, « Relier » l'attache à l'écriture (en la créant si l'opération n'était pas encore importée). Les autres moyens : chercher la pièce jointe dans les mails, déposer un fichier (rangé dans « Justificatifs choice » sur le Drive), coller un lien, ou déclarer qu'aucun justificatif n'est nécessaire ;
- la catégorie se change dans le volet comme dans le tableau ; comme dans l'onglet Banque, l'app en déduit une règle pour les opérations suivantes du même tiers.

L'autre face du rapprochement : le filtre **📄 Factures 2026 sans transaction** liste les factures du Drive qu'aucune écriture n'utilise. Chaque ligne porte le nom de l'émetteur et le montant de la **lecture vérifiée** de la pièce (dans sa devise), et ce que le rapprochement sait de son paiement : « Débit trouvé sur le relevé », « Payée personnellement », « En attente du relevé », « Aucun paiement repéré », « Autre document »… La recherche et le mois de la barre d'outils s'y appliquent. Un clic ouvre la facture et le formulaire **Comptabiliser** (ci-dessous). La liste ne garde que **l'exercice couvert par les relevés lus** (2026 aujourd'hui ; un sélecteur « Exercice » n'apparaît que si des relevés d'une autre année sont lus) : l'année d'une pièce vient de sa lecture vérifiée, pas de la date devinée par le script, et une pièce déjà reliée — seule, dans un paiement groupé ou comme justificatif d'une écriture — n'y figure plus. C'est un tri d'affichage : les pièces des autres années ne sont **ni supprimées ni déplacées** sur le Drive, l'app n'y écrit rien.

### Comptabiliser une facture, ou l'immobiliser (v174)

Dans le volet d'une facture sans transaction, sous l'aperçu :

- **Caractériser** : intitulé, date, montant TTC, TVA récupérable, catégorie, société. Tout est proposé à partir de la lecture vérifiée de la pièce ; la catégorie est celle des écritures déjà justifiées par le même émetteur. La **TVA n'est jamais récupérée d'office** (transport de personnes, hôtel, TVA étrangère… ne se récupèrent pas) : quand la pièce en porte une, une pastille « TVA lue sur la facture : X € · Récupérer » la reprend d'un geste. L'écriture est enregistrée hors taxes avec un taux calculé au centime : son TTC reste exactement le montant payé.
- **Règlement** : le débit du relevé quand le rapprochement l'a trouvé (la pièce est alors posée sur l'écriture de cette opération — importée au besoin — sans créer de seconde écriture ; date et montant sont ceux du relevé), sinon « Payée personnellement — compte courant d'associé », « Payée par la société — pas encore sur un relevé » ou « Pas encore payée — à payer ». Rien n'est présélectionné quand le rapprochement n'a pas de certitude : il faut choisir, le bouton reste grisé d'ici là.
- **Traitement comptable** : « Charge de l'exercice », ou **« Immobilisation à amortir »** avec une durée (en années) et une date de mise en service. L'achat sort alors du compte de résultat ; seule sa **dotation aux amortissements** y entre, exercice après exercice. Le plan s'affiche avant de valider.
- **Rien à comptabiliser** : le document (dépense personnelle, devis, relevé, courrier…) quitte la liste — et n'est plus proposé au compte courant d'associé. Il **reste sur le Drive** ; le bouton « n écarté(s) » permet de le remettre.

Un achat documenté par plusieurs fichiers (facture et reçu de carte) est comptabilisé une fois, tous ses fichiers étant rattachés à l'écriture ; un fichier qui réunit plusieurs achats donne une écriture par achat et reste listé jusqu'au dernier. Une pièce en devise est proposée au cours de la BCE du jour de l'achat ; si le montant réellement débité est saisi, c'est lui qui fait foi. L'app n'écrit rien sur le Drive.

**Amortissement.** Linéaire, au prorata du temps depuis la mise en service (mois de 30 jours, année de 360), sur le montant hors taxes ; l'exercice est l'année civile. Les dotations sont calculées en centimes : leur somme est exactement la base. Elles entrent dans le compte de résultat (ligne « Dotations aux amortissements »), le tableau de bord, le graphique et le budget ; l'achat lui-même figure dans « Hors résultat » (ligne « Immobilisations (achats amortis) ») et dans le tableau **Immobilisations et amortissements** du compte de résultat (base, durée, dotation de la période, amorti, valeur nette), repris dans l'export PDF. La TVA d'une immobilisation reste déductible : elle est isolée sur la ligne 19 de la CA3 (« sur immobilisations »), les autres biens et services restant en ligne 20. La trésorerie et le compte courant d'associé ne changent pas : c'est la date de paiement qui compte. Toute dépense peut aussi être immobilisée — ou remise en charge — depuis sa fiche (bloc « Amortissement »).

**Budget.** Le suivi des charges ne compte plus les recettes sans catégorie dans la ligne « À catégoriser » : le total du budget des charges est de nouveau celui du compte de résultat.

## Compte de résultat : détail par catégorie et doublons (v177)

Le calcul est dans `resultat.js` (`cdrCalcul()`, mis en cache tant que les écritures, les décisions et les relevés ne changent pas). Chaque écriture de la période devient un ou plusieurs **postes** : produit, charge, hors résultat, ou « en attente ». Les totaux de l'écran, du tableau de bord, du budget, du graphique et de l'export PDF viennent tous de ces postes.

- **Détail par catégorie** : chaque ligne des produits, des charges et du hors-résultat s'ouvre d'un geste et liste ses écritures (date, intitulé, origine : relevé Crédit Mutuel ou Société Générale, payée par l'associé, facture, saisie à la main). Un intitulé ouvre la fiche. La somme des écritures comptées est exactement le total de la ligne.
- **Doublons** : une dépense saisie à la main (ou une facture payée par la société) et l'opération du relevé qui la règle ne comptent qu'une fois. Deux écritures sont tenues pour la même dépense si leur montant TTC est identique au centime et si l'opération suit la saisie de −3 à +7 jours, ou de 8 à 45 jours quand elles partagent la catégorie ou un mot du fournisseur ; chaque opération ne sert qu'une fois, la plus proche d'abord. Une saisie d'intérêts ou d'assurance d'emprunt déjà comprise dans une échéance du relevé (même prêt, même montant, ±10 jours) est aussi écartée. Les doublons restent visibles, barrés, dans leur catégorie, avec « Garder une seule écriture » (la saisie reprend l'opération du relevé, l'écriture importée disparaît), « Supprimer cette saisie » (échéance de prêt) ou « Ce n'est pas un doublon » (décision gardée, les deux comptent).
- **Encaissements** : un virement reçu qui règle une facture émise déjà comptée (numéro cité, ou même montant TTC, date postérieure et même client) passe en hors résultat, ligne « Encaissements de factures émises » ; la facture peut être marquée payée d'un geste. Un encaissement sans facture émise n'est **pas** compté dans les produits : il est listé sous les produits (« Encaissements sans facture émise ») jusqu'à ce que la facture soit ajoutée. Un remboursement de fournisseur vient en déduction de sa catégorie de charges.
- **Hors résultat** : virements entre les comptes de la société (même montant, cinq jours au plus, l'un des deux libellés au nom de la société), TVA reversée, capital des emprunts (seuls les intérêts et l'assurance de l'échéance sont des charges), achats immobilisés. La catégorie « TVA » est hors résultat dans tous les calculs (`catNature`) ; sa nature enregistrée est corrigée au démarrage par un enregistrement silencieux, qui ne date pas la copie locale : une copie ancienne ne peut pas l'emporter sur le Drive pour autant.
- **Règles de classement du relevé** : une règle apprise ne vaut plus que pour le même sens (débit ou crédit) ; un motif générique (« VIR », « PRLV », « CB », un nombre, le nom de la société) ne fait plus de règle. Un virement reçu au montant d'une facture émise encore impayée, du même client, la marque payée dès l'import du relevé.

Les opérations du relevé sans taux de TVA comptent pour leur montant TTC ; l'écran en donne le nombre.

### Reclasser les opérations d'un tiers (v178)

Dans le détail d'une ligne, chaque écriture venue d'un relevé porte un lien **« Reclasser »** (sauf quand la contrepartie n'est pas un nom utilisable : identifiant, mot générique, la société elle-même). Il ouvre une fenêtre pour **toutes les opérations de ce tiers dans le même sens** (ses paiements, ou ses encaissements) : catégorie (existante ou nouvelle), **TVA récupérable** (inchangée, aucune, 5,5 %, 10 %, 20 %) et, cochée d'office, une **règle** pour les opérations à venir. Le résumé donne le nombre d'écritures, le TTC, le HT et la TVA avant de valider ; la liste des opérations (y compris celles déjà sur un relevé mais pas encore importées) se déplie.

- Le montant TTC de chaque écriture reste exactement celui du relevé : la TVA en est extraite au centime (`htAuTaux`), le HT et le taux suivent.
- La règle porte désormais un taux de TVA : les opérations importées ensuite (relevé ou alerte bancaire) arrivent avec la catégorie et le HT. La liste des règles (Finances → Banque) affiche le taux et le sens.
- Une écriture provisoire (alerte) et une écriture à rattacher de nouveau à son opération se reconnaissent à leur TTC, plus à leur montant HT.

Les fenêtres de l'app alignent de nouveau le bouton de fermeture à droite.

## Compte courant d'après le relevé, facture remplacée, catégories en double (v179)

**Virements dont le motif nomme le compte courant.** Un virement entre le compte de la société et un associé, dont le motif imprimé sur le relevé nomme le compte courant (« CCA », « compte courant »), est compté d'office dans le compte courant : remboursement s'il sort, apport s'il entre (`ccaVirementsReleve`). Ces mouvements sont calculés à partir du relevé, pas enregistrés : deux appareils ne peuvent pas les créer en double, et un mouvement saisi à la main sur la même opération les remplace. L'écran du compte courant les marque « d'après le relevé », avec « Ce n'est pas le compte courant » pour en retirer un (décision `va:<opération>` = `non`). Ils ne sont plus proposés dans Rapprochement → Perso, où restent les virements sans motif explicite. Le compte de résultat n'est pas touché : ces virements étaient déjà hors résultat.

**Remplacer une facture émise.** La fiche d'une facture émise numérotée propose « Remplacer par une autre facture… ». Les remplaçantes possibles sont les factures du même client, datées du même jour ou après : celles déjà dans l'app, et celles lues sur le Drive qui n'y sont pas encore (ajoutées au moment du choix). L'ancienne écriture quitte l'app (son PDF reste sur le Drive) et la décision `fr:<ancien numéro>` = `<nouveau numéro>` est gardée : l'ancienne n'est plus proposée à l'import, et un virement qui cite l'ancien numéro règle la nouvelle (`numRemplacant`). Une facture déjà rapprochée d'un virement ne se remplace pas.

**Catégories en double.** Les catégories créées automatiquement prennent un identifiant fixe dérivé de leur nom (`catIdDe`), au lieu d'un identifiant aléatoire par appareil. Au démarrage, les catégories de même nom et de même nature sont fusionnées (enregistrement silencieux, sans toucher à `syncT`) ; les catégories sans nom ne sont pas touchées.

## Doublons : deux reçus de deux commerçants (v192)

Deux dépenses de la même catégorie, à quelques jours et quelques centimes l'une de l'autre, ne sont plus prises pour un doublon quand chacune a son propre reçu, lu, et que les deux commerçants n'ont rien en commun (ni dans l'intitulé, ni dans le libellé du relevé, ni sur le reçu) : deux petits-déjeuners dans deux villes sont deux achats. La catégorie seule ne suffit alors plus à les relier ; un mot en commun, si. Sans reçu lu d'un côté ou de l'autre, rien ne change.

## Doublons : montants voisins, payée par l'associé, opérations absentes du relevé (v191)

**Montants voisins.** Une dépense saisie (à la main ou depuis sa facture) et une opération du relevé de la même catégorie, ou qui partagent un mot du libellé, datées à −3/+7 jours l'une de l'autre, sont un doublon même si les montants diffèrent de quelques centimes (au plus 0,15 € ou 1 %, `cdrProche`) : un achat saisi 18,40 € et débité 18,30 €. C'est l'opération du relevé qui est comptée. « Garder une seule écriture » réunit les deux au montant du relevé : la saisie prend le TTC débité (HT recalculé à son taux) et garde ses pièces, auxquelles s'ajoutent celles de l'opération.

**Payée par l'associé, débitée sur un compte de la société.** Une écriture notée payée par l'associé qui a la même dépense sur un relevé de la société (même montant ou montant voisin, mêmes règles de date et de libellé) n'est plus comptée deux fois : l'opération du relevé l'emporte, et l'écriture quitte le compte courant une fois réunie.

**Opération absente du relevé.** Une écriture reliée à une opération qui n'existe plus dans les relevés chargés, alors qu'un relevé du même compte couvre sa date, vient d'une lecture antérieure du relevé (découpage différent d'une ligne, par exemple) : elle n'est pas comptée, et le détail propose « Supprimer cette écriture » ou « Ce n'est pas un doublon » (décision `ed:<écriture>|<opération>`). La détection tient compte des relevés chargés (`cdrCle`).

**Lien de corrections.**
- `f` réunit aussi une saisie et une opération de montants voisins ; la fenêtre indique « au montant du relevé (saisie : …) » et « hors du compte courant » pour une écriture payée par l'associé. Quand l'écriture de l'opération a déjà un justificatif, celui de la saisie s'ajoute au lieu d'être perdu.
- `x: [[écriture]]` retire une écriture dont l'opération n'est plus sur le relevé de son compte. Refusé si l'opération est toujours sur le relevé, si aucun relevé du compte ne couvre sa date, ou si l'écriture n'est reliée à aucune opération.
- La section « Doublons réunis » s'ouvre d'office et donne le montant compté une seule fois.

## Achat immobilisé par lien de corrections (v190)

`im: [[id, années, mise en service, intitulé]]` immobilise une dépense : une écriture (citée par son identifiant ou par l'opération du relevé qui la porte), ou une opération que le même lien importe (`o`). L'écriture prend `amort = { years, start }` : elle sort du compte de résultat, seules ses dotations y entrent, sur sa base HT, celle que la TVA du même lien (`tv`) lui laisse. La mise en service et l'intitulé sont facultatifs (par défaut, la date de l'écriture et son intitulé). Un achat payé en plusieurs fois (acompte puis solde) se décrit par une ligne par paiement, avec la même mise en service. Le montant payé ne change pas.

La fenêtre montre chaque paiement immobilisé (base HT, durée, mise en service, ancien intitulé) et les dotations de tous, exercice par exercice. Même durée, même mise en service et même intitulé : « déjà en place ». Une catégorie créée par le lien n'affiche plus « (jusqu'ici …) » pour sa TVA récupérable.

## TVA vérifiée écriture par écriture (v189)

**Copies d'un même reçu.** Quand une écriture est reliée à plusieurs pièces dont la somme dépasse son TTC (ticket de carte et facture, PDF reçu deux fois), le contrôle de la TVA retient les pièces dont le TTC fait celui de l'écriture, si toutes les combinaisons de ce montant donnent la même TVA (`tvaPiecesDuMontant`) ; deux péages de 6,90 € restent deux achats. Ces écritures passent de « TVA lue, montants différents » à « TVA lue, pas encore récupérée » (ou « TVA différente », pour le carburant déduit à 100 % au lieu de 80 %).

**Lien de corrections.**
- `tv: [[id, TVA, justification]]` : `1` fixe la TVA d'une écriture sans justificatif sur instruction expresse (la fenêtre l'indique) ; un identifiant de fichier Drive joint cette pièce comme justificatif (un échéancier, par exemple) si l'écriture n'en a pas. Retirer la TVA (0) ne demande pas de justificatif. Une opération que le même lien importe (`o`) reçoit aussi sa TVA.
- `r: [[motif, k, sens, taux]]` : la règle porte le taux de TVA des opérations à venir.
- Tout ou rien : si une erreur survient pendant « Appliquer », l'app revient à l'état d'avant et n'enregistre rien.

## Compte courant : solde constaté à une date (v188)

**Solde constaté.** Un mouvement « Solde constaté » (`kind: "solde"`, montant signé : positif quand la société doit à l'associé) fixe le solde du compte courant à sa date, tout compris. Les écritures payées par l'associé et les mouvements datés de ce jour ou avant (y compris ceux lus sur le relevé) ne s'y ajoutent plus : l'écran les montre en gris, « compris dans le solde du … ». Seuls les mouvements postérieurs s'y ajoutent. S'il y a plusieurs soldes constatés pour un associé et une société, le plus récent compte ; les anciens sont « remplacés par » lui. Le mouvement se saisit dans l'écran du compte courant (« Solde constaté à cette date (tout compris) ») ou par un lien de corrections.

**Mouvement saisi et virement du relevé.** Un apport ou un remboursement saisi à la main, sans opération liée, remplace le virement du relevé de même sens et de même montant au centime, à une semaine près : quand le relevé arrive, le virement n'est ni compté une seconde fois dans le compte courant, ni proposé dans Rapprochement → Perso. Chaque saisie ne couvre qu'un virement.

**Lien de corrections.** Clé `cc: [["solde" | "apport" | "remboursement", date, montant, libellé]]` : le montant d'un apport ou d'un remboursement est positif ; celui d'un solde est signé. Un mouvement déjà présent (même associé, même nature, même montant ; même date pour un solde, à une semaine près sinon) n'est pas recréé. Sans associé enregistré, le mouvement reste de côté. La fenêtre montre le solde du compte courant avant et après.

## Virements internes : seulement entre les comptes de la société (v187)

Un virement n'est classé « Virements internes » que si son bénéficiaire (ou son émetteur) est le titulaire d'un des relevés, ou une société rattachée à l'un des comptes. Une autre société suivie dans l'app (holding, société sœur) est un tiers : ses virements sont des achats, des ventes ou des règlements de dettes. Le débit qui règle une facture fournisseur « à payer » de ce tiers la marque payée à l'import du relevé ; les autres restent à classer.

## Lien de corrections ouvert dans l'app déjà ouverte (v186)

- Un lien « …#corrections=CODE » ouvert alors que l'app tourne déjà (seule l'adresse change, la page n'est pas rechargée) est pris en compte : le compte de résultat propose les corrections, comme après un chargement.
- À la lecture d'un lien ou d'un code, l'app relit toujours les relevés et les factures du Drive (operations01-banque.json) avant d'afficher la fenêtre. Une facture que la lecture horaire du Drive a vue depuis l'ouverture de l'app n'est donc plus « introuvable ». Si le Drive ne répond pas, la dernière lecture sert.

## Corrections par lien : achats payés par l'associé, doublons hors relevé, TVA (v185)

Le lien de corrections sait aussi :
- **comptabiliser une facture payée par l'associé** : `a[8] = "associe"`, `a[9]` = date du paiement. L'écriture est payée, en compte courant d'associé, à la date du paiement ; la charge garde sa propre date (`a[2]`), qui peut tomber sur l'exercice suivant (un billet payé en décembre pour un vol d'avril). Sans associé enregistré, la facture reste de côté.
- **réunir deux saisies hors relevé du même achat** : `d: [[écriture retirée, écriture gardée]]`. Les deux doivent avoir le même sens, le même mode de paiement (et le même associé), le même TTC au centime, à une semaine au plus. La pièce de la saisie retirée rejoint l'écriture gardée ; le compte courant et les charges ne comptent l'achat qu'une fois.
- **fixer la TVA d'une écriture justifiée** : `tv: [[opId ou écriture, TVA]]`. Le TTC ne change pas ; une écriture sans justificatif, une recette ou une TVA supérieure au montant restent de côté. La fenêtre montre la TVA avant et après, avec la catégorie d'arrivée si le même lien reclasse l'écriture.

- **régler la case « TVA récupérable » d'une catégorie** : `ct: [[catégorie, 1 ou 0]]`, appliqué avant les factures et la TVA du même lot. Une TVA sur une écriture dont la catégorie, après le lot, ne la récupère pas reste de côté.

Les règles d'un même motif pour les débits et les crédits s'affichent une fois. Les catégories dont le nom évoque une voiture ou un véhicule sont sans TVA récupérable par défaut (entretien et réparation d'une voiture de tourisme). Cochée expressément, la case l'emporte sur la nature « location » ou « entretien de voiture » lue sur le justificatif : le contrôle de la TVA ne signale plus ces écritures.

Les lignes de factures de la fenêtre montrent l'objet suivi du numéro.

## Corrections par lien : factures d'achat comptabilisées (v184)

Le lien de corrections (« …#corrections=CODE », ou le code collé dans Compte de résultat → « Corrections… ») peut aussi comptabiliser des factures d'achat du Drive qui n'ont pas encore d'écriture : pour chacune, sa date, son TTC et sa TVA lus sur la facture, le fournisseur, la catégorie, et éventuellement le débit du relevé qui la règle.
- La fenêtre liste les factures par catégorie, avec le total HT, la TVA (récupérable au paiement, selon la catégorie), celles réglées par le relevé et celles à payer. Rien ne change avant « Appliquer ».
- Le débit cité doit avoir le montant de la facture, ne pas être ignoré et n'avoir aucun autre justificatif ; son écriture devient celle de la facture (même date, même montant). Sinon la facture reste à payer, et le virement suivant du fournisseur, du même montant, la réglera à l'import du relevé, sans seconde charge.
- Une facture déjà comptabilisée est laissée telle quelle : relire le lien n'ajoute rien.
- Format : `a: [[fileId, k, date, TTC, TVA, numéro, fournisseur, objet, opId du règlement ou ""]]`, à côté de `c`, `o`, `r` et `f`.

Fenêtre Échéancier : quand on relit les liens pendant une lecture en cours, seule la dernière lecture demandée s'affiche.

## TVA récupérable par catégorie ; contrôle de la TVA des justificatifs (v183)

**TVA récupérable ou non.** Chaque catégorie de charges porte une case « TVA récupérable » (Finances → Catégories). À défaut de réglage, elle est décochée pour les noms qui évoquent une assurance, un loyer ou des locaux, un transport de personnes (avion, train, taxi, VTC), un hébergement, des intérêts ou un emprunt, un don, des impôts et taxes, des salaires (`tvaRecuperable`). Pour une telle dépense, la déclaration ne déduit pas la TVA saisie et le compte de résultat compte le TTC. Le formulaire « Comptabiliser » et le lot n'y proposent pas de TVA.

**Contrôle de la TVA** (Finances → TVA, sous la déclaration ; renvoi depuis le compte de résultat). Pour les dépenses de l'exercice, l'app compare l'écriture et le justificatif lu (TTC, TVA, pays, objet) et range chaque écart dans un groupe :
- TVA lue mais pas récupérée, au même TTC, avec un bouton « Récupérer » ;
- justificatif sans TVA ;
- TVA déduite mais absente du justificatif ;
- TVA différente du justificatif ;
- TVA lue avec un autre montant TTC ;
- TVA d'un fournisseur étranger ;
- TVA déduite sur une dépense sans TVA récupérable ;
- dépense sans justificatif ni TVA.

Les boutons alignent une écriture ou tout un groupe ; le TTC ne change jamais. La nature de l'achat est aussi lue sur le justificatif, quelle que soit la catégorie : un taxi, un hôtel, un billet d'avion ou de train, une location ou l'entretien d'une voiture n'est jamais proposé à la récupération. Le ticket de carte d'un repas pris à l'hôtel ou en gare compte comme un repas. Pour le carburant, l'app propose 80 % de la TVA lue (voiture de tourisme).

**Doublons.** Une dépense que le compte de résultat écarte comme doublon n'est plus comptée dans la TVA déductible : sa TVA n'est déduite qu'une fois.

## Corrections de classement par lien ; échéances de prêt ventilées (v182)

**Corrections reçues par un lien.** Un lot de corrections préparé pour l'utilisateur arrive par un lien `…/#corrections=CODE` ou par le code seul, collé dans « Compte de résultat → Corrections… ». Le code (JSON en base64url, aucun montant) ne peut que créer des catégories, classer des opérations des relevés (importées au besoin) ou des écritures saisies hors relevé, retenir des règles pour les opérations à venir et réunir une saisie avec l'opération du relevé qu'elle double, au même TTC. Le lien ouvert, le code quitte l'adresse et un bandeau du compte de résultat le propose. Rien ne change avant « Appliquer » : la fenêtre groupe les opérations par catégorie d'arrivée (avec l'ancienne), liste les doublons et les règles, et met de côté ce qui est introuvable, ignoré ou de montant différent. Appliquer une seconde fois le même lot ne fait rien.

**Doublons d'une saisie et d'une opération du relevé.** L'écriture de l'opération reste, à la date du paiement ; la pièce de la saisie en devient le justificatif si elle n'en avait pas. Une saisie dont la pièce est une autre copie du justificatif de l'opération, ou qui n'en a pas, est retirée. Si sa pièce est un autre document du même paiement, la saisie n'est retirée que si le lot la désigne expressément (cas d'un avis d'échéance quand la quittance justifie déjà le prélèvement). La pièce reste alors sur le Drive et sort de la liste des documents à traiter.

**Échéances de prêt.** Quand le relevé imprime le capital amorti, les intérêts et l'assurance d'une échéance et que leur somme fait l'échéance au centime, le compte de résultat met le capital hors résultat (« Emprunts : capital remboursé »), les intérêts dans « Intérêts bancaires » et l'assurance dans « Assurances », quelle que soit la catégorie de l'écriture. Les primes de garantie d'un prêt garanti vont par défaut en « Frais bancaires ».

**Autres changements.** Les paiements par carte Société Générale prennent le nom du commerçant (« Carte NOM DU COMMERÇANT ») au lieu du montant et du pays. Une quittance émise jusqu'à 20 jours après le prélèvement qu'elle justifie est reconnue comme le même paiement.

## Factures non lues comptabilisées ensemble ; prélèvements justifiés par un échéancier (v181)

**Factures affichées, comptabilisées ensemble.** Dans « Factures sans transaction », une recherche ou un mois fait apparaître « Comptabiliser les N factures affichées… ». La recherche porte aussi sur le texte lu dans le PDF. Le geste vaut aussi pour des factures que la lecture vérifiée n'a pas encore vues : leur date et leur montant TTC sont ceux du script, et la liste est ouverte d'office pour qu'on les vérifie. La fenêtre demande alors le fournisseur (repris de la recherche, tel qu'il est écrit dans les factures), la catégorie et le taux de TVA ; la TVA de chaque facture est celle que contient son TTC à ce taux, au centime. Le nom saisi est gardé sur l'écriture (`fournisseur`) : c'est lui qui permet au virement du relevé de régler la facture « à payer ». Ne vont pas dans le lot : avoir, devise étrangère, fichier de plusieurs achats, document qui n'est pas une facture d'achat, montant ou date inconnus, ni des factures lues d'émetteurs différents ; la fenêtre dit combien de documents affichés restent à traiter un à un.

**Échéancier.** Le volet d'un prélèvement propose « Échéancier… » : on colle le lien Drive d'un ou plusieurs échéanciers (ceux déjà joints à un prélèvement du même créancier sont proposés et lus d'office). L'app lit le PDF dans le navigateur et retient chaque ligne « date, montants… » dont le dernier montant est exactement la somme des autres (HT, puis la TVA, à un ou plusieurs taux). Chaque ligne est rapprochée du prélèvement du même créancier (identifiant SEPA, à défaut le libellé), du même TTC, entre 5 jours avant et 12 jours après la date annoncée. Les prélèvements de l'exercice ainsi retrouvés prennent le HT et la TVA de leur ligne, l'échéancier comme justificatif et la catégorie choisie ; leur TTC reste celui du relevé, et un prélèvement pas encore importé l'est. Un prélèvement déjà justifié par un autre document n'est pas touché ; les échéances absentes des relevés ou d'un autre exercice sont seulement listées. Sans l'accord de lecture du Drive, la fenêtre propose de le donner.

## Factures d'un même fournisseur comptabilisées ensemble ; règlement des factures « à payer » (v180)

**Comptabiliser ensemble.** Dans Transactions → Factures sans transaction, la fiche d'une facture lue propose « Les comptabiliser ensemble… » quand d'autres factures du même émetteur attendent leur écriture (lecture vérifiée en euros, une pièce par fichier, pas payées personnellement : `txLot`). La fenêtre demande une catégorie (ou en crée une), récupère la TVA lue si la case reste cochée, liste les factures et résume la charge HT, la TVA et ce qui reste à payer. Chaque facture reçoit son écriture « à payer » (`txLotComptabiliser`) ; un débit que le rapprochement tient pour certain est relié d'office. Les virements du fournisseur déjà sur les relevés, du même montant TTC et de la même année, ne sont reliés que si l'utilisateur coche la case, dans l'ordre (la plus ancienne facture au plus ancien virement) : la date du paiement fixe alors la période de TVA. Aucune règle bancaire n'est apprise par ce geste.

**Le virement règle la facture « à payer ».** À l'import d'un relevé, un débit du même TTC au centime, dont le libellé porte le nom du fournisseur lu sur la pièce, débité au plus un mois avant la facture, règle la plus ancienne facture « à payer » de ce fournisseur (`supplierInvoiceForOp`, `markSupplierPaid`) : l'écriture devient payée à la date du débit, sans seconde charge. L'écriture provisoire d'une alerte bancaire n'est pas créée pour un tel paiement, et celle qui existerait est retirée à l'arrivée du relevé.

## Stockage sur l'appareil : IndexedDB (v176)

Jusqu'à la v175, l'app rangeait dans `localStorage` deux copies complètes des données : l'état, et la « base » de synchronisation (ce qui est sur le Drive, pour la fusion à trois voies). Safari limite `localStorage` à 5 Mo par site et compte deux octets par caractère dès qu'un texte contient un « € » ou un « → » : les deux copies (≈ 2,4 Mo chacune) ne tenaient plus ensemble, d'où « The quota has been exceeded » sur iPhone. Plus grave, l'état pouvait ne plus s'enregistrer alors que la base, elle, l'était : au démarrage suivant, une copie locale ancienne était comparée à une base plus récente, et ses anciennes versions passaient pour des modifications (et ses fiches absentes pour des suppressions).

Désormais :

- **`stockage.js`** lit les données dans **IndexedDB** (des centaines de Mo) avant de lancer `app.js`, qui les retrouve de façon synchrone (`window.Stockage.initial`). L'état et la base y sont enregistrés à chaque modification, datés ; `localStorage` ne garde qu'un double de l'état, tant qu'il a la place — un double qui ne tient plus est retiré, jamais laissé périmé. Au démarrage, la copie la plus récente l'emporte. Au premier lancement de la v176, les deux copies sont recopiées dans IndexedDB et la base quitte `localStorage`.
- **La fusion vérifie que la base est bien un ancêtre de la copie locale** : une copie locale plus ancienne que la base (enregistrement manqué) n'a rien que le Drive n'ait déjà ; le Drive l'emporte alors partout où il diffère. L'état est enregistré avant la base, pour qu'une fermeture entre les deux ne crée jamais l'inverse.
- Sans IndexedDB (navigateur ancien), tout reste dans `localStorage`, comme avant ; IndexedDB muet plus de 6 s : l'app démarre sur `localStorage` et n'écrit pas dans IndexedDB de la session ; IndexedDB qui refuse une écriture : signalé une fois, `localStorage` prend le relais.
- Le menu ne signale plus que les erreurs de la version en cours (les précédentes restent dans « Dernières erreurs »).

## Présentation : règles de style rétablies (v175)

Un bloc de `styles.css` avait disparu par accident à la v71. Depuis, plusieurs éléments s'affichaient avec le style par défaut du navigateur : le bouton « ‹ retour » des fiches, la cloche de notifications et sa pastille, la barre Drive du menu (qui n'était plus ancrée en bas), les barres d'avancement des projets, les pastilles de compteur et d'alerte, les titres de section, les lignes de mails. Ces règles sont rétablies telles quelles ; celles des écrans refaits depuis (brief du matin, entrées d'historique) ne le sont pas. Le bandeau « Installer choice », rétabli en v174, est masqué tant que le navigateur ne propose pas l'installation et ne laisse plus défiler la page.

## Déploiement des scripts Google : par le Mac mini, plus de copier-coller

Règles pour modifier un `.gs` (détail dans `CONTRAT-DEPLOIEMENT.md`, section 5) : incrémenter
`VERSION` en tête ; laisser vides les réglages propres à un compte (`FICHIER_MAILS_ID`,
`DOSSIER_CORRESPONDANCES_ID`, `SECRET_CODE`) et ne pas les renommer ; ne pas introduire de nouveau
service Google sans l'annoncer (accord à donner dans chaque compte) ; regrouper les modifications du
relais (chaque publication consomme une version Apps Script) ; ne plus rien modifier dans l'éditeur en
ligne, sinon le projet est bloqué jusqu'à décision.

`CONTRAT-DEPLOIEMENT.md` confie au Mac mini le déploiement des cinq scripts Apps Script (relais,
mails, correspondances, banque, rappels) dans les trois comptes, avec `clasp`, à partir de ce dépôt :
toutes les 10 minutes, tout `.gs` modifié est poussé, le relais reçoit une nouvelle version sur son
déploiement existant, et la version qui répond est vérifiée. Mise en place unique : trois connexions
`clasp login` (Grégory clique « Autoriser ») et l'API Apps Script activée dans chaque compte.

## Crédits API du forfait Ultra

Le forfait Ultra inclut 200 $ de crédits API par mois (Console liée au forfait). Le contrat, section
10, fait passer les appels Opus du Mac mini (réponses détaillées, comptes rendus de réunion) sur ces
crédits avec une clé API dédiée, gardée sur le Mac mini seulement : les fenêtres d'usage de Grégory
restent libres. Ordre de repli : crédits → forfait → modèle local. Le brief du matin donne le cumul du
cycle.

## Temps : export PDF en trois vues (v161)

Le bouton PDF de Temps ouvre un choix : **vue globale** (une ligne par projet, heures et durée ; sur
l'année, une colonne par mois), **vue détaillée tous projets** (récapitulatif, puis un projet par page
avec ses journées et leurs éléments, titres et précisions), ou **détail d'un projet** (présélectionné
quand un projet est ouvert dans Temps). Période = celle affichée (semaine, mois, année). Le rapport est
imprimé par le navigateur (« Enregistrer en PDF ») dans la police Ubuntu du logo, embarquée avec l'app.

## Temps : vue annuelle par projet (v160)

Temps → **Année** : total de l'année civile, courbe des heures par mois, et tableau **projets × mois**
en heures avec le total par projet et par mois (colonne de gauche figée, défilement horizontal sur
téléphone). Un clic sur un projet ouvre son détail jour par jour sur l'année ; ‹ › changent d'année,
« Cette année » revient à l'année en cours. L'export CSV de cette vue a une colonne par mois.

## Congés : le compteur ne repart plus de zéro (v159)

Jusqu'à la v158, un appareil ou un profil de navigateur ouvert pour la première fois écrasait les
réglages des congés (mois de départ, solde initial) par ses valeurs par défaut : mois courant et
solde 0. Le solde affiché repartait alors de zéro. Depuis la v159, des réglages par défaut n'écrasent
jamais des réglages existants. Si le compteur a été remis à zéro avant la correction, il suffit de
ressaisir le mois de départ et le solde initial dans Congés → réglages : l'historique des temps est
intact, le solde se recalcule.

## Rangement du Drive : plus rien de l'app à la racine

L'app ne peut créer ses fichiers qu'à la racine du Drive (portée `drive.file`). Le script des mails
(v2) range à chaque passage, dans `soft/choice/`, tout ce qui vient de l'app : `Documents/` (documents du
lecteur `operations01-doc-*` et `operations01-pdf-*`), `Scripts/` (projets Apps Script « Operations01 … »),
`Journaux/` (journaux de bord restés à la racine plus de 20 minutes sans dossier choisi ; ils rejoignent
ensuite le dossier choisi). Les dossiers `Correspondances`, `Enregistrements choice` et `Justificatifs
choice` peuvent être déplacés dans `soft/choice/` : relais v23, correspondances v4 et banque les
retrouvent par leur nom où qu'ils soient. Les fichiers de Grégory ne sont jamais déplacés.

## Économie de ressources (v155, relais v19)

- **App** : le fichier des événements (plusieurs Mo) n'est plus téléchargé que s'il a changé
  (vérification de sa date d'abord), et aucune relecture périodique n'a lieu tant que l'onglet est
  caché ; au retour au premier plan, tout ce qui est périmé est relu d'un coup. La relecture des
  données elle-même ne coûtait déjà qu'un appel de métadonnées.
- **Relais v19** : `GET ?action=stamp` renvoie les dates de modification des fichiers sans les lire ;
  le Mac mini ne demande l'export complet que si les données ont changé (contrat, section 9), et
  passe à un cycle de 5 minutes la nuit et le week-end.
- **Scripts mails et correspondances** : la nuit (23 h – 7 h) et le week-end, un passage sur deux est
  sauté (travail toutes les 30 minutes au lieu de 15 ; réglable en tête de script, `HEURES_CREUSES`).

## Banque : relevés et factures déjà sur le Drive (Finances → Banque)

Un script Apps Script (`appsscript-banque.gs`) lit les relevés de compte PDF — Société Générale
(`releve_…pdf`) et Crédit Mutuel (« Extrait de comptes … ») — rangés dans les dossiers de relevés
(`DOSSIERS_RELEVES`, identifiants Drive, sous-dossiers par année inclus), la banque étant reconnue
au contenu, et les factures PDF rangées dans les dossiers du Drive, en extrait le
texte et dépose le résultat dans `operations01-banque.json` (fichier créé par l'app). L'app
importe ensuite les opérations en écritures payées, les classe par règles (les tiennes, apprises
au fil de l'eau, plus des règles par défaut : emprunts, frais bancaires, URSSAF, TVA, impôts,
retraite, assurances, télécom, énergie, déplacements, virements entre tes sociétés), propose pour
chaque opération la facture du Drive qui correspond (même montant, date proche, nom du
fournisseur) et signale : opérations sans justificatif, factures sans paiement repéré, relevés
dont le solde ne tombe pas juste.

Installation (une fois, dans le compte Google qui porte le Drive) :
1. Dans Operations01, ouvrir Finances → Banque une première fois (crée le fichier vide).
2. script.google.com → Nouveau projet → nom « Operations01 banque » → coller `appsscript-banque.gs`.
3. À gauche, « Services » (+) → « Drive API » → Ajouter.
4. Exécuter la fonction `parcourir` → autoriser. Puis exécuter `installerDeclencheur` (un passage par heure).
5. Dans l'app, Finances → Banque → Actualiser : les relevés apparaissent ; associer chaque compte à sa société, puis « Importer ».

Vingt fichiers au plus sont analysés par passage : le rattrapage initial prend quelques heures.
Les dossiers de factures parcourus sont listés dans `DOSSIERS_FACTURES` en tête du script.

**Factures clients.** Les factures émises par CHOICE (dossiers dont le nom contient `FACTURATION`)
reçoivent une lecture dédiée : numéro, client, date, échéance, HT, TVA, TTC. Dans Finances → Banque,
« Factures clients sur le Drive » les liste (2026 par défaut) et « Importer » les ajoute en produits
(montant HT, TVA, échéance, catégorie = client). Le virement reçu qui cite le numéro de facture, ou
à défaut du même montant TTC au centime et au nom du client, devient son encaissement : la facture
passe « payée » et l'écriture que ce virement avait créée est fusionnée. Une facture saisie à la main
dont l'intitulé porte le numéro (« 12345 - Client… ») est complétée, pas dupliquée.

**Exports CSV / OFX (opérations de la semaine).** Le dossier Drive « Exports banque »
(`DOSSIER_EXPORTS_ID`) contient un sous-dossier par banque (« SocieteGenerale », « CreditMutuel »)
ou par numéro de compte. Les fichiers CSV, OFX, QIF ou Excel téléchargés depuis l'espace SG ou CM et
déposés là sont lus par le script comme des relevés
**provisoires** : leurs opérations s'importent comme les autres, et quand le relevé PDF de la période
arrive, celles qu'il confirme sont retirées de l'export et les écritures se rattachent au relevé.

**Alertes bancaires (opérations provisoires).** Si les alertes par e-mail sont activées chez SG et
au Crédit Mutuel, le script lit ces mails (`ALERTES_EXPEDITEURS`, depuis `ALERTES_DEPUIS`) et en tire
date, montant, sens et libellé. Dans Finances → Banque, « Alertes bancaires » propose chaque opération
annoncée tant qu'aucun relevé ne la confirme ; importée, elle est une écriture **provisoire** (payée,
comptée dans la trésorerie) qui se rattache d'elle-même à l'opération du relevé quand il arrive
(même compte, même montant, ± 4 jours). Le texte de chaque alerte est conservé pour vérifier la lecture.

**Justificatifs.** Le script dépose aussi, dans « Justificatifs / Reçus mails » (dossier
`DOSSIER_JUSTIFICATIFS_ID`), les PDF joints aux mails reçus depuis `MAILS_DEPUIS` (25 par passage),
avec en description l'expéditeur, le sujet et la date du mail ; ils sont lus comme des factures.
Cette lecture Gmail demande une autorisation supplémentaire, une fois, au premier `parcourir`
lancé à la main après la mise à jour du script. Dans l'app, « Justificatifs à retrouver » propose
pour chaque opération sans justificatif les documents (factures rangées, reçus des mails) dont le
**montant est exact au centime**, classés par proximité de date et par nom du tiers ; un clic
ouvre l'aperçu, « Rapprocher » rattache le document à l'écriture. « Mails » lance en plus une
recherche Gmail par le nom du tiers (Gmail ne retrouve pas un montant), chaque PDF étant relu
dans le navigateur pour y vérifier le montant.

## Pilotage (Finances)

- **Tableau de bord** (premier onglet de Finances, l'ancienne rubrique du menu y renvoie) : CA du mois,
  résultat de l'exercice, trésorerie et prévision à 90 jours, à encaisser et à payer (avec retards), TVA
  estimée du trimestre, budget, pipeline en cours, projets en cours, graphique produits / charges par
  mois, courbe de trésorerie prévisionnelle, export PDF.
- **Compte de résultat** par exercice (année civile) ou par mois, comparé à la même période de l'exercice
  précédent ; les catégories « hors résultat » sont listées à part.
- **TVA** : par trimestre ou par mois, régime des encaissements (services) ou des débits (biens) ;
  TVA collectée par taux, TVA déductible, TVA nette ou crédit, avec les lignes de la CA3. Les dépenses
  sans taux renseigné (importées du relevé) sont signalées.
- **À payer** : dépenses « à payer » triées par échéance ; sélection puis fichier de virement SEPA
  (pain.001.001.03) à déposer sur l'espace bancaire, et passage en « payée ». L'IBAN débiteur se
  renseigne sur le compte bancaire de la société (Groupe), l'IBAN du bénéficiaire sur le contact ou
  sur la facture.
- **Budget** : montant mensuel par catégorie, comparé au réel cumulé de l'exercice.

## CRM : pipelines, contacts enrichis, historique de relation

- **Pipelines** (rubrique du menu) : tableaux à étapes, trois amorcés (Opportunités, Candidatures,
  Partenariats), étapes renommables, marquables « gagné » / « perdu ». Une fiche porte un contact, une
  société, un projet, un montant et une date de clôture ; glisser-déposer ou ‹ › pour changer d'étape,
  le parcours est conservé. Le montant en jeu apparaît sur le tableau de bord Finances.
- **Contacts** : « Suggestions depuis tes mails » propose les expéditeurs qui t'écrivent (au moins deux
  messages, ou un récent) et ne sont pas encore des contacts, organisation devinée d'après le domaine ;
  « Enrichir depuis les mails » (Gmail relié) lit la signature du dernier mail reçu pour compléter
  téléphone, fonction, organisation et LinkedIn, sans écraser ce qui est déjà renseigné ;
  « Depuis LinkedIn » fournit un signet de navigateur qui crée la fiche depuis le profil ouvert
  (paramètre `?addContact=` lu au démarrage).
- **Import LinkedIn** : « Importer LinkedIn » dans Contacts lit l'archive ZIP fournie par LinkedIn
  (Préférences → Confidentialité des données → Obtenir une copie de vos données → Relations) ou son
  fichier `Connections.csv` : nouveaux contacts créés (catégorie au choix, date de mise en relation),
  contacts existants complétés (lien, e-mail, entreprise, fonction), sans doublon ; option pour ignorer
  les relations sans entreprise ni fonction. Le ZIP est lu dans le navigateur, sans envoi.
- **Relation** sur chaque fiche contact : nombre d'échanges, date « à relancer » (rappel en tête de la
  liste des contacts), notes datées, et l'historique fusionné des mails et messages reçus (À traiter),
  rendez-vous, factures, fiches pipeline et éléments de projet liés, du plus récent au plus ancien.

## Documents : lecture à voix haute

Dans Documents → Lecteur, « 🔊 Lire » lit le document ouvert avec la synthèse vocale du navigateur
(voix françaises de l'appareil, vitesse réglable, réglages mémorisés). Markdown : texte nettoyé (titres,
listes, liens, code, tableaux) et lu en entier. PDF : texte extrait page par page à partir de la page
affichée, la vue suit la lecture ; les pages sans texte (scans) sont sautées. Une barre flottante offre
pause / reprise, phrase précédente / suivante et arrêt ; changer de document ou d'écran arrête la lecture.
Avant lecture : nombre de mots et durée estimée à la vitesse choisie. Documents longs : la position est
mémorisée par document (« Reprendre (57 %) » / « Reprendre (page 12 / 40) »), les titres du Markdown
servent de chapitres (« Lire à partir du chapitre… »), la barre affiche la progression, le chapitre et le
temps restant, et l'écran est maintenu allumé pendant la lecture (le verrouillage coupe la voix).

Dans Planning, « 🔊 Lire la synthèse » (Synthèse agenda) et « 🔊 Lire l'agenda » (Agenda) lisent un texte
parlé (interlocuteurs, invités à trouver, réponses en attente, à préparer ; retards puis jour par jour)
avec les mêmes réglages de voix et de vitesse que Documents, réglables sur place ; changer d'onglet du
Planning ne coupe pas la lecture, changer de section l'arrête.

## Tâches : administration façon Jira

Chaque tâche a une **fiche** (bouton ↗ dans le kanban et dans le tableau d'un projet, ou clic depuis
le brief) : intitulé, description, **clé** (« MSVL-12 », préfixe tiré du titre du projet, « T-n » sans
projet), **statut** (À faire · En cours · En attente · Terminée), **priorité** (haute ▲ · moyenne ·
basse ▽), **type** (tâche, jalon, anomalie), projet et section, **tâche parente** et **sous-tâches**
(ajout en une ligne, indentées dans le tableau du projet, compteur « 2/3 »), **dépendances**
(« bloquée par », verrou 🔒 tant que la bloquante n'est pas terminée ; terminer la bloquante affiche
« Débloqué : … »), **étiquettes**, en charge, échéance, estimation, avancement, chrono, **commentaires
datés**, **historique** des changements (statut, échéance, priorité, projet…), dupliquer, supprimer
(avec ses sous-tâches). La section Tâches propose deux vues, mémorisées par appareil : le **Backlog**
(façon Jira : panneau des projets avec avancement à gauche ; à droite les tickets groupés « En
retard », « Cette semaine », « Semaine prochaine », semaines suivantes, « Backlog » sans échéance,
avec compteurs à faire / en cours / terminées par groupe ; chaque ligne porte la clé, le projet
coloré, le statut modifiable, l'échéance (rouge si dépassée), l'estimation, la priorité et les
initiales de la personne ; cases à cocher pour une action groupée : statut, échéance, projet,
priorité, suppression), le **Kanban** et la **Chronologie**. Toutes ont la barre de **filtres** :
recherche (clé, intitulé, notes), projet, priorité, étiquette, personne.

- **Gestion de projet** : l'onglet d'un projet propose les mêmes vues, mémorisées par appareil :
  **Backlog** (tickets du projet groupés par semaine, section en pastille, statut et échéance en ligne,
  sélection multiple), **Kanban** (quatre colonnes, « + Ajouter » crée la tâche dans la colonne) et
  **Par section** (le tableau historique : sections, avancement, estimation, chrono). Ajouter une
  tâche depuis le Backlog ouvre directement sa fiche.
- **Début et durée** : une tâche porte une échéance, et peut aussi avoir un début et une durée en
  jours ; l'étendue (début → fin) se déduit de ce qui est renseigné.
- **Chronologie (Gantt)** : onglet d'un projet, et vue globale dans Tâches (groupée par projet).
  Une ligne par tâche datée, barres colorées par statut (liseré rouge en retard, remplissage =
  avancement), sous-tâches indentées, jalons en losange, dépendances fléchées, trait « aujourd'hui »,
  échelle au choix **Jour / Semaine / Mois** (mémorisée par appareil, la frise s'ouvre centrée sur
  aujourd'hui, l'étendue affichée est rappelée à droite). Clic sur une barre : la fiche. La chronologie d'un
  projet est la même que celle des Tâches : barre de filtres, bouton « + Tâche », mêmes barres.
- **Charge répartie** : l'estimation d'une tâche étalée sur plusieurs jours se distribue à parts égales
  sur chaque jour de son étendue (6 jours à 120 min, début lundi : 20 min du lundi au samedi). Le Gantt
  l'affiche dans la barre ou juste à sa droite quand elle est étroite (« 1 h · 20 min/j »), et sa ligne
  **Charge par jour**, sous l'échelle, donne le total des estimations des tâches ouvertes affichées pour
  chaque jour (texte par jour à l'échelle jour, total de la semaine à l'échelle resserrée, total général
  dans le coin). Le Planning liste la tâche chaque jour avec sa part (« 20 min ce jour »,
  « échéance » le dernier jour) et affiche la charge estimée en tête de journée, la to-do du jour et
  le brief vocal la comptent dans « Travail du jour » pour sa part seulement.
- **Résumé de projet** : vue d'ensemble en tête de l'onglet Résumé : ouvertes, créées et terminées sur
  30 jours, charge restante estimée, temps passé contre estimé, ouvertes par personne, répartition par
  statut et par priorité, échéances sous 7 jours, activité récente (changements et commentaires).
- **Partager** : depuis la fiche d'une tâche (« Partager ») ou la chronologie d'un projet (« Partager
  le planning »), un texte brut à copier, envoyer par mail ou via la feuille de partage de l'appareil.

**Importer un plan de projet complet (v157).** Projet → Gestion de projet → « Importer » accepte,
en plus du tableau de suivi simple, un CSV de plan : `ID`, `Type` (Tâche / Jalon / Anomalie),
`Epic`, `Phase` (→ section), `Tache`, `Responsable` (« Gregory » ou « Moi » → moi), `Duree_minutes`
(→ estimation), `Date_debut`, `Date_fin` (→ échéance), `Depend_de` (IDs séparés par « ; » → « bloquée
par »), `Livrable` (→ notes), `Statut`, `Labels`. Les en-têtes sont reconnus sans accents ni casse,
avec `_` ou espaces. Un titre commençant par « Jalon » devient un jalon. Réimporter le même fichier
n'ajoute rien (dédoublonnage par ID, puis par section + intitulé + échéance).

## Documents livrés par le Mac mini (comptes rendus, synthèses…)

Un traitement autonome du Mac mini peut livrer un document Markdown à l'app (relais v17, action
`document`, fichier `operations01-livraisons.json`). L'app en fait un document de **Documents** (lecture
à voix haute), le met en tête de la liste de lecture et l'ouvre, prévient par la cloche (et par
notification poussée via le Mac mini), et coche la tâche dont le titre commence par celui indiqué.
Premier usage, du 27/10 au 01/11/2026 : les notes de lecture quotidiennes du New York Times
(`CONTRAT-NYT.md`), **suspendues le 01/11/2026** parce que nytimes.com bloque la lecture automatique dès
le deuxième article. La tâche récurrente « New York Times du JJ/MM/AAAA » du projet Veille n'est donc
plus cochée automatiquement ; l'action `document` du relais reste disponible pour d'autres traitements.

## Réunions et notes vocales : enregistrer, transcrire, résumer

Rubrique **Réunions** (menu Plus) : un titre, un type (réunion ou note vocale), un projet, puis le
bouton rouge. L'audio est enregistré par le navigateur (MediaRecorder, Opus ou AAC selon l'appareil),
gardé sur l'appareil (IndexedDB) jusqu'à son envoi sur le Drive à la fin (dossier « Enregistrements
choice », envoi reprenable par morceaux), et décrit dans les données (`recordings`, exportées par le
relais v14). Pause et reprise possibles ; l'écran reste allumé pendant l'enregistrement.

- **Transcription et résumé** par le Mac mini (Whisper local, puis Opus 5.5 pour le résumé d'une
  réunion ; contrat section 7), reçus dans `operations01-transcriptions.json` ; l'app vérifie toutes
  les minutes tant qu'un enregistrement attend.
- **Fiche d'un enregistrement** : lecture audio, résumé, décisions, actions (« + Tâche » ou « Créer
  toutes les tâches » dans le projet, responsable et échéance repris), questions ouvertes,
  transcription complète.
- **Projet et journal de bord** (v154) : un enregistrement sans projet (mémo Dictaphone) se rattache
  depuis la liste (menu « Sans projet · choisir… ») ou depuis l'encart « À quel projet rattacher cet
  enregistrement ? » de sa fiche. Le **compte rendu complet** (résumé, décisions, actions, questions)
  est alors consigné dans le journal de bord du projet, replié sur sa première ligne (« voir le compte
  rendu » le déplie) ; un clic sur l'entrée rouvre la fiche, « Ouvrir le journal » fait l'inverse.
  Changer de projet déplace l'entrée dans l'autre journal.
- **iPhone** : garder l'app au premier plan pendant l'enregistrement (en arrière-plan, iOS coupe le
  micro ; une coupure clôt l'enregistrement avec ce qui a été capté, et un enregistrement interrompu
  par une fermeture de l'app est récupéré au lancement suivant). Pour enregistrer **écran éteint ou en
  faisant autre chose**, utiliser **Dictaphone** puis Partager → Drive → dossier « Enregistrements
  choice » : le Mac mini liste ce dossier (relais v15, `action=audios`), transcrit le fichier, et la
  fiche apparaît dans Réunions (lecture dans Drive, projet à choisir). Mieux : avec Dictaphone
  synchronisé par iCloud sur le Mac mini, le pipeline prend chaque mémo tout seul (relais v16,
  `action: "audio"` pour déposer la copie audio sur le Drive), sans partage à la main. Un envoi raté se
  relance depuis la fiche (« Renvoyer sur le Drive »).
- **Lexique** (v153) : un nom mal entendu (« Drotech » au lieu de Drotek) se corrige depuis la fiche
  (« Corriger un nom », le texte sélectionné est proposé) ou le bouton « Lexique » de la rubrique. La
  correction s'applique aussitôt à toutes les transcriptions affichées (texte, résumé, décisions,
  actions, questions), aux entrées de journal et aux tâches déjà créées, et le Mac mini la reçoit
  (relais v18, clé `lexique` de l'export) pour les prochaines transcriptions.

## Notifications poussées : bannière et pastille, téléphone et Mac

La cloche → « Notifications poussées » → **« Activer sur cet appareil »** abonne l'appareil (Web Push).
L'app n'a pas de serveur : c'est le Mac mini qui envoie (bibliothèque web-push, clés VAPID, voir
`ASSISTANT-REPONSES.md` section 6), d'après les abonnements enregistrés dans les données
(`pushSubscriptions`, exportés par le relais v12). Le bouton reste inactif tant que le Mac mini n'a pas
publié sa clé publique dans le fichier assistant (`push.publicKey`).

- **Bannière** système même app fermée, **pastille** sur l'icône = nombre de messages urgents (1–2)
  non traités (l'app la recalcule à chaque ouverture, le Mac mini l'envoie avec chaque notification).
- Un clic ouvre l'écran visé (`./?go=atraiter&id=…`), dans l'app déjà ouverte s'il y en a une.
- **iPhone** : nécessite l'app installée sur l'écran d'accueil (Partager → Sur l'écran d'accueil, iOS 16.4
  ou plus), et l'activation depuis l'app installée. **Mac** : Safari (macOS 13 ou plus) ou Chrome ;
  la pastille sur le Dock demande l'app ajoutée au Dock (Safari → Fichier → Ajouter au Dock).
- « Tester » affiche une bannière locale ; « Désactiver ici » retire l'appareil ; les autres appareils
  abonnés sont listés et peuvent être retirés.

## Projets : tâches à réaliser sur chaque carte (v194)

Dans **Projets**, en liste comme en Kanban, chaque carte indique le nombre de **tâches à réaliser**
(toutes celles qui ne sont pas terminées) et le nombre de tâches **à faire cette semaine** : échéance au
plus tard dimanche, **retards compris**, avec le nombre de retards (« 5 à faire cette semaine, dont 2 en
retard »). Les tâches sans échéance ne comptent que dans le premier nombre. Calcul : `missionTodo`.

## Prévisionnel et réel dans la même fenêtre (v199)

**Finances → Prévisionnel** (`previsionnel.js`) met côte à côte le prévu et le réel d'un exercice.

- **Compte de résultat, HT** : prévu, réel, écart et réel de l'année précédente, par catégorie, pour l'année, depuis janvier ou un mois. Le réel est celui de l'onglet « Compte de résultat » (`cdrLinesIn`) ; une dotation aux amortissements n'est réelle qu'une fois son mois venu. L'écart ne s'affiche que sur des mois terminés ; pour l'année en cours, la colonne montre ce qui reste.
- **Trésorerie, TTC** : le solde prévu de chaque fin de mois (encaissements et décaissements au détail), face à la somme des soldes imprimés sur les relevés. Un mois sans le relevé de chaque compte reste vide : rien n'est estimé.
- **Hypothèses** : chiffre d'affaires, délai de paiement des clients, solde de départ (repris des relevés d'un geste quand ils sont lus) et total annuel de chaque dépense. Tout se recalcule ; « Revenir au prévisionnel de départ » annule.
- **Dépense liée aux ventes** (v200) : une ligne peut valoir un pourcentage du chiffre d'affaires (une commission) ; elle suit le chiffre d'affaires du mois.
- **Chiffre d'affaires d'équilibre** (v200) : l'app calcule celui qui donne un résultat net de 1 €, toutes les autres hypothèses gardées, et le reprend d'un geste (`pvEquilibre`).
- **Amortissements non suivis dans l'app** (v200) : ceux d'achats antérieurs, passés par l'expert-comptable, sont comptés dans « Dotations aux amortissements » mais laissés hors de l'écart.
- Sur téléphone, l'écart et l'année précédente passent sous le nom ; tant que l'exercice n'a rien de réel, la colonne montre l'année précédente.

Le prévisionnel arrive par un lien de corrections (clé `pv`, lue par `pvLire`) et vit dans les données de l'utilisateur (`state.previsionnels`, un par exercice, synchronisé). Le code ne contient aucun montant. Un lien au format 2 (dépenses en pourcentage) est refusé par une version antérieure de l'app, qui les aurait ignorées. Un lien peut désormais être compressé (zlib) : plus court, et refusé si un caractère manque ou a changé (`correctionsDeplier`).

## Minuteur (v198)

Un compte à rebours simple, 15 minutes par défaut : menu **Minuteur** (sur téléphone : **Plus → Minuteur**).
Durée réglable, pause, arrêt, et trois **sonneries** au choix (Carillon, Cloche, Réveil) ; en choisir une la
fait entendre. Le temps restant s'affiche dans une pastille sur tous les écrans et dans le titre de l'onglet. À
la fin, le message « Terminé » propose de relancer.

Il est indépendant des projets : aucun temps n'est ajouté nulle part, et rien n'est synchronisé. Son état reste
sur l'appareil où il est lancé et survit à la fermeture de l'app. Un iPhone verrouillé suspend l'app, qui ne
peut alors pas sonner ; fenêtre du minuteur ouverte, l'écran reste allumé. Code : `minuteur.js`.

## Journal de bord : un fichier .md par projet

Chaque projet a un onglet **Journal de bord**. Le journal est un fichier `.md` sur le Drive, lisible
dans **Documents** (avec la lecture à voix haute) et avec n'importe quel éditeur.

- **Création** : « Créer le journal de bord » demande le nom du fichier et le **dossier du Drive où le
  classer** (liste des dossiers du Drive tenue par le script des mails, filtrable en tapant ; un chemin
  inconnu est créé). L'app crée le fichier tout de suite à la racine du Drive (sa portée `drive.file`
  ne lui permet pas d'écrire ailleurs), puis le script des mails le **range dans le dossier demandé** à
  son prochain passage (`rangerJournaux`, 15 min au plus). L'onglet indique « À classer dans … » puis
  « Rangé dans … ». « Classer… » change le dossier à tout moment.
- **Deux sortes d'entrées.** 1) Les entrées **automatiques** d'Operations01 : séance de suivi de temps
  à l'arrêt du chrono (durée et total), tâche créée ou changement de statut, action clôturée, fil de
  mails classé dans le projet, réponse préparée à un message, tâches créées depuis un message,
  changement de statut du projet. 2) Les **notes** écrites à la main dans l'onglet (texte libre,
  date et heure modifiables), modifiables et supprimables ensuite. Le texte en cours de saisie est
  un **brouillon conservé sur l'appareil à chaque frappe** : il est remis en place après un redessin
  de l'écran, un rechargement de la page ou un retour depuis une autre app, avec le curseur au même
  endroit, jusqu'à « Consigner » (ou « Effacer le brouillon »).
- **Le fichier** est regroupé par jour (ordre chronologique), une ligne par entrée avec l'heure et une
  icône par type, les notes sur plusieurs lignes conservées. Il est réécrit au plus tard 15 s après
  chaque ajout, et « Régénérer » le réécrit à la demande. Les entrées vivent dans les données
  synchronisées (`journalEntries`) : elles sont fusionnées entre appareils et s'accumulent même avant
  la création du fichier.
- **Lecture (v196)** : « Lire » affiche le journal entier **dans la page du projet**, en police Ubuntu, à la
  place du formulaire et de la liste ; « Fermer » y revient. L'affichage vient des entrées elles-mêmes : il
  est immédiat, fonctionne hors connexion et suit la mise en forme des notes. Les filtres (notes, temps,
  tâches…) s'y appliquent et « Écouter » le lit à voix haute. Le fichier figure toujours dans Documents,
  marqué 📓, sans bouton de suppression. « ↗ Drive » l'ouvre sur le Drive.
- **Tout `.md` se lit sur place (v196, `lecture-md.js`)** : toucher un `.md` l'ouvre par-dessus l'écran en
  cours, en Ubuntu, sans passer par Documents ni par Google Drive ; ✕ ou Échap rend l'écran tel qu'il était.
  Concerné : document joint au journal, correspondance archivée, document livré (cloche), pièce jointe `.md`
  d'un mail, liste de Documents sur téléphone, et tout lien Drive vers un `.md` connu de l'app. Les
  correspondances, écrites par les scripts, demandent une fois l'accord « lecture du Drive », le même que
  pour l'aperçu des pièces. Le lecteur de Documents passe aussi en Ubuntu par défaut (réglable).

**Mise en forme des notes (v193).** L'éditeur du journal (`texte-riche.js`) propose trois styles de
ligne, en police Ubuntu : **Titre** (16 pt, gras), **Sous-titre** (14 pt, gras) et **Paragraphe** (12 pt),
plus **gras**, *italique* et <u>souligné</u> (boutons G, I, S, ou ⌘B, ⌘I, ⌘U). Entrée après un titre
revient au paragraphe. Le même éditeur sert à modifier une note déjà consignée (✎).

- **Enregistrement.** La note reste du texte dans `journalEntries` : une ligne par bloc, « # » titre,
  « ## » sous-titre, `**gras**`, `*italique*`, `<u>souligné</u>`, avec `rich: true` sur l'entrée. Une note
  sans mise en forme est gardée telle quelle, sans marque ni drapeau : les anciennes notes et les anciens
  brouillons ne changent pas.
- **Collage** (Word, Google Docs, page web) : seuls les titres, le gras, l'italique et le souligné sont
  repris ; les listes deviennent des puces ; couleurs, polices, images et scripts sont écartés.
- **Fichier .md** : les titres d'une note s'écrivent `###` et `####`, sous le titre du jour.
- Le poids du paragraphe se règle en un seul endroit : `.tr-texte { font-weight }` dans `styles.css`.

**Journal du jour, tous projets (v195).** Dans **Projets**, la vue **Journal** (à côté de Liste et Kanban)
réunit les notes de tous les projets pour une date, regroupées par projet et dans l'ordre des heures.
« ‹ » et « › » vont au jour précédent ou suivant qui contient des notes ; le champ de date mène à n'importe
quel jour. **Notes** montre ce qui a été écrit (notes, documents joints, comptes rendus de réunion) ;
**Tout** ajoute les entrées automatiques (temps, tâches, messages…). Le nom d'un projet ouvre son journal,
et ✎ modifie la note sur place.

**Joindre un document au journal (v158).** Dans l'onglet Journal de bord, « 📎 Joindre un document »
accepte un fichier `.md` ou `.txt` (dossier projet, compte rendu, cahier des charges) : il devient un
document de l'app (rubrique Documents, lisible et lu à voix haute), et le journal garde une entrée
« Document joint : « titre » » qui l'ouvre d'un clic ; le `.md` du journal porte le lien Drive.

**Imprimer une note ouverte (v201).** « 🖨️ Imprimer » est proposé partout où une note s'ouvre : fenêtre de
modification (✎), note longue dépliée (journal du projet ou journal du jour), journal en lecture (« Lire »,
filtre compris) et feuille d'un `.md`. La page imprimée porte le logo, le projet, le jour et l'heure de la note,
puis le texte avec sa mise en forme, toujours en noir sur blanc. Depuis la fenêtre de modification, c'est le
texte à l'écran qui s'imprime, même pas encore enregistré. La fenêtre d'impression de l'appareil permet aussi
d'en faire un PDF. Code : `imprimerNote`, `imprimerJournal`, `mdImprimer`, mise en page `.papier` dans `styles.css`.

## Correspondances : un fichier par interlocuteur sur le Drive, réponses étayées

Le dossier **Correspondances/** du Drive (racine de « Mon Drive ») contient **un `.md` par
interlocuteur** : pour chaque message, la date, le sujet, le texte reçu, puis **ma réponse réellement
envoyée** (ou « pas de réponse envoyée »). Les fichiers sont régénérés à chaque passage à partir de
`Correspondances/_données/<clé>.json` ; `_données/index.json` liste les interlocuteurs.

- **Gmail** : `appsscript-correspondances.gs`, installé dans chaque compte Google (boîte principale :
  `DOSSIER_CORRESPONDANCES_ID` vide, le dossier est créé et partagé en écriture avec les boîtes
  secondaires déclarées dans l'app ; boîte secondaire : coller l'identifiant du dossier). Toutes les
  15 minutes : fils ayant bougé, puis l'historique par tranches de 60 fils jusqu'à `ARCHIVE_DEPUIS` (1er janvier 2026).
  Newsletters, notifications et messages entre mes propres adresses sont ignorés ; citations et
  signatures sont retirées ; 4 000 caractères au plus par message.
- **SMS, iMessage, WhatsApp, Google Chat** : le Mac mini envoie les entrées au relais
  (`appsscript-relais-evenements.gs` v3, `action: "correspondance"`), qui écrit dans les mêmes
  fichiers. Un contact de l'app connu par son téléphone **et** son adresse n'a qu'un fichier.
- **Dans l'app** : « Correspondance (n messages archivés · dernier le …) » sur la page d'un message
  et la fiche d'un contact ouvre le `.md` sur le Drive (index relayé par le script mails de la boîte
  principale).
- **Réponses étayées** : pour chaque message, le Mac mini écrit `proposition.reponse` et
  `proposition.contexte[]` (source, titre, date, extrait, lien) après recherche dans l'archive de
  l'interlocuteur, les archives du projet et les tâches, rédigée par Claude Opus 5.5 via le forfait
  Claude (Claude Code en mode headless), le modèle local servant de repli. L'app affiche la réponse, la mention
  « étayée », les éléments de contexte, et ouvre Gmail, Messages ou WhatsApp pré-rempli selon le
  canal. Le contrat complet est dans `ASSISTANT-REPONSES.md`.
- **À la demande seulement** (v144) : par défaut, l'assistant ne propose aucune réponse, quelle que soit
  l'urgence. « ✨ Réponse détaillée basée sur les communications précédentes » (ou « ↻ Nouvelle réponse
  détaillée ») envoie une demande, avec une précision facultative (« courte, en anglais »), que le Mac
  mini sert avec **Claude Opus 5.5 Extra** (effort maximal, toutes les communications précédentes) en
  quelques minutes ; l'app relit le fichier toutes les 30 s en attendant. Seules les propositions
  demandées s'affichent ; une proposition écrite sans demande reste masquée.
- **Corriger et décider** : « ✏️ Modifier » ouvre la réponse en édition ; la version de Grégory est
  mémorisée (synchronisée), c'est elle qui est copiée ou envoyée, et un bouton rétablit la proposition.
  « Créer la tâche », « Une tâche par étape » et « Tâche » ouvrent une boîte : intitulé, **projet**
  (proposé d'après le dernier choix pour cet expéditeur, sinon le sujet et le domaine), **échéance**,
  **temps alloué**, étapes modifiables (« | 30 » pour la durée). Chaque décision (projet, échéance,
  temps, étapes, contre ce qui était proposé) et chaque correction de réponse sont exportées par le
  relais (v5) au Mac mini, qui s'en sert pour apprendre (section 4 du contrat).

### Index des correspondances : un fichier par compte (relais v20, correspondances v3)

`Correspondances/_données/index.json` est la base. S'il manque ou est vide, le relais (v21) le
reconstruit tout seul en arrière-plan, par un déclencheur ponctuel qui se relance jusqu'à ce que tout
soit indexé (vérification au plus une fois par heure ; `reconstruireIndex` reste disponible à la main).
L'adresse du relais ouverte sans paramètre affiche sa version. Chaque compte qui archive écrit ensuite son propre `index-<adresse>.json`, le relais le sien
(`index-relais.json`) ; à la lecture, tous sont fusionnés et la clé la plus récemment mise à jour
l'emporte. Plus d'écriture concurrente des trois boîtes sur un même fichier, et un fichier vidé par une
écriture interrompue (ce qui est arrivé le 27 octobre) est simplement ignoré au lieu de bloquer
l'index.

## Lire les mails dans l'app (Gmail, lecture seule)

Sur la page d'un message « À traiter », la carte **Message complet** affiche le mail lui-même
(texte, mise en forme, pièces jointes) sans quitter l'app. L'accès est **en lecture seule** :
rien n'est envoyé, déplacé ni supprimé, et le contenu n'est pas conservé sur l'appareil.

1. Console Google Cloud → **API et services → Bibliothèque** → **Gmail API** → **Activer**
   (même projet que l'ID client OAuth de l'app).
2. Si l'écran de consentement est en mode « Production » sans validation Google, la lecture
   des mails (portée « restreinte ») peut être refusée : passez l'application en mode **Test**
   et ajoutez votre adresse dans les **utilisateurs test**.
3. Dans l'app : ouvrez un message → **Relier ma boîte Gmail** → sur l'écran Google, laissez la
   case de lecture des e-mails cochée → Autoriser.

La boîte du compte Google relié à l'app est lue avec la session principale. Pour les messages
venant d'un autre compte (Icarus, Majandco, Gmail perso…), la carte propose **« Relier la boîte
<adresse> »** : Google demande de choisir ce compte, et un jeton de lecture seule propre à cette
boîte est mémorisé sur l'appareil (à refaire une fois par appareil). Les images distantes sont
bloquées tant que vous ne cliquez pas « Afficher les images » (pas de pixel de suivi).
« Délier » retire l'accès à tout moment, boîte par boîte.
