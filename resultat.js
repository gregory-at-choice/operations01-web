/* choice — Finances → Compte de résultat.
 *
 * Ce que chaque écriture apporte au résultat. Une écriture donne un ou plusieurs « postes » :
 *   { v, cle, nature, montant, note, exclu, doublon, reglement, lien }
 * nature : "produit" | "charge" : compté dans le résultat ; le montant est signé (un remboursement de charge est négatif) ;
 *          "bilan"              : hors résultat ;
 *          "attente"            : encaissement du relevé sans facture émise : hors résultat tant qu'il n'est pas qualifié.
 * exclu = "doublon" : la même dépense est déjà comptée par une autre écriture ; affichée barrée, non comptée, à confirmer.
 *
 * Règles, dans l'ordre :
 *   - un achat immobilisé est hors résultat (seules ses dotations entrent dans les charges) ;
 *   - un virement entre deux comptes de la société (même montant, sens opposés, à 5 jours) est hors résultat ;
 *   - un encaissement du relevé qui règle une facture émise est hors résultat : la facture est déjà comptée ;
 *   - la catégorie donne la nature ; une catégorie sans nom ne compte pas ;
 *   - un encaissement classé dans une catégorie de charges est un remboursement (charge négative) s'il porte une pièce,
 *     vient d'une carte ou d'un fournisseur connu ; sinon, comme un encaissement du relevé sans catégorie, il attend
 *     d'être qualifié ;
 *   - une échéance de prêt : le capital amorti est hors résultat, intérêts et assurance sont des charges ;
 *   - une dépense saisie à la main ou depuis sa facture (ou notée payée par l'associé), et la même dépense importée du
 *     relevé : une seule est comptée ; une opération qui n'est plus sur le relevé de son compte ne l'est pas.
 * Ce fichier est chargé avant app.js : il n'utilise les fonctions de l'app qu'au moment de l'affichage.
 */
"use strict";

let cdrCache = null;
let cdrOuverts = {};          // lignes dépliées : "nature|clé" → true

const CDR_ENC = "Encaissements de factures émises", CDR_CAPITAL = "Emprunts : capital remboursé", CDR_SANSCAT = "À catégoriser";
// Parts d'une échéance de prêt lues sur le relevé : chacune dans sa catégorie.
const CDR_INTERETS = "Intérêts bancaires", CDR_ASSURANCE = "Assurances";
const cdrCents = (x) => Math.round((Number(x) || 0) * 100);
const cdrArrondi = (x) => Math.round((Number(x) || 0) * 100) / 100;
const cdrJour = (v) => String(v.startDate || "").slice(0, 10);
const cdrPaye = (v) => String(v.paymentDate || v.startDate || "").slice(0, 10);
const cdrEcart = (a, b) => (a && b ? Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000) : 9999);   // b − a, en jours
// Nature d'une catégorie ; une catégorie sans nom n'en a pas (l'écriture est « à catégoriser »).
function cdrNatCat(name) { if (!name) return null; const c = state.categories.find((x) => x.name === name); return c ? catNature(c) : null; }
// Montant imprimé sur le relevé après un libellé : « CAPITAL AMORTI : 1 234,56 ».
function cdrMontantDe(detail, lbl) { const m = new RegExp(lbl + "\\s*:\\s*([\\d\\s.]*\\d,\\d{2})").exec(String(detail || "")); return m ? Number(m[1].replace(/[\s.]/g, "").replace(",", ".")) : null; }
function cdrPret(v) { const d = v.bankDetail || "", capital = cdrMontantDe(d, "CAPITAL AMORTI"); return capital == null ? null : { capital, interets: cdrMontantDe(d, "INTERETS"), assurance: cdrMontantDe(d, "ASSURANCE") }; }
// Tiers d'une écriture du relevé : la contrepartie imprimée, sinon le libellé sans « Virement de », « Carte »…
function cdrTiers(v) { return bankCounterparty({ detail: v.bankDetail || "" }) || String(v.title || "").replace(/^(Carte|Prélèvement|Virement (de|à)|Remise)\s+/i, ""); }
// Noms de la société (sociétés du Groupe, titulaires des comptes), normalisés.
function cdrMiens() { return [].concat(state.companies.map((c) => c.name), ((banqueStore && banqueStore.comptes) || []).map((c) => c.titulaire)).map(normName).filter((x, i, a) => x.length >= 3 && a.indexOf(x) === i); }
const CDR_MOTS_VIDES = /^(CARTE|PAIEMENT|PRELEVEMENT|VIREMENT|REMISE|FACTURE|FRANCE|EUROPE|SERVICE|SERVICES|GROUPE|SOCIETE|INTERNATIONAL)$/;
const cdrMots = (s) => normName(s).split(" ").filter((w) => w.length >= 4 && !/\d/.test(w) && !CDR_MOTS_VIDES.test(w));
// Client d'une facture émise : sa catégorie de produit, le nom après le numéro (« 12345 - Client »), son contact.
function cdrClient(v) {
  if (cdrNatCat(v.categoryName) === "produit") return v.categoryName;
  const m = /^\s*\d{5}\s*-\s*(.+)$/.exec(v.title || ""); if (m) return m[1];
  const ct = v.contactId && state.contacts.find((c) => c.id === v.contactId);
  return (ct && (ct.organization || contactName(ct))) || "";
}

// ---- Encaissements du relevé qui règlent une facture émise ----
// Le virement cite le numéro de la facture ; à défaut, même montant TTC au centime, reçu après la date de la facture,
// au nom du client (sûr), ou seule facture possible sans autre nom sur le relevé (probable). Une facture n'est réglée qu'une fois.
function cdrReglements(L) {
  const F = L.filter((v) => v.direction === "recette" && !v.bankOpId && (v.amount || 0) > 0 && (cdrNatCat(v.categoryName) || "produit") === "produit");
  // Encaissements importés du relevé ; une facture émise déjà reliée à son virement (elle porte son numéro) n'en est pas un.
  const B = L.filter((v) => v.direction === "recette" && v.bankOpId && !invoiceNumberOf(v) && (v.amount || 0) > 0).sort((a, b) => cdrPaye(a).localeCompare(cdrPaye(b)));
  const parNum = {}; F.forEach((f) => { const n = invoiceNumberOf(f); if (n && !parNum[n]) parNum[n] = f; });
  const nums = Object.keys(parNum).map(Number), out = {}, pris = new Set();
  B.forEach((b) => {
    const hay = (b.title || "") + " " + (b.bankDetail || ""), re = /\b(\d{5})\b/g; let m, cite = "";
    while ((m = re.exec(hay))) {
      const n = numRemplacant(m[1]), f = parNum[n];   // une facture remplacée renvoie à la nouvelle
      if (f && !pris.has(f.id)) { out[b.id] = { f, sur: true, raison: "le virement cite la facture " + m[1] + (n !== m[1] ? ", remplacée par la " + n : "") }; pris.add(f.id); return; }
      // Un numéro voisin de ceux de vos factures : une facture qui n'est pas (encore) dans l'app.
      if (!f && !cite && nums.some((k) => Math.abs(k - Number(m[1])) <= 100)) cite = m[1];
    }
    if (cite) out[b.id] = { f: null, cite };
  });
  B.forEach((b) => {
    if (out[b.id]) return;
    const t = cdrCents(invTTC(b)), d = cdrPaye(b), tiers = cdrTiers(b);
    const C = F.filter((f) => !pris.has(f.id) && cdrCents(invTTC(f)) === t && (!cdrJour(f) || cdrJour(f) <= d)).sort((x, y) => cdrJour(x).localeCompare(cdrJour(y)));
    const nommees = C.filter((f) => clientNameMatches(cdrClient(f), tiers));
    if (nommees.length) { out[b.id] = { f: nommees[0], sur: true, raison: "même montant TTC, au nom de " + cdrClient(nommees[0]) }; pris.add(nommees[0].id); return; }
    if (C.length === 1 && !cdrMots(tiers).length) { out[b.id] = { f: C[0], sur: false, raison: "même montant TTC ; c'est la seule facture possible" }; pris.add(C[0].id); }
  });
  return out;
}

// ---- Virements entre deux comptes de la société ----
function cdrInternes(L) {
  const miens = cdrMiens(), mien = (v) => { const w = normName(cdrTiers(v)); return !!w && miens.some((m) => w === m || w.indexOf(m + " ") === 0); };
  const D = L.filter((v) => v.bankOpId && v.direction === "depense"), R = L.filter((v) => v.bankOpId && v.direction === "recette"), out = {};
  D.forEach((d) => {
    const r = R.find((x) => !out[x.id] && x.bankCompte && d.bankCompte && x.bankCompte !== d.bankCompte && cdrCents(invTTC(x)) === cdrCents(invTTC(d))
      && Math.abs(cdrEcart(cdrPaye(d), cdrPaye(x))) <= 5 && (mien(d) || mien(x)));
    if (r) { out[d.id] = r; out[r.id] = d; }
  });
  return out;
}

// ---- Dépenses comptées deux fois ----
// A : saisie à la main ou depuis sa facture, payée par le compte de la société, sans opération du relevé.
// B : opération du relevé importée. Même TTC au centime, B de 3 jours avant à 7 jours après A ; ou, si même catégorie
// ou même fournisseur, jusqu'à 45 jours après (un avis de loyer prélevé le mois suivant) ou jusqu'à 20 jours avant
// (une quittance émise après le prélèvement du mois). Une saisie qui reprend les
// intérêts ou l'assurance d'une échéance de prêt du relevé (à 10 jours) fait aussi double emploi : l'échéance les compte.
// Montant à quelques centimes près (une saisie arrondie, une TVA recalculée) : 15 centimes, ou 1 % du montant.
// Alors, et pour une dépense notée payée par l'associé, il faut de plus le même fournisseur ou la même catégorie, à une
// semaine au plus ; l'écriture du relevé est gardée (son montant est celui payé), l'autre écartée.
// La même catégorie ne suffit pas si chacune a son propre reçu, lu, de deux commerçants sans rien de commun.
// C : opération du relevé importée d'une lecture antérieure, qui n'est plus sur le relevé actuel du même compte couvrant
// sa date : le relevé actuel compte déjà ce paiement (souvent autrement découpé : « 3 PAIEMENTS COFIROUTE »).
// Chaque écriture n'entre que dans une paire, la plus proche. « ed:A|opération » (Rapprochement) : pas un doublon.
const cdrProche = (x, y) => { const d = Math.abs(x - y); return d > 0 && d <= Math.max(15, Math.round(Math.max(x, y) / 100)); };
function cdrDoublons(L, internes) {
  const dec = rapDec(), ttc = (v) => cdrCents(invTTC(v)), compte = (v) => { const n = cdrNatCat(v.categoryName); return n !== "bilan" && n !== "produit" && !invImmo(v); };
  const A = L.filter((v) => !v.bankOpId && v.direction === "depense" && ["compte", "associe"].indexOf(v.payMode || "compte") > -1 && v.status === "payee" && !v.provisoire && ttc(v) > 0 && compte(v));
  const B0 = L.filter((v) => v.bankOpId && v.direction === "depense" && !internes[v.id] && compte(v));
  const rels = typeof banqueReleves === "function" ? banqueReleves().filter((r) => r.compte && r.du && r.au) : [];
  const ids = rels.length ? new Set(banqueOps().map((o) => o.id)) : null;
  const paires = [], absentes = new Set(), emDe = (v) => (typeof factureEmetteurDe === "function" ? factureEmetteurDe(v) : "");
  if (ids) B0.forEach((b) => {
    if (ids.has(b.bankOpId) || dec["ed:" + b.id + "|" + b.bankOpId]) return;
    const j = cdrJour(b), r = j && rels.find((x) => x.compte === b.bankCompte && x.du <= j && j <= x.au);
    if (r) { absentes.add(b.id); paires.push({ a: b, b, dj: 0, type: "absente", releve: r, garder: null, ecarter: b, cle: "abs:" + b.id }); }
  });
  const B = B0.filter((b) => !absentes.has(b.id));
  A.forEach((a) => {
    const da = cdrPaye(a), emA = emDe(a), motsA = new Set(cdrMots((a.title || "") + " " + emA));
    const numA = (/(\d{9,})/.exec(a.title || "") || [])[1] || "", asso = a.payMode === "associe";
    const pretA = /pr[eê]t|emprunt|int[ée]r[eê]t|assurance/i.test((a.title || "") + " " + (a.categoryName || ""));
    B.forEach((b) => {
      if (dec["ed:" + a.id + "|" + b.bankOpId]) return;
      const dj = cdrEcart(da, cdrPaye(b)), p = cdrPret(b);
      if (p) {
        const numB = (/(\d{9,})/.exec(b.title || "") || [])[1] || "";
        if (asso || !pretA || Math.abs(dj) > 10 || (numA && numB && numA.slice(-6) !== numB.slice(-6))) return;
        const part = [["interets", "intérêts"], ["assurance", "assurance"]].find(([k]) => p[k] != null && cdrCents(p[k]) === ttc(a));
        if (part) paires.push({ a, b, dj, type: "pret", part: part[1], garder: b, ecarter: a, cle: b.id + ":" + part[0] });
        return;
      }
      const meme = ttc(b) === ttc(a);
      if (!meme && !cdrProche(ttc(a), ttc(b))) return;
      const proche = dj >= -3 && dj <= 7;
      // Même catégorie ne suffit pas quand chacune a son propre reçu, de deux commerçants différents : deux achats distincts.
      const emB = emDe(b), commun = cdrMots((b.title || "") + " " + (b.bankDetail || "") + " " + emB).some((w) => motsA.has(w));
      const lie = commun || (a.categoryName && a.categoryName === b.categoryName && !(cdrMots(emA).length && cdrMots(emB).length));
      if (asso || !meme) { if (proche && lie) paires.push({ a, b, dj, type: asso ? "associe" : "proche", garder: b, ecarter: a, cle: b.id }); return; }
      const loin = ((dj > 7 && dj <= 45) || (dj < -3 && dj >= -20)) && lie;
      if (proche || loin) paires.push({ a, b, dj, type: "releve", garder: a, ecarter: b, cle: b.id });
    });
  });
  // D'abord les opérations absentes du relevé, puis les paires au centime (la plus proche), enfin les montants voisins.
  const rang = (p) => (p.type === "absente" ? 0 : p.type === "pret" || p.type === "releve" ? 1 : 2);
  paires.sort((x, y) => rang(x) - rang(y) || Math.abs(x.dj) - Math.abs(y.dj) || (x.type === "pret" ? -1 : 1));
  const pa = new Set(), pb = new Set();
  return paires.filter((p) => { if (pa.has(p.a.id) || pb.has(p.cle)) return false; pa.add(p.a.id); pb.add(p.cle); return true; });
}
// Émetteur lu sur la pièce d'une écriture (rapprochement), pour reconnaître le fournisseur.
function factureEmetteurDe(v) {
  const R = typeof rapCalcul === "function" ? rapCalcul() : null; if (!R || !R.P) return "";
  const id = v.bankFactureId; if (!id) return "";
  const p = Object.keys(R.P).map((k) => R.P[k]).find((x) => x.fileId === id);
  return (p && p.emetteur) || "";
}
// Un encaissement classé dans une charge est un remboursement s'il porte une pièce (avoir), vient d'une carte
// (remboursement d'un achat par carte) ou d'un fournisseur dont la société a payé au moins autant : on ne rembourse
// pas plus qu'on n'a payé (un client cité dans le libellé d'un repas n'est pas un fournisseur qui rembourse).
// `fournisseurs` : mot du nom → total TTC payé.
function cdrRembourse(v, fournisseurs) {
  if (v.receiptUrl || v.bankFactureId) return true;
  if (/^Carte\b/i.test(v.title || "")) return true;
  return cdrMots(cdrTiers(v)).some((w) => (fournisseurs.get(w) || 0) + 0.005 >= invTTC(v));
}

function cdrCle() {
  const D = state.rapDecisions || {}, dec = Object.keys(D).filter((k) => k.indexOf("ed:") === 0 || k.indexOf("fr:") === 0).map((k) => k + "=" + D[k]).join(",");
  return [state.categories.map((c) => c.name + ":" + c.nature + (typeof c.tvaRecup === "boolean" ? ":" + c.tvaRecup : "")).join(","), state.companies.map((c) => c.name).join(","), dec,
    ((banqueStore && banqueStore.comptes) || []).map((c) => c.titulaire).join(","), (banqueStore && banqueStore.qualifsMarque) || "",
    // Relevés lus : une opération qui n'y est plus est écartée (doublon d'une lecture antérieure).
    ((banqueStore && banqueStore.releves) || []).map((r) => r.compte + ":" + r.du + ":" + r.au + ":" + (r.ops || []).length).join(","),
    state.invoices.map((v) => [v.id, v.amount, v.vatRate, v.direction, v.categoryName, v.bankOpId, v.bankCompte, v.status, v.payMode, v.startDate, v.paymentDate,
      v.provisoire ? 1 : 0, v.amort ? v.amort.years : "", v.title, v.reference, v.receiptUrl ? 1 : 0, v.bankFactureId || "", (v.bankDetail || "").length, v.contactId || ""].join("~")).join("|")].join("#");
}
function cdrCalcul() {
  const cle = cdrCle(); if (cdrCache && cdrCache.cle === cle) return cdrCache;
  const L = state.invoices.filter((v) => v && v.id);
  const internes = cdrInternes(L), regl = cdrReglements(L.filter((v) => !internes[v.id])), dbl = cdrDoublons(L, internes);
  const ecarte = {}; dbl.forEach((p) => { ecarte[p.ecarter.id] = p; });
  const miens = new Set(cdrMiens().reduce((t, m) => t.concat(m.split(" ")), []));
  const fournisseurs = new Map();
  L.forEach((v) => { if (v.direction === "depense") new Set(cdrMots((v.title || "") + " " + cdrTiers(v))).forEach((w) => { if (!miens.has(w)) fournisseurs.set(w, (fournisseurs.get(w) || 0) + invTTC(v)); }); });
  const postes = [], parEcr = {};
  const add = (v, p) => { p.v = v; postes.push(p); (parEcr[v.id] = parEcr[v.id] || []).push(p); };
  L.forEach((v) => {
    const montant = v.amount || 0, cat = v.categoryName || "", nat = cdrNatCat(cat);
    if (invImmo(v)) return add(v, { cle: IMMOS, nature: "bilan", montant, note: "Immobilisation : seules ses dotations entrent dans les charges." });
    if (internes[v.id]) return add(v, { cle: CAT_INTERNE, nature: "bilan", montant, note: "Virement entre deux comptes de la société.", lien: internes[v.id].id });
    if (v.direction === "recette") {
      const r = regl[v.id];
      if (r && r.f) return add(v, { cle: CDR_ENC, nature: "bilan", montant, reglement: r, lien: r.f.id });
      if (nat === "bilan") return add(v, { cle: cat, nature: "bilan", montant });
      if (nat === "produit") return add(v, { cle: cat, nature: "produit", montant });
      if (!v.bankOpId && nat !== "charge") return add(v, { cle: CDR_SANSCAT, nature: "produit", montant });
      if (nat === "charge" && cdrRembourse(v, fournisseurs)) return add(v, { cle: cat, nature: "charge", montant: -montant, note: "Remboursement : vient en déduction de la charge." });
      return add(v, { cle: "attente", nature: "attente", montant, cite: r && r.cite ? r.cite : "",
        note: r && r.cite ? `Le virement cite la facture ${r.cite}, qui n'est pas dans l'app.` : nat === "charge" ? `Classé en « ${cat} », mais rien n'indique un remboursement de cette charge.` : "Encaissement sans catégorie." });
    }
    if (nat === "bilan") return add(v, { cle: cat, nature: "bilan", montant });
    if (nat === "produit") return add(v, { cle: cat, nature: "produit", montant: -montant, note: "Dépense classée en produit : vient en déduction (avoir, remboursement à un client)." });
    const k = cat || CDR_SANSCAT, d = ecarte[v.id] || null, p = cdrPret(v);
    if (p && p.capital > 0 && cdrCents(p.capital) <= cdrCents(invTTC(v))) {
      add(v, { cle: CDR_CAPITAL, nature: "bilan", montant: p.capital, note: "Capital remboursé : une dette qui diminue, pas une charge." });
      // Capital, intérêts et assurance imprimés sur le relevé, dont la somme fait l'échéance au centime : les intérêts
      // vont dans « Intérêts bancaires », l'assurance dans « Assurances ». Sinon, le reste demeure dans la catégorie de l'écriture.
      const ci = p.interets != null ? cdrCents(p.interets) : null, ca = p.assurance != null ? cdrCents(p.assurance) : null;
      if (ci != null && ca != null && cdrCents(p.capital) + ci + ca === cdrCents(invTTC(v))) {
        if (ci) add(v, { cle: CDR_INTERETS, nature: "charge", montant: ci / 100, note: `Intérêts de l'échéance de prêt, lus sur le relevé ; le capital (${euros(p.capital)}) est hors résultat.`, exclu: d ? "doublon" : "", doublon: d });
        if (ca) add(v, { cle: CDR_ASSURANCE, nature: "charge", montant: ca / 100, note: "Assurance de l'échéance de prêt, lue sur le relevé.", exclu: d ? "doublon" : "", doublon: d });
        return;
      }
      return add(v, { cle: k, nature: "charge", montant: cdrArrondi(montant - p.capital), note: `Intérêts et assurance de l'échéance ; le capital (${euros(p.capital)}) est hors résultat.`, exclu: d ? "doublon" : "", doublon: d });
    }
    // TVA saisie sur une dépense dont la catégorie ne la récupère pas : la charge est le TTC.
    if (typeof tvaNonRecupSur === "function" && tvaNonRecupSur(v)) return add(v, { cle: k, nature: "charge", montant: cdrArrondi(invTTC(v)), note: "TVA non récupérable dans cette catégorie : la charge est le montant TTC.", exclu: d ? "doublon" : "", doublon: d });
    add(v, { cle: k, nature: "charge", montant, exclu: d ? "doublon" : "", doublon: d });
  });
  return (cdrCache = { cle, postes, parEcr, reglements: regl, doublons: dbl });
}

// ---- Lectures pour les autres écrans (budget, tableau de bord, TVA) ----
const cdrPostesDe = (nature, y, m) => cdrCalcul().postes.filter((p) => p.nature === nature && inYearMonth(cdrJour(p.v), y, m));
// Lignes d'une période, par catégorie : [clé, montant], les plus fortes d'abord. Les charges reçoivent les dotations.
function cdrLinesIn(nature, y, m) {
  const map = {};
  cdrPostesDe(nature, y, m).forEach((p) => { if (!p.exclu) map[p.cle] = (map[p.cle] || 0) + p.montant; });
  if (nature === "charge") { const d = dotations(y, m); if (d) map[DOTATIONS] = (map[DOTATIONS] || 0) + d; }
  return Object.keys(map).map((k) => [k, cdrArrondi(map[k])]).filter((l) => l[1] !== 0).sort((a, b) => b[1] - a[1]);
}
const sumLines = (arr) => cdrArrondi(arr.reduce((t, l) => t + l[1], 0));
function monthlyPL(y) {
  const out = [];
  for (let m = 1; m <= 12; m++) out.push({ m, produits: sumLines(cdrLinesIn("produit", y, m)), charges: sumLines(cdrLinesIn("charge", y, m)) });
  return out;
}
// Nature retenue pour une écriture (la part comptée si elle en a une) : sert à la TVA.
function cdrNatureEcr(v) { const ps = cdrCalcul().parEcr[v.id] || []; const c = ps.find((p) => p.nature === "produit" || p.nature === "charge"); return c ? c.nature : ps.length ? ps[0].nature : invNature(v); }
// L'écriture compte-t-elle comme un produit (une facture émise, pas son encaissement) ?
const cdrEstProduit = (v) => (cdrCalcul().parEcr[v.id] || []).some((p) => p.nature === "produit" && p.montant > 0);
// Réel d'une catégorie (budget) : ses postes comptés ; la ligne des amortissements reçoit les dotations.
function realOf(cat, y, m, nature) {
  const t = cdrCalcul().postes.filter((p) => p.cle === cat && !p.exclu && (nature ? p.nature === nature : p.nature === "produit" || p.nature === "charge") && inYearMonth(cdrJour(p.v), y, m)).reduce((s, p) => s + p.montant, 0);
  return cdrArrondi(t + (cat === DOTATIONS && nature !== "produit" ? dotations(y, m) : 0));
}
function cdrNomsDe(nature, y) { return cdrPostesDe(nature, y, 0).filter((p) => !p.exclu && p.montant !== 0).map((p) => p.cle); }

// ---- Ce qui reste à vérifier sur une période ----
function cdrAVerifier(y, m) {
  const C = cdrCalcul(), dans = (v) => inYearMonth(cdrJour(v), y, m);
  const doublons = C.doublons.filter((p) => dans(p.ecarter));
  const attente = cdrPostesDe("attente", y, m).sort((a, b) => cdrPaye(a.v).localeCompare(cdrPaye(b.v)));
  const aMarquer = cdrPostesDe("bilan", y, m).filter((p) => p.reglement && p.reglement.f && p.reglement.f.status !== "payee");
  const montantDe = (p) => { const ps = (C.parEcr[p.ecarter.id] || []).find((x) => x.exclu); return ps ? ps.montant : p.ecarter.amount || 0; };
  return { doublons, totDoublons: cdrArrondi(doublons.reduce((t, p) => t + montantDe(p), 0)), attente, totAttente: cdrArrondi(attente.reduce((t, p) => t + p.montant, 0)), aMarquer };
}

// ---------------------------------------------------------------- affichage
function cdrSource(v) {
  if (v.bankOpId) { const r = banqueReleves().find((x) => x.compte === v.bankCompte); return r && r.banque ? rapBanque(r.banque) : "Relevé bancaire"; }
  if (v.payMode === "associe") return "Payée par l'associé";
  if (v.receiptUrl || v.bankFactureId) return v.direction === "recette" ? "Facture émise" : "Facture";
  return "Saisie à la main";
}
const cdrLien = (v) => `<a href="#" data-open-invoice="${v.id}">${esc(v.title || "Sans intitulé")}</a>`;
// Explication et boutons d'un poste.
function cdrNoteHtml(p) {
  const v = p.v;
  if (p.exclu === "doublon") {
    const d = p.doublon, autre = d.type === "pret" ? d.b : d.garder, cle = d.a.id + "|" + d.b.bankOpId;
    const ecart = d.dj ? `, ${Math.abs(d.dj)} jour${Math.abs(d.dj) > 1 ? "s" : ""} d'écart` : "";
    const quoi = d.type === "pret" ? `Déjà compté dans l'échéance de prêt du ${esc(fmtDate(cdrPaye(d.b)))} (${esc(d.part)} : ${euros(d.a.amount)}).`
      : d.type === "absente" ? `Cette opération n'est plus sur le relevé ${esc(rapBanque(d.releve.banque) || "du compte")} du ${esc(fmtDate(d.releve.du))} au ${esc(fmtDate(d.releve.au))} : elle vient d'une lecture antérieure, et le relevé actuel compte déjà ce paiement.`
      : d.type === "associe" ? `Payée par la société : ${cdrLien(autre)} du ${esc(fmtDate(cdrPaye(autre)))}${d.dj ? ` (${Math.abs(d.dj)} jour${Math.abs(d.dj) > 1 ? "s" : ""} après)` : ""}, ${euros(invTTC(autre))}. Elle ne passe donc pas par le compte courant.`
      : d.type === "proche" ? `Déjà comptée : ${cdrLien(autre)} du ${esc(fmtDate(cdrPaye(autre)))}, ${euros(invTTC(autre))} au relevé (saisie : ${euros(invTTC(d.a))})${ecart}.`
      : `Déjà comptée : ${cdrLien(autre)} du ${esc(fmtDate(cdrPaye(autre)))}, même montant${ecart}.`;
    const fix = d.type === "pret" ? `<button class="btn small" data-cdr-suppr="${d.a.id}">Supprimer cette saisie</button>`
      : d.type === "absente" ? `<button class="btn small" data-cdr-suppr="${d.b.id}">Supprimer cette écriture</button>`
      : `<button class="btn small" data-cdr-fusion="${esc(cle)}">Garder une seule écriture</button>`;
    return `<div class="cdr-note warn">${quoi} Non comptée.<div class="cdr-acts">${fix}<button class="btn ghost small" data-cdr-pasdouble="${esc(cle)}">Ce n'est pas un doublon</button></div></div>`;
  }
  if (p.reglement && p.reglement.f) {
    const f = p.reglement.f;
    return `<div class="cdr-note">Règle la facture ${cdrLien(f)} : ${esc(p.reglement.raison)}${p.reglement.sur ? "" : " (à confirmer)"}.${f.status !== "payee" ? `<div class="cdr-acts"><button class="btn small" data-cdr-payee="${v.id}">${p.reglement.sur ? "Marquer la facture payée" : "C'est bien elle : marquer payée"}</button></div>` : ""}</div>`;
  }
  return p.note ? `<div class="cdr-note">${esc(p.note)}</div>` : "";
}
function cdrEcrHtml(p, opts) {
  const v = p.v, sens = opts && opts.sens;
  const mt = sens ? `<span class="cdr-mt">${v.direction === "recette" ? "+" : "−"}${euros(p.montant)}</span>` : `<span class="cdr-mt">${euros(p.montant)}</span>`;
  const rc = !p.exclu && cdrTiersRegle(v) ? ` <button type="button" class="cdr-rc" data-cdr-reclasser="${v.id}">Reclasser</button>` : "";
  return `<div class="cdr-ecr${p.exclu ? " exclu" : ""}"><span class="cdr-date">${esc(fmtDate(cdrJour(v)))}</span>
    <div class="cdr-lib">${cdrLien(v)} <span class="cdr-src">${esc(cdrSource(v))}</span>${rc}${cdrNoteHtml(p)}</div>${mt}</div>`;
}
function cdrDetailHtml(nature, cle, y, m) {
  if (cle === DOTATIONS) {
    const im = immobilisations(y, m).filter((x) => x.dotation);
    return `<div class="cdr-detail">${im.map((x) => `<div class="cdr-ecr"><span class="cdr-date">${esc(fmtDate(x.start))}</span><div class="cdr-lib">${cdrLien(x.v)} <span class="cdr-src">${esc(String(Number(x.v.amort.years)).replace(".", ","))} an${Number(x.v.amort.years) > 1 ? "s" : ""}</span></div><span class="cdr-mt">${euros(x.dotation)}</span></div>`).join("") || '<div class="muted cdr-vide">Aucune dotation.</div>'}</div>`;
  }
  const ps = cdrPostesDe(nature, y, m).filter((p) => p.cle === cle).sort((a, b) => cdrJour(a.v).localeCompare(cdrJour(b.v)));
  return `<div class="cdr-detail">${ps.map((p) => cdrEcrHtml(p, { sens: nature === "bilan" })).join("") || '<div class="muted cdr-vide">Aucune écriture.</div>'}</div>`;
}
// Groupes affichés d'une nature : chaque clé, son total compté, ses écritures (y compris les doublons écartés).
function cdrGroupes(nature, y, m) {
  const g = {};
  cdrPostesDe(nature, y, m).forEach((p) => { const x = g[p.cle] = g[p.cle] || { cle: p.cle, total: 0, n: 0, exclus: 0, entrees: 0, sorties: 0 }; x.n++; if (p.exclu) { x.exclus++; return; } x.total += p.montant; if (p.v.direction === "recette") x.entrees += p.montant; else x.sorties += p.montant; });
  if (nature === "charge") { const d = dotations(y, m); if (d) g[DOTATIONS] = { cle: DOTATIONS, total: d, n: immobilisations(y, m).filter((x) => x.dotation).length, exclus: 0 }; }
  return Object.keys(g).map((k) => Object.assign(g[k], { total: cdrArrondi(g[k].total), entrees: cdrArrondi(g[k].entrees), sorties: cdrArrondi(g[k].sorties) }))
    .filter((x) => x.total !== 0 || x.exclus || (nature === "bilan" && x.n)).sort((a, b) => b.total - a.total);
}

function financeCDR() {
  const p = cdrPeriod, y = p.year, m = p.month, prev = y ? y - 1 : 0;
  const GP = cdrGroupes("produit", y, m), GC = cdrGroupes("charge", y, m), GB = cdrGroupes("bilan", y, m);
  const totP = cdrArrondi(GP.reduce((t, x) => t + x.total, 0)), totC = cdrArrondi(GC.reduce((t, x) => t + x.total, 0));
  const prevMap = (nature) => { const o = {}; if (prev) cdrLinesIn(nature, prev, m).forEach((l) => (o[l[0]] = l[1])); return o; };
  const pP = prevMap("produit"), pC = prevMap("charge");
  const totPP = sumLines(Object.keys(pP).map((k) => [k, pP[k]])), totCP = sumLines(Object.keys(pC).map((k) => [k, pC[k]]));
  const delta = (a, b) => (b ? `<span class="muted cdr-delta">${a - b >= 0 ? "+" : "−"}${Math.round(Math.abs(a - b) / b * 100)} %</span>` : prev ? `<span class="cdr-delta"></span>` : "");
  const lbl = (yy) => `${m ? MOIS_COURT[m - 1] + " " : ""}${yy || "Tout"}`;
  const ligne = (nature, x, prevVal) => {
    const id = nature + "|" + x.cle, open = !!cdrOuverts[id];
    return `<button type="button" class="cdr-ligne${open ? " open" : ""}" data-cdr-ligne="${esc(id)}" aria-expanded="${open}">
      <span class="cdr-chev">${icon("chevron")}</span><span class="cdr-nom">${esc(x.cle)} <span class="muted cdr-n">${x.n}${x.exclus ? ` · ${x.exclus} doublon${x.exclus > 1 ? "s" : ""} écarté${x.exclus > 1 ? "s" : ""}` : ""}</span></span>
      ${prev ? `<span class="muted cdr-prev">${prevVal != null ? euros(prevVal) : "—"}</span>` : ""}<span class="cdr-val">${euros(x.total)}</span>${prev ? delta(x.total, prevVal) : ""}</button>${open ? cdrDetailHtml(nature, x.cle, y, m) : ""}`;
  };
  const tete = `<div class="cdr-tete muted"><span class="cdr-nom">Catégorie · touchez pour le détail</span>${prev ? `<span class="cdr-prev">${lbl(prev)}</span>` : ""}<span class="cdr-val">${lbl(y)}</span>${prev ? '<span class="cdr-delta"></span>' : ""}</div>`;
  const bloc = (title, nature, G, tot, prevTot, prevVals, color) => `<div class="section-h">${title}</div><div class="card cdr-card">${tete}
    ${G.length ? G.map((x) => ligne(nature, x, prevVals[x.cle])).join("") : '<div class="muted cdr-vide">—</div>'}
    <div class="cdr-total"><strong class="cdr-nom">Total ${title.toLowerCase()}</strong>${prev ? `<span class="muted cdr-prev">${euros(prevTot)}</span>` : ""}<strong class="cdr-val" style="color:${color}">${euros(tot)}</strong>${prev ? delta(tot, prevTot) : ""}</div></div>`;
  const V = cdrAVerifier(y, m);
  // Encaissements sans facture émise : ce qui manque aux produits.
  const attente = V.attente.length ? `<div class="section-h">Encaissements sans facture émise <span class="muted">(${V.attente.length}, non comptés)</span></div><div class="card cdr-card">
      <div class="muted cdr-intro">Reçus sur vos comptes, mais rattachés à aucune facture émise. Ajoutez la facture correspondante (elle sera reliée à son encaissement), ou ouvrez l'écriture pour la classer.</div>
      <div class="cdr-detail flat">${V.attente.map((x) => cdrEcrHtml(x)).join("")}</div>
      <div class="cdr-total"><strong class="cdr-nom">Total encaissé sans facture</strong><strong class="cdr-val">${euros(V.totAttente)}</strong></div></div>` : "";
  // Hors résultat : entrées et sorties par nature de mouvement.
  const hors = GB.length ? `<div class="section-h">Hors résultat <span class="muted">(non comptés)</span></div><div class="card cdr-card">
      <div class="cdr-tete muted"><span class="cdr-nom">Mouvement · touchez pour le détail</span><span class="cdr-val">Entrées</span><span class="cdr-val">Sorties</span></div>
      ${GB.map((x) => { const id = "bilan|" + x.cle, open = !!cdrOuverts[id]; return `<button type="button" class="cdr-ligne${open ? " open" : ""}" data-cdr-ligne="${esc(id)}" aria-expanded="${open}"><span class="cdr-chev">${icon("chevron")}</span><span class="cdr-nom">${esc(x.cle)} <span class="muted cdr-n">${x.n}</span></span><span class="cdr-val">${x.entrees ? euros(x.entrees) : "—"}</span><span class="cdr-val">${x.sorties ? euros(x.sorties) : "—"}</span></button>${open ? cdrDetailHtml("bilan", x.cle, y, m) : ""}`; }).join("")}</div>` : "";
  // À vérifier : doublons écartés, encaissements sans facture, factures réglées encore « émises ».
  const verif = [];
  if (V.doublons.length) verif.push(`<div class="cdr-v"><span class="cdr-v-ic warn">!</span><div class="grow"><strong>${V.doublons.length} dépense${V.doublons.length > 1 ? "s" : ""} comptée${V.doublons.length > 1 ? "s" : ""} deux fois</strong> : ${euros(V.totDoublons)} écartés du total. Chacune est barrée dans sa catégorie ; confirmez pour n'en garder qu'une écriture.
      <button type="button" class="btn ghost small" data-cdr-ligne="verif|doublons">${cdrOuverts["verif|doublons"] ? "Masquer" : "Voir la liste"}</button></div></div>`
    + (cdrOuverts["verif|doublons"] ? `<div class="cdr-detail flat">${V.doublons.map((d) => (cdrCalcul().parEcr[d.ecarter.id] || []).find((x) => x.exclu)).filter(Boolean).map((x) => cdrEcrHtml(x)).join("")}</div>` : ""));
  if (V.attente.length) verif.push(`<div class="cdr-v"><span class="cdr-v-ic">€</span><div class="grow"><strong>${V.attente.length} encaissement${V.attente.length > 1 ? "s" : ""} sans facture émise</strong> : ${euros(V.totAttente)} reçus, non comptés dans les produits. Liste sous les produits.</div></div>`);
  if (V.aMarquer.length) { const sur = V.aMarquer.filter((x) => x.reglement.sur); verif.push(`<div class="cdr-v"><span class="cdr-v-ic">✓</span><div class="grow"><strong>${V.aMarquer.length} facture${V.aMarquer.length > 1 ? "s" : ""} émise${V.aMarquer.length > 1 ? "s" : ""} réglée${V.aMarquer.length > 1 ? "s" : ""} sur le relevé</strong>, encore « émise${V.aMarquer.length > 1 ? "s" : ""} » : leur TVA (régime des encaissements) et les sommes à encaisser en dépendent.${sur.length ? ` <button class="btn small" data-cdr-payee-tout>Marquer ${sur.length > 1 ? `les ${sur.length} factures sûres` : "la facture"} payée${sur.length > 1 ? "s" : ""}</button>` : ""}${sur.length < V.aMarquer.length ? ` <span class="muted">Les autres sont à confirmer une à une dans « ${esc(CDR_ENC)} ».</span>` : ""}</div></div>`); }
  const verifHtml = verif.length ? `<div class="card cdr-verif"><div class="cdr-verif-t">À vérifier</div>${verif.join("")}</div>` : "";
  // Immobilisations : ce qui a quitté les charges, et ce que la période en reprend (les dotations).
  const immos = immobilisations(y, m), dotP = immos.reduce((t, x) => t + Math.round(x.dotation * 100), 0) / 100;
  const immoHtml = immos.length ? `<div class="section-h">Immobilisations et amortissements <span class="muted">(${immos.length})</span></div><div class="card" style="padding:6px 12px;overflow-x:auto"><table class="immo-table"><thead><tr><th>Bien</th><th>Mise en service</th><th class="num">Base HT</th><th class="num">Durée</th><th class="num">Dotation ${y ? (m ? MOIS_COURT[m - 1] + " " : "") + y : "cumulée"}</th><th class="num">Amorti</th><th class="num">Valeur nette</th></tr></thead><tbody>
      ${immos.map((x) => `<tr><td><a href="#" data-open-invoice="${x.v.id}">${esc(x.v.title || "Immobilisation")}</a></td><td>${esc(fmtDate(x.start))}</td><td class="num">${euros(x.base)}</td><td class="num">${esc(String(Number(x.v.amort.years)).replace(".", ","))} an${Number(x.v.amort.years) > 1 ? "s" : ""}</td><td class="num">${euros(x.dotation)}</td><td class="num">${euros(x.cumul)}</td><td class="num"><strong>${euros(x.net)}</strong></td></tr>`).join("")}
      <tr class="immo-total"><td colspan="2">Total</td><td class="num">${euros(immos.reduce((t, x) => t + x.base, 0))}</td><td></td><td class="num">${euros(dotP)}</td><td class="num">${euros(immos.reduce((t, x) => t + x.cumul, 0))}</td><td class="num">${euros(immos.reduce((t, x) => t + x.net, 0))}</td></tr></tbody></table>
      <div class="muted" style="font-size:12px;margin:6px 0 4px">Amortissement linéaire, au prorata du temps depuis la mise en service (mois de 30 jours). Ces achats ne sont pas dans les charges : seule leur dotation y entre, ligne « ${DOTATIONS} ».</div></div>` : "";
  // TVA à revoir sur l'exercice : lue sur un justificatif sans être récupérée, absente d'un justificatif, déduite à tort.
  const TC = y && typeof tvaControle === "function" ? tvaControle(y) : null;
  const tvaLueN = TC ? TC.aRecuperer.filter((x) => x.applicable) : [], tvaLueT = tvaLueN.reduce((t, x) => t + x.tvaCible, 0);
  const tvaTort = TC ? TC.tvaSansPiece.length + TC.etranger.length + TC.ecart.length + TC.nonRecup.length : 0;
  const tvaNote = !TC ? "" : [tvaLueN.length ? `${euros(tvaLueT)} de TVA lue sur ${tvaLueN.length} justificatif${tvaLueN.length > 1 ? "s" : ""} reste${tvaLueN.length > 1 ? "nt" : ""} à récupérer` : "",
    TC.sansTvaPiece.length ? `${TC.sansTvaPiece.length} justificatif${TC.sansTvaPiece.length > 1 ? "s" : ""} sans TVA` : "", tvaTort ? `${tvaTort} écriture${tvaTort > 1 ? "s" : ""} à aligner` : ""].filter(Boolean).join(", ");
  const corr = typeof correctionsEnAttente !== "undefined" && correctionsEnAttente ? `<div class="card cdr-verif"><div class="cdr-v" style="border-top:0;padding:0"><span class="cdr-v-ic">✎</span><div class="grow"><strong>Corrections de classement reçues par lien.</strong> Chacune s'affiche avant d'être appliquée. <button class="btn small" data-cdr-corr-lien>Les voir</button></div></div></div>` : "";
  const bar = `<div class="toolbar" style="flex-wrap:wrap;gap:8px">${periodBar(p)}<span class="grow"></span><button class="btn ghost small" data-cdr-corrections>Corrections…</button><button class="btn secondary small" data-export-cdr>${icon("file-text")} Exporter (PDF)</button></div>${corr}`;
  const res = cdrArrondi(totP - totC), resP = cdrArrondi(totPP - totCP);
  return `${bar}${y ? plChart(y) : ""}
    <div class="card" style="margin-top:12px"><div class="cdr-res"><strong class="cdr-nom">Résultat · ${esc(periodLabel(p))}</strong>${prev ? `<span class="muted cdr-prev">${euros(resP)}</span>` : ""}
      <strong class="cdr-val" style="color:${res >= 0 ? "var(--positive)" : "#d23c3c"};font-size:19px">${euros(res)}</strong>${prev ? delta(res, resP) : ""}</div>
      <div class="muted" style="font-size:13px;margin-top:4px">Montants HT, par date de facture.${prev ? ` Colonne de gauche : même période de ${prev}.` : ""} Hors résultat : virements entre vos comptes, encaissements de factures déjà comptées, capital des emprunts, TVA reversée${immos.length ? ", achats immobilisés" : ""}.${tvaNote ? ` TVA : ${tvaNote}. <a href="#" class="lien-action" data-cdr-tva>Contrôle de la TVA</a>` : ""}</div></div>
    ${verifHtml}${bloc("Produits", "produit", GP, totP, totPP, pP, "var(--finance)")}${attente}${bloc("Charges", "charge", GC, totC, totCP, pC, "var(--alert)")}${hors}${immoHtml}`;
}

function reportCDR() {
  const y = cdrPeriod.year, m = cdrPeriod.month;
  const produits = cdrLinesIn("produit", y, m), charges = cdrLinesIn("charge", y, m), GB = cdrGroupes("bilan", y, m), V = cdrAVerifier(y, m);
  const totP = sumLines(produits), totC = sumLines(charges);
  const tbl = (title, arr, tot) => `<div class="rep-section">${title}</div>
    <table class="rep-table"><thead><tr><th>Catégorie</th><th class="num">Montant HT</th></tr></thead><tbody>
    ${arr.length ? arr.map((l) => `<tr><td>${esc(l[0])}</td><td class="num">${repNum(l[1])}</td></tr>`).join("") : '<tr><td colspan="2">—</td></tr>'}
    <tr class="rep-total"><td>Total ${title.toLowerCase()}</td><td class="num">${repNum(tot)}</td></tr></tbody></table>`;
  const immos = immobilisations(y, m);
  return tbl("Produits", produits, totP) + tbl("Charges", charges, totC) +
    `<table class="rep-table"><tbody><tr class="rep-total"><td>Résultat (produits − charges)</td><td class="num">${repNum(cdrArrondi(totP - totC))}</td></tr></tbody></table>` +
    (GB.length ? `<div class="rep-section">Hors résultat (non comptés)</div><table class="rep-table"><thead><tr><th>Mouvement</th><th class="num">Entrées</th><th class="num">Sorties</th></tr></thead><tbody>${GB.map((x) => `<tr><td>${esc(x.cle)}</td><td class="num">${x.entrees ? repNum(x.entrees) : "—"}</td><td class="num">${x.sorties ? repNum(x.sorties) : "—"}</td></tr>`).join("")}</tbody></table>` : "") +
    (V.attente.length ? `<div class="rep-section">Encaissements sans facture émise (non comptés)</div><table class="rep-table"><tbody>${V.attente.map((x) => `<tr><td>${esc(fmtDate(cdrPaye(x.v)))} · ${esc(x.v.title || "")}</td><td class="num">${repNum(x.montant)}</td></tr>`).join("")}<tr class="rep-total"><td>Total</td><td class="num">${repNum(V.totAttente)}</td></tr></tbody></table>` : "") +
    (immos.length ? `<div class="rep-section">Immobilisations et amortissements (linéaire, prorata du temps)</div><table class="rep-table"><thead><tr><th>Bien</th><th>Mise en service</th><th class="num">Base HT</th><th class="num">Durée</th><th class="num">Dotation</th><th class="num">Amorti</th><th class="num">Valeur nette</th></tr></thead><tbody>
      ${immos.map((x) => `<tr><td>${esc(x.v.title || "Immobilisation")}</td><td>${esc(fmtDate(x.start))}</td><td class="num">${repNum(x.base)}</td><td class="num">${esc(String(Number(x.v.amort.years)).replace(".", ","))} an${Number(x.v.amort.years) > 1 ? "s" : ""}</td><td class="num">${repNum(x.dotation)}</td><td class="num">${repNum(x.cumul)}</td><td class="num">${repNum(x.net)}</td></tr>`).join("")}
      <tr class="rep-total"><td colspan="2">Total</td><td class="num">${repNum(immos.reduce((t, x) => t + x.base, 0))}</td><td></td><td class="num">${repNum(immos.reduce((t, x) => t + Math.round(x.dotation * 100), 0) / 100)}</td><td class="num">${repNum(immos.reduce((t, x) => t + x.cumul, 0))}</td><td class="num">${repNum(immos.reduce((t, x) => t + x.net, 0))}</td></tr></tbody></table>` : "") +
    `<div class="rep-date">Montants HT, par date de facture · ${esc(periodLabel(cdrPeriod))}.${V.doublons.length ? ` ${V.doublons.length} dépense(s) comptée(s) deux fois écartée(s) : ${repNum(V.totDoublons)}.` : ""}</div>`;
}

// ---------------------------------------------------------------- reclasser un tiers
// Toutes les opérations du relevé d'un même tiers, dans le même sens (paiements ou encaissements) : une catégorie,
// un taux de TVA (le TTC reste exactement le montant du relevé) et, au choix, une règle pour les opérations à venir.
function cdrTiersRegle(v) {
  if (!v || !v.bankOpId) return null;
  const op = banqueOps().find((o) => o.id === v.bankOpId); if (!op) return null;
  const nom = bankCounterparty(op) || "", motif = nom.toUpperCase().trim();
  if (motif.length < 3 || motifInutilisable(motif)) return null;
  return { nom, motif, sens: sensOp(op) };
}
function cdrOpsDuTiers(t) {
  return banqueOps().filter((o) => sensOp(o) === t.sens && !state.bankSkip[o.id] && bankHaystack(o).indexOf(t.motif) > -1)
    .map((o) => ({ o, v: invoiceOfOp(o.id) })).sort((a, b) => String(b.o.date).localeCompare(String(a.o.date)));
}
const cdrRegleDu = (t) => state.bankRules.find((r) => String(r.motif).toUpperCase() === t.motif && (!r.sens || r.sens === t.sens)) || null;
const cdrTaux = (x) => String(Math.round(Number(x) * 100) / 100).replace(".", ",") + " %";
// Applique le choix : écritures existantes, puis la règle. Renvoie le nombre d'écritures reclassées.
function cdrReclasser(t, cat, taux, regle) {
  if (!cat) return 0;
  ensureCategory(cat, t.sens === "credit" ? "produit" : "charge");
  let n = 0;
  cdrOpsDuTiers(t).forEach((x) => {
    if (!x.v) return;
    x.v.categoryName = cat;
    if (taux != null) Object.assign(x.v, htAuTaux(Math.abs(x.o.montant), taux));
    n++;
  });
  if (regle) {
    let r = cdrRegleDu(t);
    if (!r) { r = { id: uid(), motif: t.motif, noReceipt: false, createdAt: Date.now() }; state.bankRules.push(r); }
    r.categoryName = cat; r.sens = t.sens;
    if (taux != null) { if (taux > 0) r.vatRate = taux; else delete r.vatRate; }
  }
  return n;
}
function cdrOuvrirReclasser(id) {
  const v = state.invoices.find((x) => x.id === id), t = cdrTiersRegle(v); if (!t) return;
  const L = cdrOpsDuTiers(t), E = L.filter((x) => x.v), aVenir = L.length - E.length, regle = cdrRegleDu(t);
  const quoi = t.sens === "credit" ? "encaissement" : "paiement", s = (n) => (n > 1 ? "s" : "");
  const catDef = (regle && regle.categoryName) || v.categoryName || "";
  const tauxDef = regle && Number(regle.vatRate) > 0 ? Number(regle.vatRate) : null;
  const TAUX = [[0, "Aucune"], [5.5, "5,5 %"], [10, "10 %"], [20, "20 %"]];
  const tvaOpts = `<option value="">Inchangée</option>${TAUX.map(([x, l]) => `<option value="${x}" ${tauxDef === x ? "selected" : ""}>${l}</option>`).join("")}`;
  const ligne = (x) => `<div class="cdr-rc-l"><span class="cdr-date">${esc(fmtDate(x.o.date))}</span><span class="cdr-rc-cat">${x.v ? esc(x.v.categoryName || "À catégoriser") + (Number(x.v.vatRate) > 0 ? ` <span class="muted">· TVA ${esc(cdrTaux(x.v.vatRate))}</span>` : "") : '<span class="muted">pas encore importée</span>'}</span><span class="cdr-mt">${euros(Math.abs(x.o.montant))}</span></div>`;
  showModal(`<div class="modal-head"><strong class="grow">Reclasser ${esc(t.nom)}</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <div class="muted" style="font-size:13px;margin-bottom:10px">Les ${E.length} ${quoi}${s(E.length)} de ${esc(t.nom)} sur vos relevés passent dans la catégorie choisie. Les montants restent ceux du relevé : la TVA en est seulement extraite.</div>
    <label class="field"><span>Catégorie</span><select data-rc-cat>${categoryOptions(catDef)}<option value="__nouvelle">Nouvelle catégorie…</option></select></label>
    <label class="field" data-rc-neuve hidden><span>Nom de la nouvelle catégorie</span><input data-rc-nom autocomplete="off"/></label>
    <label class="field"><span>TVA récupérable</span><select data-rc-tva>${tvaOpts}</select></label>
    <label class="cdr-rc-regle"><input type="checkbox" data-rc-regle checked/><span>Classer de même les prochains ${quoi}s de ${esc(t.nom)}${aVenir ? ` (dont ${aVenir} déjà sur un relevé, pas encore importé${s(aVenir)})` : ""}</span></label>
    <details class="cdr-rc-ops"><summary>Voir les ${L.length} opération${s(L.length)}</summary><div class="cdr-rc-liste">${L.map(ligne).join("")}</div></details>
    <div class="cdr-rc-res" data-rc-res></div>
    <div class="inline" style="justify-content:flex-end;margin-top:12px;gap:8px"><button class="btn secondary" data-rc-annuler>Annuler</button><button class="btn" data-rc-ok>Reclasser</button></div>`);
  const $ = (sel) => document.querySelector(sel), cat = $("[data-rc-cat]"), nom = $("[data-rc-nom]"), tva = $("[data-rc-tva]"), ok = $("[data-rc-ok]");
  const choix = () => { const neuve = cat.value === "__nouvelle", c = (neuve ? nom.value : cat.value).trim().replace(/\s+/g, " "); return { c, taux: tva.value === "" ? null : Number(tva.value) }; };
  const maj = () => {
    $("[data-rc-neuve]").hidden = cat.value !== "__nouvelle";
    const { c, taux } = choix(); ok.disabled = !c;
    const ttc = E.reduce((a, x) => a + Math.round(Math.abs(x.o.montant) * 100), 0);
    const ht = taux == null ? E.reduce((a, x) => a + Math.round(x.v.amount * 100), 0) : E.reduce((a, x) => a + Math.round(htAuTaux(Math.abs(x.o.montant), taux).amount * 100), 0);
    $("[data-rc-res]").textContent = c ? `${E.length} écriture${s(E.length)} en « ${c} » : ${euros(ttc / 100)} TTC, soit ${euros(ht / 100)} HT${ttc > ht ? ` et ${euros((ttc - ht) / 100)} de TVA récupérable` : ""}.` : "Choisissez une catégorie.";
  };
  cat.onchange = () => { maj(); if (cat.value === "__nouvelle") nom.focus(); };
  nom.oninput = maj; tva.onchange = maj; maj();
  document.querySelectorAll("[data-modal-close], [data-rc-annuler]").forEach((b) => (b.onclick = closeModal));
  ok.onclick = () => {
    const { c, taux } = choix(); if (!c) return;
    const n = cdrReclasser(t, c, taux, $("[data-rc-regle]").checked);
    closeModal(); save(); render();
    toast(`${n} écriture${s(n)} de ${t.nom} en « ${c} »${taux != null ? `, TVA ${taux ? cdrTaux(taux) : "aucune"}` : ""}.`);
  };
}

// ---------------------------------------------------------------- actions
// Facture émise réglée par cet encaissement : elle passe payée et reprend l'opération ; l'écriture créée par le virement disparaît.
function cdrMarquerPayee(bId) {
  const C = cdrCalcul(), r = C.reglements[bId], b = state.invoices.find((x) => x.id === bId);
  if (!r || !r.f || !b || !b.bankOpId || r.f.bankOpId) return false;
  const op = banqueOps().find((o) => o.id === b.bankOpId) || { id: b.bankOpId, date: cdrPaye(b), _compte: b.bankCompte, detail: b.bankDetail || "" };
  markClientInvoicePaid(r.f, Object.assign({}, op, { date: op.date || cdrPaye(b) }));
  return true;
}
function wireResultat(c) {
  const on = (sel, fn) => c.querySelectorAll(sel).forEach((b) => (b.onclick = (e) => { if (e) e.preventDefault(); fn(b); }));
  on("[data-cdr-reclasser]", (b) => cdrOuvrirReclasser(b.dataset.cdrReclasser));
  on("[data-cdr-corrections]", () => ouvrirCorrectionsSaisie());
  on("[data-cdr-tva]", () => { if (cdrPeriod.year) tvaPeriod.year = cdrPeriod.year; financeTab = "tva"; render(); window.scrollTo(0, 0); });
  on("[data-cdr-corr-lien]", () => { const t = correctionsEnAttente; correctionsEnAttente = null; render(); correctionsLire(t); });
  on("[data-cdr-ligne]", (b) => { const id = b.dataset.cdrLigne; if (cdrOuverts[id]) delete cdrOuverts[id]; else cdrOuverts[id] = true; render(); });
  on("[data-cdr-pasdouble]", (b) => { rapDec()["ed:" + b.dataset.cdrPasdouble] = 1; save(); render(); toast("Les deux écritures sont comptées."); });
  on("[data-cdr-fusion]", (b) => {
    const s = b.dataset.cdrFusion, i = s.indexOf("|"), a = s.slice(0, i), opId = s.slice(i + 1), R = rapCalcul();
    if (!R || !R.res || !R.O[opId]) { toast("Les relevés sont encore en lecture : réessayez dans un instant."); return; }
    if (!rapFusionner(R, a, opId)) { toast("Rien n'a été modifié : cette écriture porte déjà une opération du relevé."); return; }
    save(); render(); toast("Une seule écriture reste, rattachée à l'opération du relevé.");
  });
  on("[data-cdr-suppr]", (b) => {
    const v = state.invoices.find((x) => x.id === b.dataset.cdrSuppr); if (!v) return;
    const absente = !!v.bankOpId;   // opération d'une lecture antérieure du relevé (seul cas où une écriture du relevé est proposée)
    if (!confirm(absente ? `Supprimer l'écriture « ${v.title || "Dépense"} » (${euros(invTTC(v))}) ? Elle n'est plus sur le relevé, qui compte déjà ce paiement.`
      : `Supprimer la saisie « ${v.title || "Dépense"} » (${euros(v.amount)}) ? L'échéance de prêt du relevé compte déjà ce montant.`)) return;
    state.invoices = state.invoices.filter((x) => x.id !== v.id); save(); render(); toast(absente ? "Écriture supprimée." : "Saisie supprimée.");
  });
  on("[data-cdr-payee]", (b) => { if (cdrMarquerPayee(b.dataset.cdrPayee)) { save(); render(); toast("Facture marquée payée, reliée à son encaissement."); } });
  on("[data-cdr-payee-tout]", () => {
    const ids = cdrAVerifier(cdrPeriod.year, cdrPeriod.month).aMarquer.filter((x) => x.reglement.sur).map((x) => x.v.id);
    let n = 0; ids.forEach((id) => { if (cdrMarquerPayee(id)) n++; });
    if (n) { save(); render(); } toast(n ? `${n} facture${n > 1 ? "s" : ""} marquée${n > 1 ? "s" : ""} payée${n > 1 ? "s" : ""}.` : "Rien à marquer.");
  });
}
