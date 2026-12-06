// Rapprochement bancaire — moteur pur (aucun accès réseau, aucun affichage).
// Entrées : opérations des relevés, justificatifs qualifiés (lecture vérifiée de chaque pièce),
// taux de change officiels, écritures déjà saisies. Sorties : doublons, liens certains, liens à
// confirmer, dépenses payées personnellement (compte courant d'associé), pièces en attente.
// Règle d'or : un lien n'est « certain » que si le montant est identique au centime (dans la devise
// du paiement), la date concorde et aucune autre pièce ni opération ne peut prétendre au même lien.
// Tout le reste est proposé, jamais appliqué.
// Règle du compte courant d'associé : une dépense payée dont le débit ne figure sur aucun relevé de la société
// (Crédit Mutuel, Société Générale) a été réglée personnellement. Elle ne vaut que si les relevés de tous les
// comptes couvrent la date de la pièce, et si aucun débit du même commerçant n'y traîne sans pièce.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Rapprochement = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const JOUR = 86400000;
  const cents = (x) => Math.round(Math.abs(Number(x)) * 100);
  const egal = (a, b) => a != null && b != null && cents(a) === cents(b);
  const jours = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / JOUR);   // a − b
  const plusJours = (d, n) => new Date(Date.parse(d) + n * JOUR).toISOString().slice(0, 10);
  // Délai, en jours, entre la date d'une pièce et son débit au relevé : jusqu'à 3 jours d'écart entre la pièce et
  // l'achat, puis jusqu'à 5 jours avant que la banque ne débite la carte.
  const DELAI = 8;
  const BANQUES = { SG: "Société Générale", CM: "Crédit Mutuel" };
  const virgule = (x) => Math.abs(Number(x)).toFixed(2).replace(".", ",");
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
  const VIDES = new Set(("PAIEMENT PAIEMENTS CARTE FACTURE FACTURES INVOICE RECU RECEIPT TICKET FRANCE PARIS SARL SASU EURL SOCIETE GROUPE GROUP INTERNATIONAL SERVICE SERVICES COMMERCE ELECTRONIQUE AEROPORT AIRPORT GARE SAINT PIERRE TOURS BLOIS HTTP HTTPS HELP POUR CPTE MOTIF MANDAT PRELEVEMENT EUROPEEN VIREMENT RESTAURANT HOTEL HOTELS STATION RELAIS").split(" "));
  const mots = (s) => norm(s).split(" ").filter((w) => w.length >= 4 && !VIDES.has(w) && !/^\d+$/.test(w));
  // Deux noms concordent si un mot significatif de l'un commence l'autre (les libellés bancaires sont tronqués).
  function memeNom(a, b) {
    const A = mots(a), B = mots(b);
    return A.some((x) => B.some((y) => x === y || (x.length >= 5 && y.indexOf(x) === 0) || (y.length >= 5 && x.indexOf(y) === 0) || (x.length >= 6 && y.indexOf(x) > -1) || (y.length >= 6 && x.indexOf(y) > -1)));
  }
  const nombre = (s) => { const t = String(s).replace(/[\s  ]/g, ""); const m = /^(.*)[.,](\d{1,2})$/.exec(t); return m ? Number(m[1].replace(/[.,]/g, "") + "." + m[2]) : Number(t.replace(/[.,]/g, "")); };

  // ---------- Taux de change : taux de référence de l'euro du jour (BCE), à défaut le dernier publié avant ----------
  function taux(fx, devise, date) {
    if (!devise || devise === "EUR") return { taux: 1, date };
    const t = fx && fx[devise]; if (!t || !date) return null;
    for (let i = 0; i <= 10; i++) { const d = plusJours(date, -i); if (t[d]) return { taux: t[d], date: d }; }
    return null;
  }
  function enEuros(fx, montant, devise, date) {
    const t = taux(fx, devise, date); if (!t || montant == null) return null;
    return { eur: Math.round((montant / t.taux) * 100) / 100, taux: t.taux, dateTaux: t.date };
  }

  // ---------- Lecture d'une opération bancaire ----------
  function lireOp(op) {
    const nat = String(op.nature || ""), det = String(op.detail || ""), N = nat.toUpperCase(), hay = (nat + " " + det).toUpperCase();
    const o = { id: op.id, date: op.date, montant: op.montant, compte: op._compte || op.compte || "", banque: op.banque || "", brut: op, tdate: op.date, type: "autre", nom: "", n: 1 };
    let m;
    if (/^FRAIS ?PAIE CB|^FRAISPAIEMENTHORSZONE/.test(N)) o.type = "frais_devise";
    else if (/^FACT\b|COTISATION|CIONS?TENUE|COMMISSION|^FRAIS/.test(N)) o.type = "frais";
    else if (/ECHEANCE ?PRET/.test(N)) o.type = "pret";
    else if (/^(\d+ )?PAIEMENTS? ?(CB|PSC)?$/.test(N) || /^CARTE ?X\d{4}/.test(N)) o.type = "carte";
    else if (/PRELEVEMENT|PRLV/.test(N)) o.type = "prelevement";
    else if (/CHEQUE|CHQ/.test(N)) o.type = "cheque";
    else if (/VIR/.test(N)) o.type = op.montant > 0 ? "virement_recu" : "virement_emis";
    if (o.type === "carte" || o.type === "frais_devise") {
      if ((m = /^(\d+) PAIEMENTS/.exec(N)) || (m = /, ?(\d+) PAI/.exec(det.toUpperCase()))) o.n = Number(m[1]);   // « 3 PAIEMENTS COFIROUTE », « COFIROUTE, 3 PAI »
      // Crédit Mutuel : « COMMERÇANT · JJMM VILLE » ou « COMMERÇANT · JJMM 198,24 USD »
      if ((m = /^(.*?) · (\d{2})(\d{2})(?: (.*))?$/.exec(det))) {
        o.nom = m[1].replace(/, ?\d+ PAI.*$/i, ""); o.tdate = dateProche(op.date, m[2], m[3]);
        const f = /(\d[\d ]*,\d{2}) ([A-Z]{3})\b/.exec(m[4] || ""); if (f) { o.dmontant = nombre(f[1]); o.devise = f[2]; }
        o.lieu = (m[4] || "").replace(/\d[\d ]*,\d{2} [A-Z]{3}/, "").trim();
      } else if ((m = /^(\d[\d ]*,\d{2}) ([A-Z]{3})$/.exec(det.trim()))) { o.dmontant = nombre(m[1]); o.devise = m[2]; }
      // Société Générale : « CARTE X1234 28/06 COMMERCANT*… » (les mots sont souvent collés)
      if ((m = /CARTE ?(X\d{4}) ?(\d{2})\/(\d{2}) ?(.*)$/.exec(N))) {
        o.carte4 = m[1].slice(1); o.tdate = dateProche(op.date, m[2], m[3]); if (m[4]) o.nom = m[4].replace(/[*].*$/, "");
        const f = /(\d[\d ]*,\d{2}) ([A-Z]{3})\b/.exec(det); if (f) { o.dmontant = nombre(f[1]); o.devise = f[2]; }
      } else if (o.type === "frais_devise" && (m = /(\d{2})\/(\d{2}) (\d[\d ]*,\d{2}) ([A-Z]{3})/.exec(hay))) { o.tdate = dateProche(op.date, m[1], m[2]); o.dmontant = nombre(m[3]); o.devise = m[4]; }
    } else {
      m = /(?:POUR CPTE DE:|DE:|POUR:)\s*(.+?)\s+(?:ID:|REF:|REF |DATE:|MOTIF:|REMISE|CHEZ:|MANDAT|\d{2} \d{2} (?:SG|BQ))/.exec(" " + det + " ");
      o.nom = m ? m[1] : (op.tiers || (o.type === "cheque" ? "" : nat.replace(/^VIR (INST )?/, "")));
      if ((m = /MOTIF:\s*(.+?)\s+(?:REF:|CHEZ:|LIB:|$)/.exec(det))) o.motif = m[1];
    }
    o.hay = hay;
    return o;
  }
  // « JJMM » d'un libellé : l'année est celle qui met la date au plus près (et jamais après) de l'opération.
  function dateProche(dateOp, jj, mm) {
    const y = Number(dateOp.slice(0, 4));
    const c = [y, y - 1].map((a) => a + "-" + mm + "-" + jj).filter((d) => !isNaN(Date.parse(d)) && jours(dateOp, d) >= -1);
    return c.length ? c[0] : dateOp;
  }

  // ---------- Justificatifs ----------
  // À qui la pièce est-elle adressée : la société, son dirigeant, ou un tiers ? Les noms à reconnaître viennent du
  // fichier de lecture (« titulaires » : listes de motifs), jamais du code. Sans eux, on ne conclut pas.
  function reglesTitulaires(t) {
    const rx = (l) => { try { return Array.isArray(l) && l.length ? new RegExp(l.join("|"), "i") : null; } catch (e) { return null; } };
    t = t || {}; return { societe: rx(t.societe), dirigeant: rx(t.dirigeant), autres: rx(t.autres) };
  }
  function titulaire(dest, T) {
    if (!dest || !T || !(T.societe || T.dirigeant)) return "inconnu";
    if (T.societe && T.societe.test(dest)) return "societe";
    if (T.dirigeant && T.dirigeant.test(dest) && !(T.autres && T.autres.test(dest))) return "dirigeant";
    return "tiers";
  }
  const AMEX = /amex|american\s*express/i;
  const RANG = { facture: 0, avoir: 0, recu: 1, ticket_cb: 2 };
  // Une pièce = un justificatif d'achat lu et vérifié (un fichier peut en contenir plusieurs : « pieces »).
  function pieces(factures, qualifs, titulaires) {
    const out = [], T = reglesTitulaires(titulaires);
    (factures || []).forEach((f) => {
      const q = qualifs && (qualifs[f.fileId] || (f.mail && f.mail.corps && qualifs["mail:" + f.mail.mail])); if (!q) return;
      const base = { fileId: f.fileId, nom: f.nom || "", dossier: f.dossier || "", url: f.url || "", sha: q.sha || "", mail: !!f.mail, creeLe: f.creeLe || "" };
      out.push(Object.assign({ id: f.fileId }, base, q, { tit: titulaire(q.destinataire, T) }));
      (q.pieces || []).forEach((p, i) => out.push(Object.assign({ id: f.fileId + "#" + (i + 2) }, base, { nature: q.nature, justificatif: true, sens: q.sens, emetteur: q.emetteur, destinataire: q.destinataire, devise: q.devise, pays: q.pays, paiement: q.paiement, carte4: q.carte4, carte_type: q.carte_type, lecture: q.lecture, autres_totaux: [], confiance: q.confiance, sha: "" }, p, { tit: titulaire(q.destinataire, T), sousPiece: true })));
    });
    return out;
  }
  const estAchat = (p) => p.justificatif && p.sens === "achat";
  // Numéros portés par une pièce : le sien et ceux qu'elle cite (« references » : la facture que règle un reçu ou que
  // corrige un avoir). Comparés sans espaces ni ponctuation : « F-2026 00 42 » et « F20260042 » sont le même.
  const compact = (s) => norm(s).replace(/ /g, "");
  const numeros = (p, propre) => [p.numero].concat(!propre && Array.isArray(p.references) ? p.references : []).map(compact).filter(Boolean);
  // propre : on ne compare que le numéro que porte chaque pièce (deux exemplaires du même document).
  function memeNumero(a, b, propre) {
    const A = numeros(a, propre), B = numeros(b, propre);
    return A.some((x) => B.some((y) => x === y || (x.length >= 6 && y.length >= 6 && (x.indexOf(y) > -1 || y.indexOf(x) > -1))));
  }
  const paire = (a, b) => [a, b].sort().join("|");
  // Identifiant du fichier Drive dans un lien « https://drive.google.com/file/d/<id>/view » ou « …?id=<id> ».
  const idDrive = (url) => { const m = /\/d\/([-\w]{20,})|[?&]id=([-\w]{20,})/.exec(String(url || "")); return m ? m[1] || m[2] : null; };
  // Une pièce déjà jointe à une opération lui correspond-elle ? Oui si l'un de ses montants est le débit (au centime,
  // dans la devise du paiement), ou si le débit le dépasse de peu chez le même commerçant (pourboire). Un achat en
  // devise débité en euros sans montant d'origine ne se juge pas : on le tient pour bon.
  function concorde(p, o) {
    const M = [{ montant: p.ttc, devise: p.devise }].concat((p.autres_totaux || []).filter((t) => t && t.montant != null).map((t) => ({ montant: t.montant, devise: t.devise || p.devise })));
    if (M.some((m) => (m.devise === "EUR" ? egal(m.montant, o.montant) && (!o.devise || o.devise === "EUR") : o.devise ? o.devise === m.devise && egal(m.montant, o.dmontant) : true))) return true;
    const r = p.devise === "EUR" && p.ttc > 0 ? Math.abs(o.montant) / p.ttc : 0;
    return r > 1 && r <= 1.3 && (memeNom(p.emetteur, o.nom) || memeNom(p.emetteur, o.hay));
  }

  // ---------- Écritures en double ----------
  // Une dépense saisie à la main (sans opération bancaire) et une opération du relevé de même montant, au centime,
  // à quelques jours d'écart : c'est la même dépense. Si l'opération a aussi été importée, elle est comptée deux fois.
  // « sur » : une seule opération possible pour l'écriture et une seule écriture possible pour l'opération.
  function doubles(ecritures, ops, refus) {
    const ttc = (v) => Math.round((v.amount || 0) * (1 + (v.vatRate || 0) / 100) * 100);
    const parOp = {}; ecritures.forEach((v) => { if (v.bankOpId) parOp[v.bankOpId] = v; });
    const M = ecritures.filter((v) => v.id && !v.bankOpId && v.direction !== "recette" && (v.payMode || "compte") === "compte" && v.status === "payee" && ttc(v) > 0 && (v.paymentDate || v.startDate));
    const P = [];
    M.forEach((v) => ops.forEach((o) => {
      if (!(o.montant < 0) || cents(o.montant) !== ttc(v) || (refus && refus[v.id + "|" + o.id])) return;
      const dj = jours(o.date, v.paymentDate || v.startDate); if (dj < -3 || dj > 7) return;
      P.push({ v, o, dj, imp: parOp[o.id] || null });
    }));
    const nV = {}, nO = {}; P.forEach((x) => { nV[x.v.id] = (nV[x.v.id] || 0) + 1; nO[x.o.id] = (nO[x.o.id] || 0) + 1; });
    return P.map((x) => ({ ecriture: x.v.id, opId: x.o.id, importee: x.imp ? x.imp.id || null : null, ecartJours: x.dj, sur: nV[x.v.id] === 1 && nO[x.o.id] === 1 }));
  }

  // ---------- Doublons ----------
  // A. copies identiques (même fichier, octet pour octet) ; B. même pièce numérisée ou reçue deux fois
  // (même émetteur, même date, même total, même numéro ou même heure) ; C. pièces d'un même achat
  // (facture + reçu, note + ticket de carte). Un doute (ni numéro ni heure pour trancher) → « à confirmer ».
  function doublons(ps, decisions, deduits) {
    const refus = (decisions && decisions.pasDoublon) || {};
    const cle = (a, b) => [a, b].sort().join("|");
    const parent = {}; const find = (x) => (parent[x] === x || parent[x] == null ? (parent[x] = x) : (parent[x] = find(parent[x])));
    const parentC = {}; const findC = (x) => (parentC[x] === x || parentC[x] == null ? (parentC[x] = x) : (parentC[x] = findC(parentC[x])));   // copies d'une même pièce seulement
    const confirme = (decisions && decisions.doublon) || {};
    const liens = [], doutes = [], voisins = [];
    const texte = (p) => p.lecture === "mail" || p.lecture === "texte";   // lu dans du texte, pas par reconnaissance de caractères
    // Un lien douteux (rien pour trancher) ne réunit rien tant que l'utilisateur ne l'a pas confirmé.
    // Les pièces d'un même fichier sont, par construction, des achats différents (les lignes d'une facture
    // récapitulative, les tickets d'une même page) : aucun lien ne les réunit, même par l'intermédiaire d'une
    // troisième pièce (un reçu du même montant que deux lignes n'en justifie qu'une). Seule exception : le détail
    // d'une facture, dont les parties peuvent avoir été numérisées ensemble.
    const membresDe = {}; const groupe = (p) => membresDe[find(p.id)] || [p];
    const memeFichier = (a, b) => { const A = groupe(a), B = groupe(b); return A.some((x) => B.some((y) => x.fileId === y.fileId && x.id !== y.id)); };
    const unir = (a, b, type, sur, raison) => {
      if (refus[cle(a.id, b.id)] || refus[cle(a.fileId, b.fileId)]) return;
      const ra = find(a.id), rb = find(b.id);
      if (ra !== rb && type !== "detail" && memeFichier(a, b)) return;
      if (!sur && !(confirme[cle(a.id, b.id)] || confirme[cle(a.fileId, b.fileId)])) { doutes.push({ a: a.id, b: b.id, raison }); voisins.push([a.id, b.id]); return; }
      liens.push({ a: a.id, b: b.id, type, sur: true, raison });
      if (ra !== rb) { const M = groupe(a).concat(groupe(b)); parent[ra] = rb; membresDe[rb] = M; delete membresDe[ra]; }
      if (type === "identique" || type === "copie") parentC[findC(a.id)] = findC(b.id);
    };
    // Deux fichiers identiques : leurs pièces se répondent une à une.
    const parSha = {}, sousDe = {};
    ps.forEach((p) => { if (p.sousPiece) (sousDe[p.fileId] = sousDe[p.fileId] || []).push(p); else if (p.sha) (parSha[p.sha] = parSha[p.sha] || []).push(p); });
    Object.keys(parSha).forEach((s) => { const g = parSha[s]; for (let i = 1; i < g.length; i++) { unir(g[0], g[i], "identique", true, "Même fichier"); const A = sousDe[g[0].fileId] || [], B = sousDe[g[i].fileId] || []; if (A.length === B.length) A.forEach((x, k) => unir(x, B[k], "identique", true, "Même fichier")); } });
    const J = ps.filter((p) => p.justificatif && p.ttc != null && p.date && p.devise);
    const parCle = {};
    J.forEach((p) => { const k = p.sens + "|" + p.devise + "|" + cents(p.ttc) + "|" + p.date; (parCle[k] = parCle[k] || []).push(p); });
    // Deux passes : les numéros d'abord (la preuve la plus forte), le reste ensuite — un reçu rejoint ainsi la ligne
    // qui porte son numéro, pas une autre ligne du même montant.
    [true, false].forEach((parNumero) => Object.keys(parCle).forEach((k) => {
      const g = parCle[k];
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
        const a = g[i], b = g[j];
        if (find(a.id) === find(b.id) || a.fileId === b.fileId) continue;
        const nomOk = memeNom(a.emetteur, b.emetteur) || norm(a.emetteur) === norm(b.emetteur);
        const numA = norm(a.numero), numB = norm(b.numero);
        const memeNum = memeNumero(a, b);
        if (parNumero !== !!(memeNum && (nomOk || (RANG[a.nature] || 0) === (RANG[b.nature] || 0)))) continue;
        const hA = a.heure, hB = b.heure, memeHeure = hA && hB && Math.abs(minutes(hA) - minutes(hB)) <= 3, heureDiff = hA && hB && !memeHeure;
        const memeNature = (RANG[a.nature] || 0) === (RANG[b.nature] || 0);
        if ((a.nature === "avoir") !== (b.nature === "avoir")) continue;   // un avoir n'est jamais la copie, ni le reçu, de l'achat qu'il corrige
        // Même numéro : deux exemplaires du même document. Une pièce qui cite seulement le numéro de l'autre (le reçu
        // d'un remboursement et l'avoir, le reçu d'un paiement et la facture) est un autre document du même achat.
        const memePiece = memeNature && memeNumero(a, b, true);
        if (memeNum && (nomOk || memeNature)) unir(a, b, memePiece ? "copie" : "achat", true, memePiece || !memeNature ? "Même numéro " + (a.numero || "") : "Même opération : l'une des pièces cite le numéro de l'autre");
        else if (!nomOk) continue;
        else if (a.carte4 && b.carte4 && a.carte4 !== b.carte4) continue;   // deux cartes différentes : deux paiements
        // le relevé tranche : une seule opération de ce montant ce jour-là sur la carte de la société (voir « passe »)
        else if (deduits && deduits[cle(a.id, b.id)]) unir(a, b, memeNature ? "copie" : "achat", true, deduits[cle(a.id, b.id)]);
        else if (heureDiff) { voisins.push([a.id, b.id]); continue; }   // deux heures différentes : deux pièces, sauf preuve du relevé
        // même commerçant, même montant, même minute : la même pièce, même si le numéro a été lu autrement
        // (deux numéros différents lus dans du texte, sans erreur de lecture possible : à confirmer)
        else if (memeHeure) unir(a, b, memeNature ? "copie" : "achat", !(memeNature && numA && numB && texte(a) && texte(b)), memeNature ? "Même pièce (même commerçant, même heure, même montant)" : "Même achat : " + libNature(a.nature) + " + " + libNature(b.nature));
        else if (!memeNature) unir(a, b, "achat", true, "Même achat : " + libNature(a.nature) + " + " + libNature(b.nature));
        else if (numA && numB) { voisins.push([a.id, b.id]); continue; }   // deux numéros différents, pas d'heure pour trancher : deux pièces distinctes
        else unir(a, b, "copie", false, "Même émetteur, même date, même montant");
      }
    }));
    // Ticket de carte en euros d'un achat facturé en devise (conversion par le terminal) : même achat.
    J.forEach((a) => (a.autres_totaux || []).forEach((t) => {
      if (!t || t.devise === a.devise || t.montant == null) return;
      J.forEach((b) => { if (b.id !== a.id && find(a.id) !== find(b.id) && (a.nature === "avoir") === (b.nature === "avoir") && b.devise === t.devise && egal(b.ttc, t.montant) && Math.abs(jours(a.date, b.date)) <= 4 && memeNom(a.emetteur, b.emetteur)) unir(a, b, "achat", true, "Même achat : débit en " + a.devise + " d'une note en " + b.devise); });
    }));
    // Détail d'une facture : plusieurs pièces du même émetteur et du même jour dont la somme est le total d'une autre
    // (une facture de 3 billets et les 3 reçus de billet). Un seul achat.
    const parJour = {};
    J.forEach((p) => { const k = p.sens + "|" + p.devise + "|" + p.date; (parJour[k] = parJour[k] || []).push(p); });
    Object.keys(parJour).forEach((k) => {
      const g = parJour[k]; if (g.length < 3) return;
      g.forEach((x) => {
        const reps = {}; g.forEach((p) => { if (p.id !== x.id && (p.nature === "avoir") === (x.nature === "avoir") && cents(p.ttc) < cents(x.ttc) && cents(p.ttc) > 0 && memeNom(p.emetteur, x.emetteur)) reps[find(p.id)] = reps[find(p.id)] || p; });
        const parts = Object.keys(reps).map((r) => reps[r]).filter((p) => find(p.id) !== find(x.id)); if (parts.length < 2 || parts.length > 8) return;
        const sol = sommes(parts, cents(x.ttc));
        if (sol) sol.forEach((p) => unir(p, x, "detail", true, "Détail de la facture de " + Number(x.ttc).toFixed(2) + " " + x.devise));
      });
    });
    // Deux pièces que l'utilisateur a dites du même achat (le reçu du 9 et la facture du 12 : un seul paiement).
    const parId = {}; ps.forEach((p) => (parId[p.id] = p));
    Object.keys(confirme).forEach((k) => { const i = k.indexOf("|"), a = parId[k.slice(0, i)], b = parId[k.slice(i + 1)]; if (a && b && a.fileId !== b.fileId && find(a.id) !== find(b.id)) unir(a, b, "achat", true, "Même achat (confirmé)"); });
    const groupes = {};
    ps.forEach((p) => { if (parent[p.id] != null) (groupes[find(p.id)] = groupes[find(p.id)] || []).push(p); });
    const liste = Object.keys(groupes).map((k) => {
      const membres = groupes[k], ids = new Set(membres.map((m) => m.id));
      const ls = liens.filter((l) => ids.has(l.a) && ids.has(l.b));
      // Copies d'une même pièce (à ne garder qu'une fois) à l'intérieur de l'achat.
      const cl = {}; membres.forEach((m) => { if (parentC[m.id] != null) (cl[findC(m.id)] = cl[findC(m.id)] || []).push(m); });
      const copies = Object.keys(cl).map((c) => { const mm = cl[c], set = new Set(mm.map((m) => m.id)); const lc = ls.filter((l) => (l.type === "identique" || l.type === "copie") && set.has(l.a) && set.has(l.b)); return { membres: mm, sur: lc.every((l) => l.sur), identiques: lc.every((l) => l.type === "identique"), raison: (lc.find((l) => l.type === "copie") || lc[0] || {}).raison || "" }; }).filter((c) => c.membres.length > 1);
      return { membres, liens: ls, copies, sur: ls.every((l) => l.sur), types: Array.from(new Set(ls.map((l) => l.type))) };
    }).filter((g) => g.membres.length > 1);
    return { groupes: liste, doutes: doutes.filter((d) => find(d.a) !== find(d.b)), voisins: voisins.filter((v) => find(v[0]) !== find(v[1])) };
  }
  // Un sous-ensemble (2 pièces au moins) dont la somme vaut la cible, s'il est unique.
  function sommes(parts, cible) {
    const out = [];
    (function rec(i, pris, s) { if (out.length > 1) return; if (s === cible && pris.length >= 2) { out.push(pris.slice()); return; } if (i >= parts.length || s > cible) return; pris.push(parts[i]); rec(i + 1, pris, s + cents(parts[i].ttc)); pris.pop(); rec(i + 1, pris, s); })(0, [], 0);
    return out.length === 1 ? out[0] : null;
  }
  const minutes = (h) => { const m = /^(\d{1,2}):(\d{2})/.exec(h || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
  const libNature = (n) => ({ facture: "facture", recu: "reçu", ticket_cb: "ticket de carte", avoir: "avoir" }[n] || n);
  // La pièce à garder : celle déjà reliée à une écriture, puis la facture avant le reçu avant le ticket de
  // carte, puis le classement de Grégory avant « Reçus mails », l'original avant la « Copie de », la plus ancienne.
  function ordreGarde(utilises) {
    return (a, b) => (utilises.has(b.fileId) - utilises.has(a.fileId)) || ((RANG[a.nature] || 0) - (RANG[b.nature] || 0))
      || (Number(!!a.sousPiece) - Number(!!b.sousPiece)) || (Number(/Reçus mails/i.test(a.dossier)) - Number(/Reçus mails/i.test(b.dossier)))
      || (Number(/^Copie de /i.test(a.nom)) - Number(/^Copie de /i.test(b.nom))) || String(a.creeLe).localeCompare(String(b.creeLe)) || String(a.id).localeCompare(String(b.id));
  }

  // ---------- Calcul complet ----------
  // Deux passes : la première apprend les cartes de la société et repère les pièces voisines (même commerçant, même
  // jour, même montant, même carte de la société) qui n'ont à elles toutes qu'UNE opération possible sur le relevé :
  // c'est donc le même paiement. La seconde refait le calcul en les réunissant.
  function calculer(entree) {
    const r1 = passe(entree, null), ded = r1.deduits;
    const r = Object.keys(ded).length ? passe(entree, ded) : r1;
    delete r.deduits;
    return r;
  }
  function passe(entree, deduits) {
    const fx = entree.fx || {}, decisions = entree.decisions || {};
    const ops = (entree.ops || []).map(lireOp);
    const opParId = {}; ops.forEach((o) => (opParId[o.id] = o));
    const ps = pieces(entree.factures, entree.qualifs, entree.titulaires);
    const ecritures = entree.ecritures || [];
    // 1. Doublons → unités d'achat (une unité = un achat, une ou plusieurs pièces)
    const dd = doublons(ps, decisions, deduits), groupes = dd.groupes;
    const groupeDe = {}; groupes.forEach((g) => g.membres.forEach((m) => (groupeDe[m.id] = g)));
    // Liens déjà posés (pièce jointe à une écriture, par son identifiant ou par son lien Drive). Chacun est contrôlé :
    // une pièce lue qui ne correspond pas au débit (autre montant, autre commerçant) ne justifie pas l'opération —
    // le lien est signalé (« liens ») et l'opération redevient à rapprocher, sauf si l'utilisateur l'a confirmé.
    const utilises = new Set(), piecesUtilisees = new Set(), opDePiece = {}, piecesDeOp = {}, liens = [], opDouteuse = {};
    const parFichier = {}, pieceParId = {}; ps.forEach((p) => { (parFichier[p.fileId] = parFichier[p.fileId] || []).push(p); pieceParId[p.id] = p; });
    const lienOk = decisions.lienOk || {};
    const fichiersDe = (v) => [v.bankFactureId || idDrive(v.receiptUrl)].concat(v.bankFactureIds || []).filter(Boolean);
    // Pièces qu'une écriture justifie. Un fichier ne contient d'ordinaire qu'une pièce. S'il en contient plusieurs,
    // l'écriture nomme les siennes (« bankPieceIds ») ; à défaut (lien posé à la main), ce sont celles que désigne
    // le débit, ou le montant de l'écriture ; et si rien ne les distingue, toutes.
    const visees = (v, ids, o) => {
      const out = [], nommees = (v.bankPieceIds || []).map((id) => pieceParId[id]).filter((p) => p && ids.indexOf(p.fileId) > -1);
      ids.forEach((id) => {
        const L = parFichier[id] || []; if (L.length < 2) { L.forEach((p) => out.push(p)); return; }
        const n = nommees.filter((p) => p.fileId === id); if (n.length) { n.forEach((p) => out.push(p)); return; }
        const A = L.filter((p) => estAchat(p) && p.ttc != null && p.devise), t = Math.round((v.amount || 0) * (1 + (v.vatRate || 0) / 100) * 100);
        const c = o ? A.filter((p) => concorde(p, o)) : A.filter((p) => p.devise === "EUR" && cents(p.ttc) === t);
        (c.length ? c : L).forEach((p) => out.push(p));
      });
      return out;
    };
    ecritures.forEach((v) => {
      const ids = fichiersDe(v); if (!ids.length) return;
      const o = v.bankOpId ? opParId[v.bankOpId] : null;
      if (o && o.montant < 0 && o.n === 1 && !lienOk[o.id]) {
        const P = []; ids.forEach((id) => (parFichier[id] || []).forEach((p) => (groupeDe[p.id] ? groupeDe[p.id].membres : [p]).forEach((m) => { if (P.indexOf(m) < 0) P.push(m); })));
        const A = P.filter((p) => estAchat(p) && p.ttc != null && p.devise);
        if (A.length && !A.some((p) => concorde(p, o))) { const x = { opId: o.id, ecriture: v.id || null, fichier: ids[0], piece: A[0].id }; liens.push(x); opDouteuse[o.id] = x; return; }
      }
      const P = visees(v, ids, o);
      ids.forEach((id) => utilises.add(id));
      P.forEach((p) => { piecesUtilisees.add(p.id); if (v.bankOpId) opDePiece[p.id] = v.bankOpId; });
      if (v.bankOpId) piecesDeOp[v.bankOpId] = P.map((p) => p.id);
    });
    const opJustifiee = new Set(ecritures.filter((v) => v.bankOpId && (v.receiptUrl || v.bankFactureId) && !opDouteuse[v.bankOpId]).map((v) => v.bankOpId));
    // Écritures en double : l'opération jumelle d'une écriture saisie à la main qui porte une pièce est justifiée par elle.
    const dbl = doubles(ecritures, ops, decisions.pasDouble), ecrParId = {}; ecritures.forEach((v) => { if (v.id) ecrParId[v.id] = v; });
    dbl.forEach((d) => {
      const v = ecrParId[d.ecriture]; if (!d.sur || !v || !(v.receiptUrl || v.bankFactureId)) return;
      opJustifiee.add(d.opId); const ids = fichiersDe(v); if (ids.length && !piecesDeOp[d.opId]) piecesDeOp[d.opId] = visees(v, ids, opParId[d.opId]).map((p) => p.id);
    });
    // Couverture des relevés : du premier jour lu au dernier jour commun à tous les comptes.
    const parCompte = {};
    (entree.releves || []).forEach((r) => { if (!r.compte || !r.du || !r.au) return; const c = (parCompte[r.compte] = parCompte[r.compte] || { du: r.du, au: r.au, banque: r.banque || "", periodes: [] }); if (r.du < c.du) c.du = r.du; if (r.au > c.au) c.au = r.au; c.periodes.push(r); });
    const cs = Object.keys(parCompte).map((k) => parCompte[k]);
    const couverture = cs.length ? { du: cs.map((c) => c.du).sort()[0], au: cs.map((c) => c.au).sort()[0] } : null;
    // Relevés manquants : jours qu'aucun relevé d'un compte ne couvre, du début de la période à son dernier relevé
    // (quelques jours d'écart entre deux relevés ne sont qu'un week-end). Tant qu'un relevé manque, on ne peut pas dire
    // qu'un paiement n'y figure pas. Un compte ouvert en cours de période (premier relevé parti d'un solde nul) n'a rien avant.
    const trous = [];
    Object.keys(parCompte).forEach((k) => {
      const c = parCompte[k], L = c.periodes.slice().sort((a, b) => String(a.du).localeCompare(String(b.du)));
      if (jours(L[0].du, couverture.du) > 5 && !(L[0].soldeDebut != null && !cents(L[0].soldeDebut))) trous.push({ compte: k, banque: c.banque, du: couverture.du, au: plusJours(L[0].du, -1) });
      let fin = L[0].au;
      L.slice(1).forEach((r) => { if (jours(r.du, fin) > 5) trous.push({ compte: k, banque: c.banque, du: plusJours(fin, 1), au: plusJours(r.du, -1) }); if (r.au > fin) fin = r.au; });
    });
    const trouDe = (d) => trous.find((t) => d <= t.au && plusJours(d, DELAI) >= t.du) || null;
    const nomBanque = (b) => BANQUES[b] || b || "";
    const lues = cs.map((c) => nomBanque(c.banque)).filter((b, i, a) => b && a.indexOf(b) === i).sort();
    const surReleves = lues.length ? "sur les relevés " + lues.join(" et ") : "sur les comptes de la société";
    ops.forEach((o) => { if (!o.banque && parCompte[o.compte]) o.banque = parCompte[o.compte].banque; });

    const ordre = ordreGarde(utilises);
    groupes.forEach((g) => { g.membres.sort(ordre); g.garder = g.membres[0]; g.copies.forEach((c) => { c.membres.sort(ordre); c.garder = c.membres[0]; }); });
    const unites = []; const vus = new Set();
    ps.filter(estAchat).forEach((p) => {
      if (vus.has(p.id)) return;
      const g = groupeDe[p.id], membres = g ? g.membres.filter(estAchat) : [p];
      membres.forEach((m) => vus.add(m.id));
      const principal = membres.slice().sort(ordre)[0];
      unites.push({ id: principal.id, principal, membres, groupe: g || null });
    });
    const uniteDe = {}, uniteParId = {};
    unites.forEach((u) => { uniteParId[u.id] = u; u.membres.forEach((m) => (uniteDe[m.id] = u)); });
    unites.forEach((u) => {
      const P = u.membres;
      u.date = (P.find((p) => p.nature === "ticket_cb" && p.date) || P.find((p) => p.date) || {}).date || null;   // le ticket de carte porte la date du débit
      u.dates = Array.from(new Set(P.map((p) => p.date).filter(Boolean)));
      u.noms = P.map((p) => p.emetteur).filter(Boolean).join(" ");
      u.carte4 = (P.find((p) => p.carte4) || {}).carte4 || null;
      u.amex = P.some((p) => AMEX.test(p.carte_type || ""));
      u.paiement = (P.find((p) => p.paiement && p.paiement !== "inconnu") || {}).paiement || "inconnu";
      u.avoir = u.principal.nature === "avoir";
      u.tit = P.some((p) => p.tit === "tiers") ? "tiers" : P.some((p) => p.tit === "societe") ? "societe" : P.some((p) => p.tit === "dirigeant") ? "dirigeant" : "inconnu";
      // Montants que la banque a pu débiter : le total de chaque pièce, puis les règlements partiels imprimés.
      const M = [];
      const ajoute = (montant, devise, partiel, lib) => { if (montant == null || !devise) return; if (!M.some((x) => x.devise === devise && egal(x.montant, montant))) M.push({ montant: Math.abs(montant), devise, partiel: !!partiel, lib: lib || "" }); };
      const detail = !!(u.groupe && u.groupe.types.indexOf("detail") > -1), maxi = Math.max.apply(null, P.map((p) => (p.devise === u.principal.devise && p.ttc != null ? cents(p.ttc) : 0)));
      P.forEach((p) => ajoute(p.ttc, p.devise, detail && p.devise === u.principal.devise && cents(p.ttc) < maxi, "Détail"));
      P.forEach((p) => (p.autres_totaux || []).forEach((t) => { if (t && t.montant > 0) ajoute(t.montant, t.devise || p.devise, true, t.libelle); }));
      u.montants = M;
      u.total = M.find((x) => !x.partiel && x.devise === u.principal.devise) || M.find((x) => !x.partiel) || null;
      u.dejaOp = P.map((p) => opDePiece[p.id]).find(Boolean) || null;
      u.dejaUtilise = P.some((p) => piecesUtilisees.has(p.id));
      u.refusOps = new Set(); P.forEach((p) => ((decisions.pasLien || {})[p.fileId] || []).forEach((o) => u.refusOps.add(o)));
    });

    // 2. Candidats stricts : montant identique au centime dans la devise du débit + date concordante.
    // Une opération déjà justifiée (écriture portant une pièce) n'est plus à prendre : elle ne sert qu'à dire
    // « déjà justifiée » à une pièce qui lui correspondrait aussi.
    const rapprochables = ops.filter((o) => (o.type === "carte" || o.type === "prelevement" || o.type === "virement_emis" || o.type === "cheque" || (o.type === "virement_recu")));
    const libres = rapprochables.filter((o) => !opJustifiee.has(o.id));
    const aTraiter = unites.filter((u) => !u.dejaUtilise && u.tit !== "tiers" && u.total);
    function candidat(u, o) {
      if (u.refusOps.has(o.id)) return null;
      if (u.avoir ? !(o.montant > 0) : !(o.montant < 0)) return null;
      if (o.n > 1) return null;
      let m = null;
      for (const x of u.montants) {
        if (x.devise === "EUR" ? (egal(x.montant, o.montant) && (!o.devise || o.devise === "EUR")) : (o.devise === x.devise && egal(x.montant, o.dmontant))) { m = x; break; }
      }
      if (!m) return null;
      const nom = memeNom(u.noms, o.nom) || memeNom(u.noms, o.hay);
      let best = null;
      u.dates.forEach((d) => {
        const dj = o.type === "carte" ? jours(o.tdate, d) : jours(o.date, d);
        const ok = o.type === "carte" ? Math.abs(dj) <= (nom ? 3 : 1) : (dj >= -3 && dj <= (nom ? 62 : 35));
        if (!ok) return;
        const score = (nom ? 100 : 0) + (o.type === "carte" ? 50 - 10 * Math.abs(dj) : 50 - 0.5 * Math.abs(dj)) - (m.partiel ? 5 : 0);
        if (!best || score > best.score) best = { u, o, score, ecartJours: dj, nom, montant: m };
      });
      if (best && m.partiel && !nom) return null;   // un règlement partiel ne vaut qu'avec le nom du commerçant
      return best;
    }
    let paires = [];
    aTraiter.forEach((u) => libres.forEach((o) => { const c = candidat(u, o); if (c) paires.push(c); }));
    const certains = [], prisU = new Set(), prisO = new Set();
    for (let tour = 0; tour < 50; tour++) {
      const P = paires.filter((c) => !prisU.has(c.u.id) && !prisO.has(c.o.id));
      const mU = {}, mO = {};
      P.forEach((c) => { if (!(mU[c.u.id] >= c.score)) mU[c.u.id] = c.score; if (!(mO[c.o.id] >= c.score)) mO[c.o.id] = c.score; });
      const top = P.filter((c) => c.score === mU[c.u.id] && c.score === mO[c.o.id]);
      const nU = {}, nO = {}; top.forEach((c) => { nU[c.u.id] = (nU[c.u.id] || 0) + 1; nO[c.o.id] = (nO[c.o.id] || 0) + 1; });
      let pris = 0;
      top.filter((c) => nU[c.u.id] === 1 && nO[c.o.id] === 1).forEach((c) => { certains.push(c); prisU.add(c.u.id); prisO.add(c.o.id); pris++; });
      if (!pris) {
        // Égalités parfaites : n pièces interchangeables pour n opérations interchangeables (deux cafés identiques le même jour).
        const parSig = {};
        top.forEach((c) => { const s = c.score + "|" + c.o.tdate + "|" + cents(c.o.montant) + "|" + norm(c.o.nom) + "|" + (c.u.date || "") + "|" + norm(c.u.principal.emetteur); (parSig[s] = parSig[s] || []).push(c); });
        Object.keys(parSig).forEach((s) => {
          const g = parSig[s], U = Array.from(new Set(g.map((c) => c.u.id))), O = Array.from(new Set(g.map((c) => c.o.id)));
          if (U.length !== O.length || g.length !== U.length * O.length) return;
          if (U.some((id) => nU[id] !== O.length) || O.some((id) => nO[id] !== U.length)) return;
          const us = U.map((id) => g.find((c) => c.u.id === id).u).sort((a, b) => String(a.principal.heure || "").localeCompare(String(b.principal.heure || "")) || String(a.id).localeCompare(String(b.id)));
          const os = O.map((id) => opParId[id]).sort((a, b) => String(a.id).localeCompare(String(b.id)));
          us.forEach((u, i) => { const c = g.find((x) => x.u.id === u.id && x.o.id === os[i].id); certains.push(Object.assign({}, c, { interchangeable: true })); prisU.add(u.id); prisO.add(os[i].id); pris++; });
        });
      }
      if (!pris) break;
    }
    // Paiements groupés (« 3 PAIEMENTS COFIROUTE ») : exactement n pièces du même commerçant, du même jour, dont la somme est le total.
    const groupesOp = [];
    ops.filter((o) => o.type === "carte" && o.n > 1 && !opJustifiee.has(o.id)).forEach((o) => {
      const cand = aTraiter.filter((u) => !prisU.has(u.id) && !u.avoir && u.total && u.total.devise === "EUR" && u.dates.some((d) => Math.abs(jours(o.tdate, d)) <= 1) && memeNom(u.noms, o.nom));
      const sol = sousEnsembles(cand, o.n, cents(o.montant));
      if (sol.length === 1) { sol[0].forEach((u) => prisU.add(u.id)); prisO.add(o.id); groupesOp.push({ o, unites: sol[0] }); }
      else if (cand.length) cand.forEach((u) => paires.push({ u, o, score: 1, ecartJours: 0, nom: true, montant: u.total, groupe: true }));
    });

    // Règlements en plusieurs fois (acompte + solde, un débit par billet) : les autres montants imprimés sur la pièce,
    // retrouvés au centime chez le même commerçant.
    const plus = {};
    aTraiter.forEach((u) => {
      const c0 = certains.find((c) => c.u.id === u.id); if (!c0) return;
      u.montants.filter((x) => x.partiel && x !== c0.montant).forEach((x) => {
        const o = libres.find((o) => !prisO.has(o.id) && o.n === 1 && o.montant < 0 && (x.devise === "EUR" ? egal(x.montant, o.montant) && (!o.devise || o.devise === "EUR") : o.devise === x.devise && egal(x.montant, o.dmontant)) && (memeNom(u.noms, o.nom) || memeNom(u.noms, o.hay)) && u.dates.some((d) => Math.abs(jours(o.type === "carte" ? o.tdate : o.date, d)) <= 5));
        if (o) { prisO.add(o.id); (plus[u.id] = plus[u.id] || []).push({ o, montant: x }); }
      });
    });

    // 3. Cartes : apprises des liens certains (carte de la société) ; les autres sont personnelles.
    const cartes = {};
    certains.forEach((c) => { const k = c.u.carte4; if (k && c.o.type === "carte") { const x = (cartes[k] = cartes[k] || { n: 0, banques: {} }); x.n++; x.banques[c.o.banque] = (x.banques[c.o.banque] || 0) + 1; } });
    const amexSociete = certains.some((c) => c.o.type === "carte" && c.u.amex);   // aucune carte American Express sur les comptes, sauf preuve du contraire
    ops.forEach((o) => { if (o.carte4) { const x = (cartes[o.carte4] = cartes[o.carte4] || { n: 0, banques: {} }); x.n++; x.banques[o.banque] = (x.banques[o.banque] || 0) + 1; } });
    const cartesPerso = new Set((entree.cartesPerso || []).map(String));

    // 4. Propositions (à confirmer) pour les pièces restantes
    const propositions = [];
    const opsRestantes = () => libres.filter((o) => !prisO.has(o.id));
    aTraiter.filter((u) => !prisU.has(u.id)).forEach((u) => {
      const liste = [];
      paires.filter((c) => c.u.id === u.id && !prisO.has(c.o.id)).forEach((c) => liste.push({ o: c.o, raison: c.groupe ? "Compris dans un paiement groupé du même commerçant" : "Montant identique, mais une autre pièce ou une autre opération prétend au même lien", force: 3, montant: c.montant }));
      opsRestantes().forEach((o) => {
        if (u.refusOps.has(o.id) || liste.some((x) => x.o.id === o.id) || (u.avoir ? !(o.montant > 0) : !(o.montant < 0)) || o.n > 1) return;
        const nom = memeNom(u.noms, o.nom) || memeNom(u.noms, o.hay);
        const dj = Math.min.apply(null, u.dates.map((d) => Math.abs(jours(o.type === "carte" ? o.tdate : o.date, d))));
        const t = u.total;
        // a. montant identique, date plus éloignée
        if (u.montants.some((x) => (x.devise === "EUR" ? egal(x.montant, o.montant) && (!o.devise || o.devise === "EUR") : o.devise === x.devise && egal(x.montant, o.dmontant)) && (!x.partiel || nom)) && dj <= (nom ? 75 : 20)) { liste.push({ o, raison: "Montant identique, date éloignée de " + dj + " jour" + (dj > 1 ? "s" : ""), force: nom ? 3 : 2, montant: t }); return; }
        // b. pièce en devise, débit en euros sans montant d'origine : conversion au taux du jour du paiement (± marge de la banque)
        if (t.devise !== "EUR" && !o.devise && dj <= 3 && nom && o.type === "carte") {
          const c = enEuros(fx, t.montant, t.devise, o.tdate); if (c) { const r = Math.abs(o.montant) / c.eur; if (r >= 0.97 && r <= 1.05) { liste.push({ o, raison: "Même commerçant ; converti au taux du " + c.dateTaux + " : " + c.eur.toFixed(2) + " € (écart " + ((r - 1) * 100).toFixed(1) + " %)", force: 2, montant: t, conversion: c }); return; } }
        }
        // c. même commerçant, même jour, montant débité supérieur (pourboire) ou très proche
        if (nom && dj <= 1 && t.devise === "EUR" && !o.devise) {
          const r = Math.abs(o.montant) / t.montant;
          if (r > 1 && r <= 1.3) liste.push({ o, raison: "Même commerçant, même jour : débit supérieur de " + (Math.abs(o.montant) - t.montant).toFixed(2) + " € (pourboire ?)", force: 2, montant: t });
        }
      });
      if (liste.length) { liste.sort((a, b) => b.force - a.force); propositions.push({ u, candidats: liste.slice(0, 4) }); }
    });

    // Pièce sans lien dont le montant et la date désignent une opération déjà prise par une autre pièce (dans ce
    // calcul ou par une écriture) : le même achat (un reçu puis sa facture, le ticket de l'horodateur puis le reçu
    // de carte) ou un autre paiement. À l'utilisateur de le dire ; d'ici là elle n'est comptée ni comme rapprochée
    // ni comme payée personnellement — que les noms concordent ou non : le débit figure au relevé.
    const tenuPar = {};
    certains.forEach((c) => (tenuPar[c.o.id] = c.u)); groupesOp.forEach((g) => (tenuPar[g.o.id] = g.unites[0]));
    Object.keys(plus).forEach((id) => plus[id].forEach((x) => (tenuPar[x.o.id] = uniteParId[id])));
    Object.keys(piecesDeOp).forEach((op) => { if (!tenuPar[op]) tenuPar[op] = piecesDeOp[op].map((id) => uniteDe[id]).find(Boolean) || null; });
    const prises = rapprochables.filter((o) => prisO.has(o.id) || opJustifiee.has(o.id)), memoDeja = {}, pasDoublon = decisions.pasDoublon || {};
    const dejaDe = (u) => {
      if (!(u.id in memoDeja)) memoDeja[u.id] = prises.map((o) => candidat(u, o)).filter((c) => {
        if (!c) return false; const t = tenuPar[c.o.id];
        return !(t === u || (t && pasDoublon[paire(u.principal.id, t.principal.id)]));
      }).sort((a, b) => b.score - a.score)[0] || null;
      return memoDeja[u.id];
    };

    // Débit sans pièce du même commerçant, aux mêmes dates mais d'un autre montant (deux tickets pour un seul débit,
    // pourboire, frais) : l'achat figure peut-être au relevé. Dans le doute, la pièce n'est pas dite payée personnellement.
    const voisine = (u) => libres.filter((o) => !prisO.has(o.id) && !u.refusOps.has(o.id) && o.n === 1 && (u.avoir ? o.montant > 0 : o.montant < 0) && (memeNom(u.noms, o.nom) || memeNom(u.noms, o.hay))
      && u.dates.some((d) => { const dj = jours(o.type === "carte" ? o.tdate : o.date, d); return o.type === "carte" ? Math.abs(dj) <= 3 : dj >= -3 && dj <= 10; }))
      .sort((a, b) => Math.abs(cents(a.montant) - cents(u.total.montant)) - Math.abs(cents(b.montant) - cents(u.total.montant)) || String(a.id).localeCompare(String(b.id)))[0] || null;

    // 5. Statut de chaque unité
    const propDe = {}; propositions.forEach((p) => (propDe[p.u.id] = p));
    const certainDe = {}; certains.forEach((c) => (certainDe[c.u.id] = c)); groupesOp.forEach((g) => g.unites.forEach((u) => (certainDe[u.id] = { u, o: g.o, groupe: true, unites: g.unites, nom: true, ecartJours: 0, montant: u.total })));
    const resultat = [];
    unites.forEach((u) => {
      const r = { id: u.id, fichiers: u.membres.map((m) => m.fileId).filter((x, i, a) => a.indexOf(x) === i), pieces: u.membres.map((m) => m.id), principal: u.principal.id, date: u.date, total: u.total, tit: u.tit };
      const eur = u.total ? enEuros(fx, u.total.montant, u.total.devise, u.date) : null;
      if (eur && u.total.devise !== "EUR") r.conversion = eur;
      // « Dépense personnelle » : la décision vaut pour l'achat, quelle que soit celle de ses pièces qui la porte.
      const dc = decisions.cca || {}, mc = u.membres.find((m) => dc[m.id] !== undefined), cca = mc ? dc[mc.id] : undefined;
      if (u.dejaUtilise) { r.statut = "relie"; r.opId = u.dejaOp; }
      else if (u.tit === "tiers") { r.statut = "tiers"; r.raison = "Pièce au nom de " + (u.principal.destinataire || "un tiers"); }
      else if (!u.total || !u.date) { r.statut = "illisible"; r.raison = "Montant, devise ou date non lisible : à saisir à la main"; }
      else if (!cents(u.total.montant)) { r.statut = "sans_objet"; r.raison = "Montant nul : rien à rapprocher"; }
      else if (certainDe[u.id]) {
        const c = certainDe[u.id]; r.statut = "certain"; r.opId = c.o.id; r.banque = c.o.banque; r.ecartJours = c.ecartJours; r.nomConcorde = !!c.nom;
        r.raison = c.groupe ? "Paiement groupé : la somme des pièces du jour est le total débité" : (c.montant.partiel ? "Règlement partiel imprimé sur la pièce (" + c.montant.montant.toFixed(2) + " " + c.montant.devise + ")" : "Montant identique au centime") + (c.montant.devise !== "EUR" ? " en " + c.montant.devise : "") + (c.ecartJours ? ", date à " + Math.abs(c.ecartJours) + " j" : ", même date") + (c.nom ? ", même commerçant" : "");
        if (c.montant.devise !== "EUR") r.debitEur = Math.abs(c.o.montant);
        if (c.groupe) r.groupe = c.unites.map((x) => x.id);                    // à relier ensemble : une seule écriture pour toutes
        if (opDouteuse[c.o.id]) r.remplace = opDouteuse[c.o.id].fichier;       // l'opération porte aujourd'hui une pièce qui ne lui correspond pas
      }
      else if (cca === false) { r.statut = "ecarte"; }
      else if (propDe[u.id]) { r.statut = "propose"; r.candidats = propDe[u.id].candidats.map((x) => ({ opId: x.o.id, raison: x.raison, force: x.force, conversion: x.conversion || null })); }
      else if (couverture && u.date > plusJours(couverture.au, -DELAI)) { r.statut = "attente"; r.raison = "Postérieure au dernier relevé lu (" + couverture.au + ")"; }
      else if (couverture && u.date < couverture.du) { r.statut = "anterieur"; r.raison = "Antérieure au premier relevé lu (" + couverture.du + ")"; }
      else if (dejaDe(u)) { const c = dejaDe(u), t = tenuPar[c.o.id]; r.statut = "deja"; r.opId = c.o.id; if (t) r.avec = t.id; r.raison = "Une seule opération de ce montant sur les comptes, et elle est déjà justifiée par une autre pièce"; }
      else if (trouDe(u.date)) { const t = trouDe(u.date); r.statut = "attente"; r.manque = t; r.raison = "Relevé " + nomBanque(t.banque) + " manquant du " + t.du + " au " + t.au; }
      else {
        const k = u.carte4, connue = k && cartes[k] && cartes[k].n > 0 && !cartesPerso.has(k);
        // La règle : payée, et absente des relevés de la société → réglée personnellement (compte courant d'associé).
        const absente = () => {
          const o = voisine(u); r.statut = "cca"; r.sur = !o;
          if (o) { r.voisine = o.id; r.raison = "Le relevé " + nomBanque(o.banque) + " porte un débit de " + virgule(o.montant) + " € du même commerçant le " + (o.type === "carte" ? o.tdate : o.date) + " : même achat ?"; }
          else r.raison = (k ? "Carte ••" + k + " : aucun débit" : "Aucun débit") + " de ce montant " + surReleves;
        };
        if (connue) { r.statut = "introuvable"; r.raison = "Payée avec la carte ••" + k + " de la société, mais aucune opération au même montant : à vérifier"; }
        else if (u.paiement === "especes") { r.statut = "cca"; r.sur = true; r.raison = "Payée en espèces"; }
        else if (k && cartesPerso.has(k)) { r.statut = "cca"; r.sur = true; r.raison = "Payée avec la carte personnelle ••" + k; }
        else if (u.amex && !amexSociete) { r.statut = "cca"; r.sur = true; r.raison = "Payée par carte American Express" + (k ? " ••" + k : "") + " : les comptes de la société n'en ont pas"; }
        else if (k) absente();
        else if (u.principal.nature === "facture" && (u.paiement === "inconnu" || u.paiement === "virement" || u.paiement === "prelevement" || u.paiement === "cheque")) { r.statut = "sans_paiement"; r.raison = "Aucun paiement trouvé sur les comptes de la société"; }
        else absente();
      }
      // Paiement, cette année, d'une facture d'un exercice déjà clos : elle a pu entrer dans le compte courant de cet exercice.
      const ex = Number((u.membres.find((m) => m.exercice) || {}).exercice) || 0;
      if (r.statut === "cca" && ex && couverture && ex < Number(couverture.du.slice(0, 4))) { r.sur = false; r.exercice = ex; r.raison = "Règle une facture de " + ex + " : à passer en compte courant seulement si elle n'y figure pas déjà au titre de " + ex; }
      if (cca === true && r.statut !== "certain" && r.statut !== "relie") { r.statut = "cca"; r.sur = true; r.raison = "Confirmée payée personnellement"; }
      if (r.statut === "cca" && eur) { r.eur = eur.eur; if (u.avoir) r.avoir = true; }
      if (plus[u.id]) r.opsPlus = plus[u.id].map((x) => x.o.id);
      resultat.push(r);
    });
    // Frais de change rattachés à leur achat (même montant d'origine, même jour ou lendemain).
    const frais = {};
    ops.filter((o) => o.type === "frais_devise" && o.dmontant != null).forEach((f) => {
      const p = ops.filter((o) => o.type === "carte" && o.compte === f.compte && o.devise === f.devise && egal(o.dmontant, f.dmontant) && Math.abs(jours(f.date, o.date)) <= 4).sort((a, b) => Math.abs(jours(f.date, a.date)) - Math.abs(jours(f.date, b.date)))[0];
      if (p) frais[f.id] = p.id;
    });
    // Opérations qui attendent une pièce et n'en ont trouvé aucune.
    const opsSansPiece = libres.filter((o) => (o.type === "carte" || o.type === "prelevement" || o.type === "cheque") && o.montant < 0 && !prisO.has(o.id) && !opJustifiee.has(o.id)).map((o) => o.id);
    function deduire() {
      const out = {}; if (deduits) return out;
      const cle = (a, b) => [a, b].sort().join("|");
      const dansReleves = (u) => couverture && u.date && u.date >= couverture.du && u.date <= plusJours(couverture.au, -DELAI) && !trouDe(u.date);
      const opsDe = (u) => Array.from(new Set(paires.filter((c) => c.u.id === u.id && !c.groupe).map((c) => c.o.id)));
      dd.voisins.forEach((v) => {
        const A = uniteDe[v[0]], B = uniteDe[v[1]]; if (!A || !B || A === B) return;
        const k = A.carte4; if (!k || k !== B.carte4 || !cartes[k] || !cartes[k].n || cartesPerso.has(k)) return;
        if (!dansReleves(A) || !dansReleves(B)) return;
        const oa = opsDe(A), ob = opsDe(B); if (oa.length !== 1 || ob.length !== 1 || oa[0] !== ob[0]) return;
        const pris = certains.find((c) => c.o.id === oa[0]); if (pris && pris.u !== A && pris.u !== B) return;
        out[cle(v[0], v[1])] = "Même paiement : une seule opération de ce montant ce jour-là sur la carte ••" + k + " de la société";
      });
      return out;
    }
    // Même achat ? La pièce et celle qui tient l'opération viennent du même commerçant, à quelques jours d'écart.
    const doutesAchat = [];
    resultat.forEach((r) => {
      if (r.statut !== "deja" || !r.avec) return; const u = uniteParId[r.id], t = uniteParId[r.avec]; if (!u || !t) return;
      const ecart = Math.min.apply(null, [].concat.apply([], u.dates.map((a) => t.dates.map((b) => Math.abs(jours(a, b))))));
      if (ecart <= (memeNom(u.noms, t.noms) ? 15 : 1)) doutesAchat.push({ a: u.principal.id, b: t.principal.id, type: "achat", raison: "Même achat ? Une seule opération de ce montant sur les comptes de la société" });
    });
    // Copies à ranger. Un fichier qui contient plusieurs pièces n'est une copie que s'il est identique au fichier
    // gardé, ou si chacune de ses pièces a son double, gardé, dans un autre fichier : le ranger ne doit rien faire perdre.
    const couverte = {}, identique = {};
    groupes.forEach((g) => g.copies.forEach((c) => c.membres.forEach((m) => { if (m.fileId === c.garder.fileId) return; couverte[m.id] = true; if (c.identiques) identique[m.fileId] = true; })));
    const rangeable = (f) => !!identique[f] || (parFichier[f] || []).filter((p) => p.justificatif).every((p) => couverte[p.id]);
    const copies = [], vuesCopies = new Set();
    groupes.forEach((g) => g.copies.forEach((c) => {
      const autres = c.membres.slice(1).map((m) => m.fileId).filter((f, i, a) => f !== c.garder.fileId && a.indexOf(f) === i && rangeable(f));
      const k = c.garder.fileId + ">" + autres.slice().sort().join(",");
      if (!autres.length || vuesCopies.has(k)) return;
      vuesCopies.add(k); copies.push({ garder: c.garder.fileId, autres, sur: c.sur, identiques: c.identiques, raison: c.identiques ? "Même fichier" : c.raison });
    }));
    // Deux pièces qui se ressemblent sans rien pour trancher : tant que le doute n'est pas levé, aucune des deux
    // n'est passée d'office en compte courant — la même dépense y entrerait deux fois.
    const doutes = grappes(dd.doutes.concat(doutesAchat), uniteDe), resParId = {};
    resultat.forEach((r) => (resParId[r.id] = r));
    doutes.forEach((g) => g.unites.forEach((id) => { const r = resParId[id]; if (r && r.statut === "cca" && r.sur) { r.sur = false; r.doublon = true; r.raison = "Ressemble à une autre pièce : dis d'abord, dans Doublons, si c'est le même achat"; } }));
    return {
      couverture, trous, cartes, unites: resultat, frais, opsSansPiece, liens, ecrituresDoubles: dbl,
      // Doublons : copies d'une même pièce — on en garde une, les autres peuvent être rangées à part.
      doublons: copies,
      // Achats documentés par plusieurs pièces différentes (facture + reçu, note + ticket de carte, détail d'une facture) : tout est gardé.
      achats: groupes.filter((g) => g.types.some((t) => t === "achat" || t === "detail")).map((g) => ({ principal: g.garder.fileId, fichiers: g.membres.map((m) => m.fileId).filter((f, i, a) => a.indexOf(f) === i), raison: (g.liens.find((l) => l.type === "achat" || l.type === "detail") || {}).raison || "" })),
      // Pièces qui se ressemblent sans rien pour trancher (ni numéro ni heure) : à confirmer par l'utilisateur.
      doutes,
      deduits: deduire(),
      nombres: compter(resultat),
    };
  }
  // Doutes réunis par grappes d'achats : une question par grappe, pas une par paire.
  function grappes(doutes, uniteDe) {
    const par = {}; const find = (x) => (par[x] === x || par[x] == null ? (par[x] = x) : (par[x] = find(par[x])));
    const L = doutes.map((d) => ({ d, ua: uniteDe[d.a], ub: uniteDe[d.b] })).filter((x) => x.ua && x.ub && x.ua !== x.ub);
    L.forEach((x) => (par[find(x.ua.id)] = find(x.ub.id)));
    const G = {};
    L.forEach((x) => { const g = (G[find(x.ua.id)] = G[find(x.ua.id)] || { unites: [], paires: [], raison: x.d.raison, type: x.d.type || "copie" }); [x.ua.id, x.ub.id].forEach((id) => { if (g.unites.indexOf(id) < 0) g.unites.push(id); }); const k = [x.d.a, x.d.b].sort().join("|"); if (g.paires.indexOf(k) < 0) g.paires.push(k); });
    return Object.keys(G).map((k) => G[k]);
  }
  function compter(rs) { const n = {}; rs.forEach((r) => (n[r.statut] = (n[r.statut] || 0) + 1)); return n; }
  // Sous-ensembles de n unités dont la somme des totaux (en centimes) vaut la cible.
  function sousEnsembles(us, n, cible) {
    const out = [];
    (function rec(i, pris, somme) {
      if (out.length > 1) return;
      if (pris.length === n) { if (somme === cible) out.push(pris.slice()); return; }
      if (i >= us.length || somme > cible) return;
      pris.push(us[i]); rec(i + 1, pris, somme + cents(us[i].total.montant)); pris.pop(); rec(i + 1, pris, somme);
    })(0, [], 0);
    // deux solutions faites des mêmes montants sont équivalentes
    if (out.length > 1 && out.every((s) => s.map((u) => cents(u.total.montant)).sort().join() === out[0].map((u) => cents(u.total.montant)).sort().join())) return [out[0]];
    return out;
  }
  return { calculer, lireOp, taux, enEuros, memeNom, titulaire, reglesTitulaires, pieces, doublons, doubles, idDrive, VERSION: 4 };
});
