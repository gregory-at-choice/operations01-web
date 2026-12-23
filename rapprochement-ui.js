/* choice — Finances → Rapprochement.
 *
 * Écran du rapprochement bancaire. Le calcul est fait par rapprochement.js (moteur pur, sans réseau) à partir de :
 *   - les opérations des relevés et les factures lues par le script banque (operations01-banque.json) ;
 *   - les « qualifications » : la lecture vérifiée de chaque justificatif (nature, émetteur, date, montant,
 *     devise, carte…), recopiée dans le même fichier par le script ;
 *   - les écritures de l'app et les décisions déjà prises ici (state.rapDecisions, synchronisées).
 * Rien n'est écrit tout seul : un rapprochement « certain » attend un clic (un par un ou « Tout appliquer »),
 * un doublon n'est rangé que sur demande, une dépense payée personnellement ne va en compte courant
 * d'associé que si l'utilisateur le confirme.
 *
 * Clés de state.rapDecisions :
 *   nd:<a>|<b>      deux pièces qui ne sont PAS des doublons        od:<a>|<b>   doublon confirmé
 *   nl:<fichier>|<opération>   ce lien n'est pas le bon             cca:<pièce> = "non"  dépense personnelle (écartée)
 *   rg:<fichier> = "doublon" | "ecarte" | "remettre"   rangement demandé au script banque
 *   va:<opération> = "non"     ce virement à l'associé n'est pas un remboursement de compte courant
 *   lk:<opération>  la pièce déjà jointe à cette opération est la bonne (malgré un montant différent)
 *   ed:<écriture>|<opération>  cette écriture saisie à la main n'est pas le double de cette opération
 *   hc:<fichier>    document sans rien à comptabiliser : retiré de « Factures sans transaction » (Transactions)
 * Ce fichier est chargé avant app.js : il n'utilise les fonctions de l'app qu'au moment de l'affichage.
 */
"use strict";

let rapTab = "valider";       // section affichée
let rapOpen = null;           // unité ouverte dans le volet
let rapApercu = null;         // fichier affiché dans le volet (défaut : la pièce principale)
let rapCache = null;          // dernier calcul { cle, res, U, P, F, O }
let rapAssoc = "", rapSoc = "";   // associé et société retenus pour le compte courant
let rapTout = {};             // groupes dépliés en entier
let rapEnvoi = "";            // état de l'envoi du rangement au Drive : "" | "envoi" | "ok" | "erreur"
let rapEnvoiTimer = null;

const RAP_NATURES = { facture: "Facture", recu: "Reçu", ticket_cb: "Ticket de carte", avoir: "Avoir / remboursement" };
const RAP_BANQUES = { SG: "Société Générale", CM: "Crédit Mutuel" };
const RAP_AUTRES = [
  ["introuvable", "Carte de la société, opération introuvable", "La pièce porte une carte de la société mais aucun débit de ce montant n'apparaît sur les relevés lus : à vérifier."],
  ["sans_paiement", "Factures sans paiement trouvé", "Aucun virement, prélèvement ni débit de ce montant sur les comptes de la société."],
  ["attente", "En attente d'un relevé", "Pièces postérieures au dernier relevé lu, ou datées d'une période dont un relevé manque : elles seront rapprochées quand le relevé arrivera."],
  ["anterieur", "Antérieures aux relevés lus", "Pièces datées d'avant le premier relevé lu."],
  ["illisible", "À saisir à la main", "Montant, devise ou date non lisibles sur la pièce."],
  ["tiers", "Au nom d'un tiers", "Pièces établies au nom de quelqu'un d'autre que la société ou son dirigeant."],
  ["deja", "Opération déjà justifiée par une autre pièce", "Une seule opération de ce montant sur les comptes, et elle porte déjà une autre pièce : soit c'est le même achat (à confirmer dans Doublons), soit un autre paiement (ouvre la pièce pour le dire)."],
  ["sans_objet", "Montant nul", "Rien à rapprocher."],
  ["ecarte", "Écartées (dépenses personnelles)", "Pièces que tu as écartées : elles ne sont plus proposées."]
];

const rapDec = () => (state.rapDecisions = state.rapDecisions || {});
const rapPaire = (a, b) => [a, b].sort().join("|");
const rapVisible = () => view.section === "finances" && financeTab === "rapprochement" && !view.detailId;
function rapMontant(m, devise) {
  if (m == null) return "—";
  if (!devise || devise === "EUR") return euros(m);
  try { return new Intl.NumberFormat("fr-FR", { style: "currency", currency: devise }).format(m); } catch (e) { return Number(m).toFixed(2) + " " + devise; }
}
const rapBanque = (b) => RAP_BANQUES[b] || b || "";
const rapBanquesLues = () => banqueReleves().filter((r) => r.banque && r.du && r.au && !r.csv).map((r) => rapBanque(r.banque)).filter((b, i, a) => b && a.indexOf(b) === i).sort();
const rapCompte = (op) => { const r = banqueReleves().find((x) => x.compte === op._compte); return rapBanque(r && r.banque) || op._titulaire || op._compte || ""; };

// ---------------------------------------------------------------- calcul (mis en cache)
function rapCalcul() {
  if (!banqueStore || !banqueStore.qualifs || typeof Rapprochement === "undefined") return null;
  const dec = rapDec();
  const cle = [banqueStore.updatedAt || 0, banqueStore.qualifsMarque || "", banqueFactures().length, banqueOps().length,
    state.invoices.map((v) => (v.bankOpId ? v.bankOpId : [v.id, v.amount, v.vatRate, v.status, v.paymentDate || v.startDate, v.payMode, v.direction].join(":")) + ">" + (v.bankFactureId || "") + (v.bankFactureIds || []).join("+") + (v.bankPieceIds ? "~" + v.bankPieceIds.join("+") : "") + ">" + String(v.receiptUrl || "").slice(-48)).join(","),
    JSON.stringify(dec, (k, v) => (k.indexOf("hc:") === 0 ? undefined : v))].join("#");   // « hc: » ne change rien au calcul
  if (rapCache && rapCache.cle === cle) return rapCache;
  const d = { pasDoublon: {}, doublon: {}, pasLien: {}, cca: {}, lienOk: {}, pasDouble: {} };
  Object.keys(dec).forEach((k) => {
    const v = dec[k]; if (!v) return;
    if (k.indexOf("nd:") === 0) d.pasDoublon[k.slice(3)] = true;
    else if (k.indexOf("od:") === 0) d.doublon[k.slice(3)] = true;
    else if (k.indexOf("nl:") === 0) { const i = k.indexOf("|"); const f = k.slice(3, i), o = k.slice(i + 1); (d.pasLien[f] = d.pasLien[f] || []).push(o); }
    else if (k.indexOf("cca:") === 0 && v === "non") d.cca[k.slice(4)] = false;
    else if (k.indexOf("lk:") === 0) d.lienOk[k.slice(3)] = true;
    else if (k.indexOf("ed:") === 0) d.pasDouble[k.slice(3)] = true;
  });
  const factures = banqueFactures(), qualifs = banqueStore.qualifs, ops = banqueOps();
  const entree = {
    ops, factures, qualifs, fx: banqueStore.fx || {}, ecritures: state.invoices, cartesPerso: banqueStore.cartesPerso || [], titulaires: banqueStore.titulaires || null, decisions: d,
    releves: banqueReleves().filter((r) => r.banque && r.du && r.au && !r.csv).map((r) => ({ banque: r.banque, compte: r.compte, du: r.du, au: r.au, soldeDebut: r.soldeDebut }))
  };
  const out = { cle, res: null, erreur: "", U: {}, P: {}, F: {}, O: {} };
  try {
    out.res = Rapprochement.calculer(entree);
    Rapprochement.pieces(factures, qualifs, entree.titulaires).forEach((p) => (out.P[p.id] = p));
    factures.forEach((f) => (out.F[f.fileId] = f)); ops.forEach((o) => (out.O[o.id] = o));
    out.res.unites.forEach((u) => (out.U[u.id] = u));
  } catch (e) { out.erreur = String((e && e.message) || e); if (window.console) console.error("Rapprochement :", e); }
  return (rapCache = out);
}
// Nombre de rapprochements certains en attente : sert de pastille sur l'onglet.
function rapEnAttente() { const R = rapCalcul(); return R && R.res ? rapCertains(R).length : 0; }

// ---------------------------------------------------------------- lecture des résultats
const rapUnites = (R, statut) => R.res.unites.filter((u) => u.statut === statut).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
// Liens certains à valider. Ceux qui remplaceraient une pièce déjà jointe ne sont jamais appliqués en série (voir « À confirmer »).
const rapCertains = (R) => rapUnites(R, "certain").filter((u) => !u.remplace);
// Pièces déjà jointes à une transaction, mais qui ne lui correspondent pas.
const rapLiens = (R) => (R.res.liens || []).filter((l) => R.O[l.opId]);
// Dépenses saisies à la main qui font double emploi avec une opération du relevé.
const rapDoubles = (R) => (R.res.ecrituresDoubles || []).filter((d) => R.O[d.opId] && state.invoices.some((v) => v.id === d.ecriture && !v.bankOpId));
// Périmètre : le rapprochement porte sur la période des relevés lus. Une pièce datée d'avant le premier relevé est
// « hors périmètre » : elle reste consultable, à part, mais ne compte plus dans les pastilles ni dans les totaux.
const rapDebut = (R) => (R.res.couverture && R.res.couverture.du) || "";
const rapAvant = (R, date) => { const d = rapDebut(R); return !!(d && date && date < d); };
// Copies à ranger : on retire celles dont le rangement est déjà demandé. Les pièces de la période d'abord.
function rapDoublons(R) {
  const dec = rapDec();
  return R.res.doublons.map((g) => { const date = (R.P[g.garder] || {}).date || ""; return Object.assign({}, g, { autres: g.autres.filter((id) => dec["rg:" + id] !== "doublon" && R.F[id]), date, avant: rapAvant(R, date) }); })
    .filter((g) => g.autres.length && R.F[g.garder]).sort((a, b) => a.avant - b.avant || String(b.date).localeCompare(String(a.date)));
}
// Doutes (deux pièces qui se ressemblent) : i est leur rang dans le calcul, que les boutons rappellent.
function rapDoutes(R) {
  return (R.res.doutes || []).map((g, i) => { const date = (R.U[g.unites[0]] || {}).date || ""; return { g, i, date, avant: rapAvant(R, date) }; }).sort((a, b) => a.avant - b.avant || String(b.date).localeCompare(String(a.date)));
}
// Pièces de l'onglet « Autres » : celles de la période, et celles d'avant.
function rapAutres(R, avant) {
  const statuts = RAP_AUTRES.map((x) => x[0]);
  return R.res.unites.filter((u) => statuts.indexOf(u.statut) > -1 && (u.statut === "anterieur" || rapAvant(R, u.date)) === avant);
}
function rapOpsSansPiece(R) {
  return R.res.opsSansPiece.map((id) => R.O[id]).filter((op) => { if (!op) return false; const st = txStateOf(op); return st === "aimporter" || st === "ajustifier"; })
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
// Virements entre la société et un associé, pas encore portés au compte courant. Ceux dont le motif cite le
// compte courant y sont déjà, d'office (ccaVirementsReleve) : il n'y a rien à confirmer. Ceux qu'un mouvement saisi
// avant l'import du relevé annonce (même sens, même montant, à une semaine près) y sont aussi.
function rapVirementsAssocie(R) {
  const dec = rapDec(), deja = new Set(state.ccaMovements.map((m) => m.bankOpId).filter(Boolean)), pris = new Set();
  return Object.keys(R.O).map((id) => R.O[id]).sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .filter((op) => /VIR/i.test(op.nature || "") && !deja.has(op.id) && dec["va:" + op.id] !== "non" && !MOTIF_CCA.test(rapMotif(op)) && bankAssociateFor(op) && !ccaSaisiPour(op, null, pris))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
// Motif imprimé sur le relevé (« MOTIF: Remboursement CCA ») : c'est lui qui dit ce qu'est le virement.
function rapMotif(op) { const m = /MOTIF\s*:\s*(.+?)(?=\s+[A-ZÉ]{2,}\s*:|\s+[\d.\s]+,\d{2}\s*$|$)/.exec(String((op && op.detail) || "")); return m ? m[1].trim().slice(0, 80) : ""; }
function rapRanges() {
  const dec = rapDec(), faits = (banqueStore && banqueStore.ranges) || {}, out = [];
  const vus = new Set();
  Object.keys(faits).forEach((id) => { vus.add(id); out.push(Object.assign({ id, fait: !!faits[id].vers && !faits[id].erreur, demande: dec["rg:" + id] || "" }, faits[id])); });
  Object.keys(dec).forEach((k) => { if (k.indexOf("rg:") !== 0) return; const id = k.slice(3); if (vus.has(id) || dec[k] === "remettre" || !dec[k]) return; const f = banqueFactures().find((x) => x.fileId === id); out.push({ id, fait: false, demande: dec[k], vers: dec[k], nom: f ? f.nom : id, url: f ? f.url : "" }); });
  return out;
}
function rapAssocie() { const l = state.contacts.filter((c) => c.category === "associe"); return l.find((c) => c.id === rapAssoc) || (l.length === 1 ? l[0] : null); }
function rapSociete() {
  if (rapSoc && state.companies.some((c) => c.id === rapSoc)) return rapSoc;
  const n = {}; state.invoices.forEach((v) => { if (v.bankOpId && v.companyId) n[v.companyId] = (n[v.companyId] || 0) + 1; });
  const best = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
  return best || (state.companies.length === 1 ? state.companies[0].id : "");
}

// ---------------------------------------------------------------- actions
// Achat en devise : le relevé donne le montant d'origine de chaque débit, donc le cours de la banque ce jour-là
// (un achat réglé en plusieurs fois a un cours par débit). À défaut, le total de la pièce rapporté au débit.
function rapFx(u, op) {
  if (!op || !op.montant) return null;
  const lo = Rapprochement.lireOp(op), cours = (m) => Math.round((m / Math.abs(op.montant)) * 1e6) / 1e6;
  if (lo.devise && lo.devise !== "EUR" && lo.dmontant) return { devise: lo.devise, montant: lo.dmontant, taux: cours(lo.dmontant), source: "banque" };
  const t = u && u.total;
  if (t && t.devise && t.devise !== "EUR" && t.montant && !t.partiel && !(u.opsPlus || []).length) return { devise: t.devise, montant: t.montant, taux: cours(t.montant), source: "banque" };
  return null;
}
// Un fichier contient d'ordinaire une seule pièce. Quand l'un de ceux de l'achat en contient plusieurs (facture
// récapitulative, page de tickets), l'écriture nomme les pièces qu'elle justifie : les autres restent à traiter.
function rapPiecesDe(R, us) {
  if (!R.nbPieces) { R.nbPieces = {}; Object.keys(R.P).forEach((k) => { const f = R.P[k].fileId; R.nbPieces[f] = (R.nbPieces[f] || 0) + 1; }); }
  const ids = []; us.forEach((x) => (x.pieces || []).forEach((id) => { if (R.P[id] && ids.indexOf(id) < 0) ids.push(id); }));
  return ids.some((id) => R.nbPieces[R.P[id].fileId] > 1) ? ids : null;
}
function rapMarquer(inv, f, u, op) {
  inv.receiptUrl = f.url; inv.bankFactureId = f.fileId; inv.noReceipt = false;
  const autres = (u.fichiers || []).filter((x) => x !== f.fileId);
  if (autres.length) inv.bankFactureIds = autres; else delete inv.bankFactureIds;
  if (u.pieces && u.pieces.length) inv.bankPieceIds = u.pieces; else delete inv.bankPieceIds;
  const fx = rapFx(u, op); if (fx) inv.fx = fx;
}
// Relie une unité à son opération : crée l'écriture si besoin, pose le justificatif. Renvoie true si c'est fait.
// R : le calcul en cours (un seul pour toute une série, les écritures changeant à chaque lien posé).
// Paiement groupé (« 3 PAIEMENTS COFIROUTE ») : toutes les pièces du groupe justifient ensemble la même opération.
// remplacer : la transaction porte une pièce qui ne lui correspond pas, et l'utilisateur a demandé de la remplacer.
function rapAppliquer(R, u, opId, remplacer) {
  if (!R || !R.res) return false;
  const op = R.O[opId || u.opId]; if (!op) return false;
  const us = !opId && u.groupe ? u.groupe.map((id) => R.U[id]).filter(Boolean) : [u], fichiers = [];
  us.forEach((x) => { const p = R.P[x.principal]; [p && p.fileId].concat(x.fichiers || []).forEach((id) => { if (id && fichiers.indexOf(id) < 0) fichiers.push(id); }); });
  const f = R.F[fichiers[0]]; if (!f || !f.url) return false;
  const inv = txImportOp(op); if (!inv) return false;
  if (inv.receiptUrl && !remplacer && fichiers.indexOf(inv.bankFactureId) < 0) return false;   // déjà justifiée par une autre pièce : on n'écrase rien
  if (remplacer) delete inv.fx;
  const pieces = rapPiecesDe(R, us);
  rapMarquer(inv, f, { fichiers, pieces, total: us.length === 1 ? u.total : null, opsPlus: u.opsPlus }, op);
  (u.opsPlus || []).forEach((id) => { const o2 = R.O[id], i2 = o2 && txImportOp(o2); if (i2 && !i2.receiptUrl) { i2.receiptUrl = f.url; i2.bankFactureId = f.fileId; i2.noReceipt = false; if (pieces) i2.bankPieceIds = pieces; const fx2 = rapFx(null, o2); if (fx2) i2.fx = fx2; } });
  return true;
}
function rapRefuserLien(u, opIds) {
  const dec = rapDec();
  (u.fichiers || []).forEach((fid) => opIds.forEach((o) => (dec["nl:" + fid + "|" + o] = 1)));
}
// Fusionne une écriture saisie à la main avec l'opération du relevé qui la paie : l'écriture saisie est gardée
// (titre, TVA, catégorie, pièce) et reçoit l'opération ; l'écriture importée en double, s'il y en a une, disparaît
// après avoir cédé ce qui manquait (pièce, catégorie, contact).
function rapFusionner(R, ecritureId, opId) {
  const m = state.invoices.find((v) => v.id === ecritureId), op = R && R.O[opId];
  if (!m || !op || m.bankOpId) return false;
  const imp = invoiceOfOp(op.id);
  if (imp && imp.id !== m.id) {
    if (imp.direction === "recette") return false;   // jamais un encaissement
    if (!m.receiptUrl && imp.receiptUrl) { m.receiptUrl = imp.receiptUrl; m.noReceipt = false; ["bankFactureId", "bankFactureIds", "bankPieceIds", "fx"].forEach((k) => { if (imp[k]) m[k] = imp[k]; }); }
    else if (m.receiptUrl && imp.receiptUrl) {
      // Les deux portaient une pièce : celles de l'opération restent attachées, comme autres documents du même paiement.
      const ids = (v) => [v.bankFactureId, v.receiptFileId, driveIdOf(v.receiptUrl || "")].concat(v.bankFactureIds || []).filter(Boolean);
      const garde = new Set(ids(m)), plus = [...new Set(ids(imp))].filter((id) => !garde.has(id));
      if (plus.length) m.bankFactureIds = (m.bankFactureIds || []).concat(plus);
    }
    ["categoryName", "contactId", "accountId"].forEach((k) => { if (!m[k] && imp[k]) m[k] = imp[k]; });
    state.invoices = state.invoices.filter((x) => x.id !== imp.id);
  }
  // Le montant payé est celui du relevé : une saisie à quelques centimes près le prend, au même taux de TVA.
  const t = Math.abs(Number(op.montant) || 0);
  if (m.direction === "depense" && t > 0 && Math.round(invTTC(m) * 100) !== Math.round(t * 100)) { const h = htAuTaux(t, m.vatRate || 0); m.amount = h.amount; m.vatRate = h.vatRate; }
  m.bankOpId = op.id; m.bankCompte = op._compte || m.bankCompte || ""; m.bankDetail = String(op.detail || "").slice(0, 200); m.payMode = "compte";
  if (!m.accountId) { const cid = state.bankMap[op._compte], acc = cid && companyAccounts(cid)[0]; if (acc) m.accountId = acc.id; }
  return true;
}
function rapCreerCca(R, u) {
  if (!R || !R.res) return null;
  const p = R.P[u.principal], f = p && R.F[p.fileId], asso = rapAssocie(), cid = rapSociete();
  if (!p || !f) return null;
  if (!asso) { toast("Choisis d'abord l'associé qui a payé"); return null; }
  if (!cid) { toast("Choisis d'abord la société concernée"); return null; }
  if (u.eur == null) { toast("Cours de change indisponible à cette date : saisis l'écriture à la main"); return null; }
  const v = { id: uid(), title: ((u.avoir ? "Remboursement " : "") + (p.emetteur || f.nom || "Dépense") + (p.objet ? " — " + String(p.objet).slice(0, 70) : "")).trim(), reference: p.numero || "",
    direction: u.avoir ? "recette" : "depense", status: "payee", amount: Math.round(u.eur * 100) / 100, vatRate: 0, startDate: u.date, hasDueDate: false, dueDate: "", paymentDate: u.date,
    companyId: cid, contactId: null, categoryName: "", payMode: "associe", accountId: null, associateId: asso.id, receiptUrl: f.url, noReceipt: false, bankFactureId: f.fileId };
  const autres = (u.fichiers || []).filter((x) => x !== f.fileId); if (autres.length) v.bankFactureIds = autres;
  const pieces = rapPiecesDe(R, [u]); if (pieces) v.bankPieceIds = pieces;
  if (u.conversion) v.fx = { devise: u.total.devise, montant: u.total.montant, taux: u.conversion.taux, dateTaux: u.conversion.dateTaux || u.conversion.date || "", source: "BCE" };
  state.invoices.push(v);
  return v;
}
function rapRangement() { const dec = rapDec(), out = {}; Object.keys(dec).forEach((k) => { if (k.indexOf("rg:") === 0 && dec[k]) out[k.slice(3)] = dec[k]; }); return out; }
// Écrit les demandes de rangement dans le fichier que lit le script banque (regroupées : un seul envoi).
function rapEnvoyerRangement() {
  if (!(window.DriveSync && DriveSync.writeRangement && DriveSync.isConnected())) { rapEnvoi = "erreur"; return; }
  rapEnvoi = "envoi"; clearTimeout(rapEnvoiTimer);
  rapEnvoiTimer = setTimeout(async () => {
    try { await DriveSync.writeRangement({ version: 1, majLe: new Date().toISOString(), ranger: rapRangement() }); rapEnvoi = "ok"; }
    catch (e) { rapEnvoi = "erreur"; }
    if (rapVisible()) render();
  }, 700);
}

// ---------------------------------------------------------------- rendu
function rapPieceCell(R, u) {
  const p = R.P[u.principal] || {}, n = (u.fichiers || []).length;
  const sous = [RAP_NATURES[p.nature] || "Pièce", p.numero ? "n° " + String(p.numero).slice(0, 28) : "", p.objet ? String(p.objet).slice(0, 60) : ""].filter(Boolean).join(" · ");
  return `<div class="tx-label">${esc(p.emetteur || p.nom || "Pièce")}${n > 1 ? ` <span class="pm-tag" title="${n} fichiers pour cet achat">${n} pièces</span>` : ""}</div><div class="tx-sub">${esc(sous)}</div>`;
}
function rapTotalCell(u) {
  if (!u.total) return '<span class="muted">—</span>';
  const etr = u.total.devise !== "EUR";
  const eur = u.debitEur != null ? u.debitEur : u.conversion ? u.conversion.eur : null;
  return `${u.avoir ? "+ " : ""}${esc(rapMontant(u.total.montant, u.total.devise))}${etr && eur != null ? `<div class="tx-sub">${u.debitEur != null ? "débité " : "≈ "}${euros(eur)}</div>` : ""}`;
}
function rapOpCell(R, opId, plus) {
  const op = R.O[opId]; if (!op) return '<span class="muted">Opération introuvable</span>';
  const extra = (plus || []).map((id) => R.O[id]).filter(Boolean);
  return `<div class="tx-label">${esc(bankOpLabel(op))}</div><div class="tx-sub">${esc(fmtDate(op.date))} · ${esc(rapCompte(op))} · <span class="${op.montant >= 0 ? "pos" : "neg"}">${euros(op.montant)}</span>${extra.map((o) => ` + <span class="neg">${euros(o.montant)}</span> le ${esc(fmtDate(o.date))}`).join("")}</div>`;
}
function rapLimite(cle, rows, max) {
  if (rapTout[cle] || rows.length <= max) return { rows, plus: "" };
  return { rows: rows.slice(0, max), plus: `<div style="padding:10px 12px"><button class="btn ghost small" data-rap-tout="${esc(cle)}">Afficher les ${rows.length - max} autres</button></div>` };
}
const rapVide = (t) => `<div class="card"><div class="muted" style="text-align:center;padding:16px 8px">${t}</div></div>`;

function rapSectionValider(R) {
  const us = rapCertains(R);
  if (!us.length) return rapVide("Aucun rapprochement en attente : tout ce qui pouvait être relié avec certitude l'est déjà.");
  const L = rapLimite("valider", us, 80);
  return `<div class="rap-bar"><span class="grow muted">Montant identique au centime et date concordante : ces liens sont sûrs. Rien n'est enregistré avant ton clic.</span><button class="btn small" data-rap-appliquer-tout>${icon("check")} Tout appliquer (${us.length})</button></div>
    <div class="card tx-card"><table class="rap-table"><thead><tr><th>Date</th><th>Pièce</th><th class="num">Montant</th><th>Opération bancaire</th><th class="rap-m">Preuve</th><th></th></tr></thead><tbody>${L.rows.map((u) => `<tr class="tx-row ${rapOpen === u.id ? "open" : ""}" data-rap-open="${esc(u.id)}">
      <td class="tx-date">${esc(fmtDate(u.date))}</td><td class="rap-main">${rapPieceCell(R, u)}</td><td class="tx-amount">${rapTotalCell(u)}</td><td class="rap-op">${rapOpCell(R, u.opId, u.opsPlus)}</td>
      <td class="rap-m tx-sub">${esc(u.raison || "")}</td><td class="rap-act"><button class="btn small" data-rap-appliquer="${esc(u.id)}">Appliquer</button></td></tr>`).join("")}</tbody></table>${L.plus}</div>`;
}
function rapSectionConfirmer(R) {
  const us = rapUnites(R, "propose"), liens = rapLiens(R);
  if (!us.length && !liens.length) return rapVide("Aucune proposition à confirmer.");
  let h = "";
  if (liens.length) {
    h += `<div class="section-h">Pièces jointes à vérifier <span class="pm-tag">${liens.length}</span></div><div class="muted rap-note">La pièce jointe à ces transactions ne correspond pas au débit (autre montant, autre commerçant). Tant que tu n'as pas tranché, la transaction est comptée comme non justifiée.</div>`;
    h += liens.map((l) => {
      const p = R.P[l.piece] || {}, f = R.F[l.fichier] || {}, bon = R.res.unites.find((u) => u.statut === "certain" && u.remplace && u.opId === l.opId);
      return `<div class="card rap-prop"><div class="tx-cand"><div class="grow">${rapOpCell(R, l.opId)}</div><button class="btn ghost small" data-rap-voir-op="${esc(l.opId)}">Ouvrir</button></div>
      <div class="rap-file"><span class="tx-badge warn">Jointe aujourd'hui</span> <a href="${esc(f.url || "#")}" target="_blank" rel="noopener">${esc(f.nom || l.fichier)}</a><div class="tx-sub">${esc([p.emetteur, p.date ? fmtDate(p.date) : "", p.ttc != null ? rapMontant(p.ttc, p.devise) : ""].filter(Boolean).join(" · "))}</div></div>
      ${bon ? `<div class="rap-file rap-click" data-rap-open="${esc(bon.id)}"><span class="tx-badge ok">Pièce correspondante</span> ${esc((R.P[bon.principal] || {}).emetteur || "Pièce")}<div class="tx-sub">${esc(fmtDate(bon.date))} · ${esc(rapMontant(bon.total.montant, bon.total.devise))} · ${esc(bon.raison || "")}</div></div>` : ""}
      <div class="inline" style="gap:8px;margin-top:8px;flex-wrap:wrap">${bon ? `<button class="btn small" data-rap-remplacer="${esc(bon.id)}">Remplacer par la pièce correspondante</button>` : ""}<button class="btn ghost small" data-rap-lien-ok="${esc(l.opId)}">La pièce jointe est la bonne</button></div></div>`;
    }).join("");
  }
  if (!us.length) return h;
  return h + (liens.length ? `<div class="section-h">Propositions <span class="pm-tag">${us.length}</span></div>` : "") + `<div class="rap-bar"><span class="grow muted">Ici, un doute subsiste (date éloignée, montant différent d'un pourboire, deux pièces pour une opération) : à toi de trancher.</span></div>` + us.map((u) => `<div class="card rap-prop">
      <div class="inline rap-click" data-rap-open="${esc(u.id)}"><div class="grow">${rapPieceCell(R, u)}</div><div class="tx-amount">${rapTotalCell(u)}<div class="tx-sub">${esc(fmtDate(u.date))}</div></div></div>
      ${(u.candidats || []).map((c) => `<div class="tx-cand"><div class="grow">${rapOpCell(R, c.opId)}<div class="tx-sub">${esc(c.raison || "")}</div></div><button class="btn small" data-rap-relier="${esc(u.id)}|${esc(c.opId)}">Relier</button></div>`).join("")}
      <div class="inline" style="gap:8px;margin-top:6px"><button class="btn ghost small" data-rap-aucune="${esc(u.id)}">Aucune de ces opérations</button></div></div>`).join("");
}
function rapFichier(R, id, garde) {
  const f = R.F[id] || {};
  return `<div class="rap-file"><span class="tx-badge ${garde ? "ok" : "warn"}">${garde ? "À garder" : "Copie"}</span> <a href="${esc(f.url || "#")}" target="_blank" rel="noopener">${esc(f.nom || id)}</a><span class="tx-sub"> · ${esc(f.dossier || "")}</span></div>`;
}
function rapSectionDoublons(R) {
  const gs = rapDoublons(R), doutes = rapDoutes(R), ranges = rapRanges(), dbl = rapDoubles(R);
  const nbDe = (l) => l.reduce((a, g) => a + g.autres.length, 0), fichiers = (n) => n + " fichier" + (n > 1 ? "s" : "");
  const carteDoute = ({ g, i }) => `<div class="card rap-prop">${g.unites.map((id) => { const u = R.U[id]; return u ? `<div class="inline rap-click" data-rap-open="${esc(id)}"><div class="grow">${rapPieceCell(R, u)}</div><div class="tx-amount">${rapTotalCell(u)}<div class="tx-sub">${esc(fmtDate(u.date))}${(R.P[u.principal] || {}).heure ? " · " + esc(R.P[u.principal].heure) : ""}</div></div></div>` : ""; }).join("")}
      <div class="inline" style="gap:8px;margin-top:8px;flex-wrap:wrap"><span class="tx-sub grow">${esc(g.raison || "")}</span><button class="btn small" data-rap-doute-oui="${i}">${g.type === "achat" ? "C'est le même achat" : "C'est la même pièce"}</button><button class="btn ghost small" data-rap-doute-non="${i}">${g.type === "achat" ? "Ce sont deux achats" : "Ce sont des pièces distinctes"}</button></div></div>`;
  const carteCopies = (g) => { const i = gs.indexOf(g); return `<div class="card rap-prop">${rapFichier(R, g.garder, true)}${g.autres.map((id) => rapFichier(R, id, false)).join("")}
      <div class="inline" style="gap:8px;margin-top:8px;flex-wrap:wrap"><span class="tx-sub grow">${esc(g.raison || "")}</span><button class="btn ghost small" data-rap-comparer="${esc(g.garder)}|${esc(g.autres[0])}">Comparer</button><button class="btn ghost small" data-rap-pasdoublon="${i}">Ce ne sont pas des doublons</button><button class="btn small" data-rap-ranger="${i}">Ranger ${g.autres.length > 1 ? "les " + g.autres.length + " copies" : "la copie"}</button></div></div>`; };
  const iciD = doutes.filter((x) => !x.avant), avantD = doutes.filter((x) => x.avant), iciG = gs.filter((g) => !g.avant), avantG = gs.filter((g) => g.avant);
  let h = "";
  if (dbl.length) {
    const surs = dbl.filter((d) => d.sur), tot = dbl.filter((d) => d.importee).reduce((a, d) => a + Math.abs(R.O[d.opId].montant), 0), L = rapLimite("doubles", dbl, 40);
    h += `<div class="section-h">Dépenses saisies deux fois <span class="pm-tag">${dbl.length}</span>${tot ? ` <span class="tx-sub">${euros(tot)} comptés en double</span>` : ""}</div>
      <div class="rap-bar"><span class="grow muted">Ces dépenses saisies à la main correspondent, au centime, à une opération du relevé. Quand l'opération a aussi été importée, la dépense est comptée deux fois. « Fusionner » garde ton écriture (titre, TVA, pièce) et lui rattache l'opération ; l'écriture importée en double disparaît.</span>${surs.length ? `<button class="btn small" data-rap-fusionner-tout>Tout fusionner (${surs.length})</button>` : ""}</div>
      <div class="card tx-card"><table class="rap-table"><thead><tr><th>Date</th><th>Écriture saisie</th><th class="num">Montant</th><th>Opération du relevé</th><th></th></tr></thead><tbody>${L.rows.map((d) => {
        const v = state.invoices.find((x) => x.id === d.ecriture), imp = d.importee && state.invoices.find((x) => x.id === d.importee);
        return `<tr><td class="tx-date">${esc(fmtDate(v.paymentDate || v.startDate))}</td><td class="rap-main"><div class="tx-label">${esc(v.title || "Écriture")}</div><div class="tx-sub">${v.receiptUrl ? "avec pièce" : "sans pièce"}${d.sur ? "" : " · plusieurs correspondances possibles : vérifie avant de fusionner"}</div></td><td class="tx-amount neg">${euros(-invTTC(v))}</td>
          <td class="rap-op">${rapOpCell(R, d.opId)}<div class="tx-sub">${imp ? "importée aussi : « " + esc(imp.title || "écriture") + " »" : "pas encore importée"}</div></td>
          <td class="rap-act"><button class="btn small" data-rap-fusionner="${esc(d.ecriture)}|${esc(d.opId)}">Fusionner</button><button class="btn ghost small" data-rap-pasdouble="${esc(d.ecriture)}|${esc(d.opId)}" title="Ce sont deux dépenses distinctes : ne plus le proposer">Deux dépenses</button></td></tr>`;
      }).join("")}</tbody></table>${L.plus}</div>`;
  }
  if (rapEnvoi === "erreur") h += `<div class="card rap-alerte">Le rangement n'a pas pu être transmis au Drive. Vérifie la connexion, puis <button class="btn ghost small" data-rap-renvoyer>réessaie</button>.</div>`;
  if (iciD.length) {
    h += `<div class="section-h">À confirmer <span class="pm-tag">${iciD.length}</span></div><div class="muted rap-note">Ces pièces se ressemblent sans rien pour trancher : même émetteur, même jour et même montant sans numéro ni heure commune, ou deux pièces pour une seule opération sur les comptes. Tant que tu n'as pas répondu, elles restent comptées séparément.</div>`;
    h += iciD.map(carteDoute).join("");
  }
  if (iciG.length) {
    const L = rapLimite("doublons", iciG, 60);
    h += `<div class="section-h">Copies d'une même pièce <span class="pm-tag">${iciG.length}</span></div>
      <div class="rap-bar"><span class="grow muted">La même pièce existe en plusieurs exemplaires. Les copies sont déplacées dans « Justificatifs / Doublons » par le script (dans l'heure) : rien n'est supprimé, et tu peux les remettre en place.</span><button class="btn small" data-rap-ranger-tout="ici">Tout ranger (${fichiers(nbDe(iciG))})</button></div>`;
    h += L.rows.map(carteCopies).join("") + L.plus;
  }
  if (!iciG.length && !iciD.length && !dbl.length) h += rapVide("Aucun doublon à traiter sur la période des relevés.");
  // Avant le premier relevé : hors périmètre, replié tant qu'on ne le demande pas.
  if (avantG.length || avantD.length) {
    const debut = esc(fmtDate(rapDebut(R)));
    h += `<div class="section-h">Avant le ${debut} <span class="tx-sub">hors périmètre</span></div>`;
    if (!rapTout.avant) h += `<div class="card"><div class="rap-bar" style="margin:0"><span class="grow muted">${avantG.length ? fichiers(nbDe(avantG)) + " en double" : ""}${avantG.length && avantD.length ? " et " : ""}${avantD.length ? avantD.length + " cas à trancher" : ""} sur des pièces d'avant le premier relevé lu. Rien ne presse : ils ne comptent pas dans le rapprochement.</span><button class="btn ghost small" data-rap-tout="avant">Afficher</button></div></div>`;
    else {
      h += avantD.map(carteDoute).join("");
      if (avantG.length) { const L = rapLimite("doublons-avant", avantG, 40); h += `<div class="rap-bar"><span class="grow muted">Copies de pièces d'avant le ${debut}.</span><button class="btn small" data-rap-ranger-tout="avant">Tout ranger (${fichiers(nbDe(avantG))})</button></div>` + L.rows.map(carteCopies).join("") + L.plus; }
    }
  }
  if (ranges.length) {
    const L2 = rapLimite("ranges", ranges, 12);
    h += `<div class="section-h">Rangés <span class="pm-tag">${ranges.length}</span>${rapEnvoi === "envoi" ? ' <span class="tx-sub">envoi…</span>' : ""}</div><div class="card tx-card"><table class="rap-table"><tbody>${L2.rows.map((x) => `<tr><td>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.nom || x.id)}</a>` : esc(x.nom || x.id)}<div class="tx-sub">${x.erreur ? "Déplacement impossible : " + esc(x.erreur) : x.demande === "remettre" ? "Remise en place demandée" : x.fait ? "Rangé dans « " + (x.vers === "ecarte" ? "Écartés" : "Doublons") + " »" + (x.le ? " le " + esc(fmtDate(String(x.le).slice(0, 10))) : "") : "Rangement demandé : fait au prochain passage du script (dans l'heure)"}</div></td>
      <td class="rap-act">${x.demande === "remettre" ? "" : `<button class="btn ghost small" data-rap-remettre="${esc(x.id)}">Remettre</button>`}</td></tr>`).join("")}</tbody></table>${L2.plus}</div>`;
  }
  return h;
}
function rapSectionPerso(R) {
  const us = rapUnites(R, "cca"), virs = rapVirementsAssocie(R);
  const assos = state.contacts.filter((c) => c.category === "associe"), asso = rapAssocie(), cid = rapSociete();
  let h = "";
  const choix = `<div class="card rap-choix"><label class="field"><span>Associé qui a payé</span>${assos.length ? `<select data-rap-assoc>${assos.length > 1 ? '<option value="">— Choisir —</option>' : ""}${assos.map((c) => `<option value="${c.id}" ${asso && asso.id === c.id ? "selected" : ""}>${esc(contactName(c))}</option>`).join("")}</select>` : '<div class="muted" style="font-size:13px">Crée d\'abord le contact de l\'associé (catégorie « Associé ») dans Contacts.</div>'}</label>
      <label class="field"><span>Société concernée</span><select data-rap-soc>${state.companies.length > 1 && !cid ? '<option value="">— Choisir —</option>' : ""}${state.companies.map((c) => `<option value="${c.id}" ${c.id === cid ? "selected" : ""}>${esc(c.name || "Société")}</option>`).join("")}</select></label></div>`;
  if (virs.length) {
    h += `<div class="section-h">Virements entre la société et l'associé <span class="pm-tag">${virs.length}</span></div><div class="muted rap-note">Un virement de la société à l'associé rembourse son compte courant ; un virement de l'associé à la société est un apport. Confirme-le pour qu'il entre dans le solde.</div>`;
    h += virs.map((op) => `<div class="card rap-prop"><div class="inline"><div class="grow"><div class="tx-label">${esc(bankOpLabel(op))}</div><div class="tx-sub">${esc(fmtDate(op.date))} · ${esc(rapCompte(op))}${rapMotif(op) ? ` · <strong>Motif : ${esc(rapMotif(op))}</strong>` : ""}</div><div class="tx-sub">${esc((op.detail || "").slice(0, 120))}</div></div><div class="tx-amount ${op.montant >= 0 ? "pos" : "neg"}">${euros(op.montant)}</div></div>
      <div class="inline" style="gap:8px;margin-top:8px;flex-wrap:wrap"><button class="btn small" data-rap-vir-oui="${esc(op.id)}">${op.montant < 0 ? "Remboursement de compte courant" : "Apport en compte courant"}</button><button class="btn ghost small" data-rap-vir-non="${esc(op.id)}">Autre chose (salaire, frais…)</button></div></div>`).join("");
  }
  if (!us.length) return choix + h + rapVide("Aucune dépense payée personnellement à traiter.");
  const surs = us.filter((u) => u.sur), doute = us.filter((u) => !u.sur);
  const total = (l) => l.reduce((a, u) => a + (u.avoir ? -1 : 1) * (u.eur || 0), 0);
  const banques = rapBanquesLues().join(" et ") || "de la société";
  const ligne = (u) => `<tr class="tx-row ${rapOpen === u.id ? "open" : ""}" data-rap-open="${esc(u.id)}"><td class="tx-date">${esc(fmtDate(u.date))}</td><td class="rap-main">${rapPieceCell(R, u)}<div class="tx-sub">${esc(u.raison || "")}</div></td>
      <td class="tx-amount">${rapTotalCell(u)}</td><td class="rap-act"><button class="btn small" data-rap-cca="${esc(u.id)}" title="Créer l'écriture en compte courant d'associé">Compte courant</button><button class="btn ghost small" data-rap-perso="${esc(u.id)}" title="Dépense personnelle : ne plus la proposer">Personnel</button></td></tr>`;
  const bloc = (cle, titre, note, l, bouton) => { if (!l.length) return ""; const L = rapLimite(cle, l, 60); return `<div class="section-h">${titre} <span class="pm-tag">${l.length}</span> <span class="tx-sub">${euros(total(l))}</span></div><div class="rap-bar"><span class="grow muted">${note}</span>${bouton || ""}</div><div class="card tx-card"><table class="rap-table"><thead><tr><th>Date</th><th>Pièce</th><th class="num">Montant</th><th></th></tr></thead><tbody>${L.rows.map(ligne).join("")}</tbody></table>${L.plus}</div>`; };
  h += bloc("perso1", "À passer en compte courant d'associé", `Dépenses payées dont le débit ne figure sur aucun relevé ${esc(banques)}, ou réglées avec un moyen personnel (carte personnelle, espèces) : c'est l'associé qui les a payées. « Compte courant » crée l'écriture à son nom ; un montant en devise est converti au cours de la BCE du jour du paiement. « Personnel » écarte une dépense qui n'est pas celle de la société.`, surs,
    `<button class="btn small" data-rap-cca-tout>${icon("check")} Tout passer en compte courant (${surs.length})</button>`);
  h += bloc("perso2", "À vérifier d'abord", "Un doute subsiste : un débit du même commerçant figure au relevé pour un autre montant, deux pièces se ressemblent, ou la pièce règle une facture d'un exercice clos. Ouvre la pièce avant de décider ; elles ne sont jamais passées en série.", doute);
  return choix + h;
}
function rapSectionSansPiece(R) {
  const ops = rapOpsSansPiece(R);
  if (!ops.length) return rapVide("Toutes les opérations par carte, prélèvement ou chèque ont une pièce.");
  const L = rapLimite("sanspiece", ops, 80);
  return `<div class="rap-bar"><span class="grow muted">Débits pour lesquels aucune pièce n'a été trouvée, ni sur le Drive ni dans les mails. Ouvre l'opération pour déposer la pièce, ou indiquer qu'aucune n'est nécessaire.</span></div>
    <div class="card tx-card"><table class="rap-table"><thead><tr><th>Date</th><th>Opération</th><th class="num">Montant</th><th></th></tr></thead><tbody>${L.rows.map((op) => `<tr><td class="tx-date">${esc(fmtDate(op.date))}</td><td class="rap-main"><div class="tx-label">${esc(bankOpLabel(op))}</div><div class="tx-sub">${esc(rapCompte(op))} · ${esc((op.detail || op.nature || "").slice(0, 80))}</div></td><td class="tx-amount neg">${euros(op.montant)}</td><td class="rap-act"><button class="btn ghost small" data-rap-voir-op="${esc(op.id)}">Ouvrir</button></td></tr>`).join("")}</tbody></table>${L.plus}</div>`;
}
function rapSectionAutres(R) {
  const ici = rapAutres(R, false), avant = rapAutres(R, true).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const bloc = (cle, titre, note, us, compte) => {
    if (!us.length) return "";
    const L = rapLimite(cle, us, 12);
    return `<div class="section-h">${titre} ${compte ? `<span class="pm-tag">${us.length}</span>` : `<span class="tx-sub">${us.length} pièce${us.length > 1 ? "s" : ""} · hors périmètre</span>`}</div><div class="muted rap-note">${note}</div><div class="card tx-card"><table class="rap-table"><tbody>${L.rows.map((u) => `<tr class="tx-row ${rapOpen === u.id ? "open" : ""}" data-rap-open="${esc(u.id)}"><td class="tx-date">${esc(u.date ? fmtDate(u.date) : "—")}</td><td class="rap-main">${rapPieceCell(R, u)}${u.statut === "tiers" || u.statut === "introuvable" ? `<div class="tx-sub">${esc(u.raison || "")}</div>` : ""}</td><td class="tx-amount">${rapTotalCell(u)}</td>
      <td class="rap-act">${u.statut === "ecarte" ? `<button class="btn ghost small" data-rap-retablir="${esc(u.id)}">Rétablir</button>` : ""}</td></tr>`).join("")}</tbody></table>${L.plus}</div>`;
  };
  const tri = (l) => l.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const blocs = RAP_AUTRES.map(([st, titre, note]) => bloc("a-" + st, titre, note, tri(ici.filter((u) => u.statut === st)), true)).join("");
  const bas = bloc("a-avant", "Avant le " + esc(fmtDate(rapDebut(R))), "Pièces datées d'avant le premier relevé lu : elles ne sont ni rapprochées ni comptées. Celles qui ont été payées depuis figurent, elles, dans les rapprochements.", avant, false);
  return (blocs + bas) || rapVide("Rien d'autre à signaler.");
}

function rapDrawerHtml(R) {
  const u = R.U[rapOpen]; if (!u) return "";
  const p = R.P[u.principal] || {}, fid = rapApercu && u.fichiers.indexOf(rapApercu) > -1 ? rapApercu : p.fileId, f = R.F[fid] || {};
  const q = (u.pieces || []).map((id) => R.P[id]).find((x) => x && x.fileId === fid) || Object.keys(R.P).map((k) => R.P[k]).find((x) => x.fileId === fid) || p;
  const ligne = (k, v) => (v == null || v === "" ? "" : `<tr><td class="muted">${k}</td><td>${v}</td></tr>`);
  const carte = [q.carte_type, q.carte4 ? "•• " + q.carte4 : ""].filter(Boolean).join(" ");
  const details = `<table class="rap-kv">${ligne("Nature", esc(RAP_NATURES[q.nature] || q.nature || ""))}${ligne("Émetteur", esc(q.emetteur || ""))}${ligne("Au nom de", esc(q.destinataire || ""))}${ligne("Numéro", esc(q.numero || ""))}${ligne("Objet", esc(q.objet || ""))}
    ${ligne("Date", q.date ? esc(fmtDate(q.date)) + (q.heure ? " à " + esc(q.heure) : "") : "")}${ligne("Total TTC", q.ttc != null ? esc(rapMontant(q.ttc, q.devise)) : "")}${ligne("Hors taxes", q.ht != null ? esc(rapMontant(q.ht, q.devise)) : "")}${ligne("TVA", q.tva != null ? esc(rapMontant(q.tva, q.devise)) : "")}
    ${ligne("Paiement", esc([{ carte: "Carte", especes: "Espèces", virement: "Virement", prelevement: "Prélèvement", cheque: "Chèque" }[q.paiement] || "", carte].filter(Boolean).join(" ")))}
    ${u.conversion ? ligne("Conversion", `${euros(u.conversion.eur)} au cours BCE de ${esc(String(u.conversion.taux))} ${esc(u.total.devise)} pour 1 €${u.conversion.dateTaux ? " du " + esc(fmtDate(u.conversion.dateTaux)) : ""}`) : ""}${u.debitEur != null ? ligne("Débit en euros", euros(u.debitEur) + " (cours de la banque)") : ""}
    ${ligne("Remarque", esc(q.remarque || ""))}</table>`;
  const pieces = u.fichiers.length > 1 ? `<div class="chip-row" style="margin:8px 0">${u.fichiers.map((id, i) => `<button class="chip ${id === fid ? "active" : ""}" data-rap-apercu="${esc(id)}">${esc(((R.F[id] || {}).nom || "Pièce " + (i + 1)).slice(0, 34))}</button>`).join("")}</div>` : "";
  let action = "";
  if (u.statut === "certain") action = `<div class="section-h">Opération bancaire</div><div class="tx-cand"><div class="grow">${rapOpCell(R, u.opId, u.opsPlus)}<div class="tx-sub">${esc(u.raison || "")}${u.groupe ? " (" + u.groupe.length + " pièces reliées ensemble)" : ""}${u.remplace ? " — la transaction porte aujourd'hui une autre pièce, qui ne lui correspond pas" : ""}</div></div></div><div class="inline" style="gap:8px;flex-wrap:wrap">${u.remplace ? `<button class="btn small" data-rap-remplacer="${esc(u.id)}">${icon("check")} Remplacer la pièce jointe</button>` : `<button class="btn small" data-rap-appliquer="${esc(u.id)}">${icon("check")} Appliquer</button>`}<button class="btn ghost small" data-rap-refuser="${esc(u.id)}">Ce n'est pas la bonne opération</button></div>`;
  else if (u.statut === "propose") action = `<div class="section-h">Opérations possibles</div>${(u.candidats || []).map((c) => `<div class="tx-cand"><div class="grow">${rapOpCell(R, c.opId)}<div class="tx-sub">${esc(c.raison || "")}</div></div><button class="btn small" data-rap-relier="${esc(u.id)}|${esc(c.opId)}">Relier</button></div>`).join("")}`;
  else if (u.statut === "cca") action = `<div class="section-h">${u.sur ? "Payée personnellement" : "À vérifier avant le compte courant"}</div><div class="muted" style="font-size:13px;margin-bottom:8px">${esc(u.raison || "")}</div>${u.voisine && R.O[u.voisine] ? `<div class="tx-cand"><div class="grow">${rapOpCell(R, u.voisine)}</div><button class="btn ghost small" data-rap-voir-op="${esc(u.voisine)}">Ouvrir</button></div><div class="inline" style="gap:8px;margin:0 0 10px"><button class="btn ghost small" data-rap-pas-voisine="${esc(u.id)}">Ce n'est pas le même achat</button></div>` : ""}<div class="inline" style="gap:8px;flex-wrap:wrap"><button class="btn small" data-rap-cca="${esc(u.id)}">Passer en compte courant d'associé${u.eur != null ? " · " + euros(u.eur) : ""}</button><button class="btn ghost small" data-rap-perso="${esc(u.id)}">Dépense personnelle</button></div>`;
  else if (u.statut === "deja") action = `<div class="section-h">Opération bancaire</div><div class="tx-cand"><div class="grow">${rapOpCell(R, u.opId)}</div><button class="btn ghost small" data-rap-voir-op="${esc(u.opId)}">Ouvrir</button></div><div class="muted" style="font-size:13px">${esc(u.raison || "")}. Si c'est le même achat, confirme-le dans l'onglet Doublons.</div><div class="inline" style="gap:8px;margin-top:8px"><button class="btn ghost small" data-rap-refuser="${esc(u.id)}">C'est un autre paiement</button></div>`;
  else if (u.statut === "relie") action = `<div class="section-h">Opération bancaire</div>${u.opId ? `<div class="tx-cand"><div class="grow">${rapOpCell(R, u.opId)}</div><button class="btn ghost small" data-rap-voir-op="${esc(u.opId)}">Ouvrir</button></div>` : ""}<div class="muted" style="font-size:13px">${esc(u.raison || "Déjà reliée à une écriture.")}</div>`;
  else action = `<div class="muted" style="font-size:13px;margin-top:10px">${esc(u.raison || "")}</div>`;
  return `<div class="tx-overlay" data-rap-close></div><aside class="tx-drawer"><div class="tx-drawer-head"><div class="grow"><div class="tx-drawer-title">${esc(p.emetteur || f.nom || "Pièce")}</div><div class="muted" style="font-size:13px">${esc(f.nom || "")}${f.dossier ? " · " + esc(f.dossier) : ""}</div></div><div class="tx-amount big">${u.total ? esc(rapMontant(u.total.montant, u.total.devise)) : ""}</div><button class="btn ghost small" data-rap-close>${icon("x")}</button></div>
    <div class="tx-drawer-body">${pieces}${fid ? apercuHtml(fid, { hauteur: "44vh", lien: !f.url }) : ""}
      <div class="inline" style="gap:8px;margin:8px 0">${f.url ? `<a class="btn ghost small" href="${esc(f.url)}" target="_blank" rel="noopener">${icon("external")} Ouvrir dans Drive</a>` : ""}</div>${action}<div class="section-h">Lecture de la pièce</div>${details}</div></aside>`;
}

function financeRapprochement() {
  if (!banqueStore && !banqueLoading && !banqueError) setTimeout(loadBanque, 0);
  if (!banqueStore) return `<div class="card"><div style="font-weight:600">Rapprochement bancaire</div><div class="muted" style="font-size:13px;margin-top:4px">${banqueLoading ? "Lecture du Drive en cours…" : banqueError ? "Erreur : " + esc(banqueError) : "Connecte Google Drive pour lire les relevés et les justificatifs."}</div></div>`;
  const R = rapCalcul();
  if (!R) return `<div class="card"><div style="font-weight:600">La lecture des justificatifs n'est pas encore arrivée</div><div class="muted" style="font-size:13px;margin-top:4px">Le rapprochement s'appuie sur la lecture vérifiée de chaque pièce (émetteur, date, montant, devise, carte). Le script « Operations01 banque » la recopie depuis le Drive à son prochain passage, dans l'heure. En attendant, l'onglet Transactions fonctionne comme avant.</div><div style="margin-top:10px"><button class="btn ghost small" data-banque-refresh ${banqueLoading ? "disabled" : ""}>${icon("refresh")} Actualiser</button></div></div>`;
  if (R.erreur || !R.res) return `<div class="card"><div style="font-weight:600">Le rapprochement n'a pas pu être calculé</div><div class="muted" style="font-size:13px;margin-top:4px">${esc(R.erreur || "erreur inconnue")}</div></div>`;
  const res = R.res, n = res.nombres || {};
  const nbCertains = rapCertains(R).length, nbDoublons = rapDoublons(R).filter((g) => !g.avant).length + rapDoutes(R).filter((x) => !x.avant).length + rapDoubles(R).length, nbPerso = (n.cca || 0) + rapVirementsAssocie(R).length, nbSans = rapOpsSansPiece(R).length;
  const nbAutres = rapAutres(R, false).length;
  const tabs = [["valider", "À valider", nbCertains], ["confirmer", "À confirmer", (n.propose || 0) + rapLiens(R).length], ["doublons", "Doublons", nbDoublons], ["perso", "Payées personnellement", nbPerso], ["sanspiece", "Opérations sans pièce", nbSans], ["autres", "Autres pièces", nbAutres]]
    .map(([id, lbl, k]) => `<button class="chip ${rapTab === id ? "active" : ""}" data-rap-tab="${id}">${lbl} <span class="pm-tag">${k}</span></button>`).join("");
  const q = banqueStore.qualifs, lues = (f) => q[f.fileId] || (f.mail && f.mail.corps && q["mail:" + f.mail.mail]);
  const nonLues = banqueFactures().filter((f) => !f.client && !lues(f)).length;
  const deposes = new Set(banqueFactures().filter((f) => f.mail && f.mail.corps).map((f) => f.mail.mail));
  const mailsAttendus = Object.keys(q).filter((k) => k.indexOf("mail:") === 0 && q[k].justificatif && q[k].depot !== false && !deposes.has(k.slice(5))).length;
  const parBanque = {}; banqueReleves().forEach((r) => { if (!r.banque || !r.du || !r.au || r.csv) return; const x = (parBanque[r.banque] = parBanque[r.banque] || { du: r.du, au: r.au }); if (r.du < x.du) x.du = r.du; if (r.au > x.au) x.au = r.au; });
  const couv = Object.keys(parBanque).map((b) => `${esc(rapBanque(b))} : du ${esc(fmtDate(parBanque[b].du))} au ${esc(fmtDate(parBanque[b].au))}`).join(" · ");
  const head = `<div class="card rap-head"><div class="rap-kpis">
      <div><div class="rap-kpi-n">${n.relie || 0}</div><div class="rap-kpi-l">pièces déjà reliées</div></div>
      <div><div class="rap-kpi-n" style="color:var(--primary)">${nbCertains}</div><div class="rap-kpi-l">rapprochements certains à valider</div></div>
      <div><div class="rap-kpi-n">${nbDoublons}</div><div class="rap-kpi-l">doublons à traiter</div></div>
      <div><div class="rap-kpi-n">${n.cca || 0}</div><div class="rap-kpi-l">dépenses payées personnellement</div></div></div>
    ${(res.trous || []).length ? `<div class="rap-manque">${res.trous.map((t) => `Relevé ${esc(rapBanque(t.banque))} manquant du ${esc(fmtDate(t.du))} au ${esc(fmtDate(t.au))}`).join(" · ")} — les pièces de cette période attendent ce relevé : sans lui, rien ne dit qu'elles n'y sont pas débitées.</div>` : ""}
    <div class="tx-sub" style="margin-top:10px">Relevés lus — ${couv || "aucun"}${banqueStore.qualifsLe ? ` · Pièces lues le ${esc(fmtDate(banqueStore.qualifsLe))}` : ""}${nonLues ? ` · ${nonLues} pièce${nonLues > 1 ? "s" : ""} récente${nonLues > 1 ? "s" : ""} pas encore lue${nonLues > 1 ? "s" : ""}` : ""}${mailsAttendus ? ` · ${mailsAttendus} reçu${mailsAttendus > 1 ? "s" : ""} de mail en cours de dépôt sur le Drive` : ""}</div></div>`;
  let body = "";
  if (rapTab === "valider") body = rapSectionValider(R);
  else if (rapTab === "confirmer") body = rapSectionConfirmer(R);
  else if (rapTab === "doublons") body = rapSectionDoublons(R);
  else if (rapTab === "perso") body = rapSectionPerso(R);
  else if (rapTab === "sanspiece") body = rapSectionSansPiece(R);
  else body = rapSectionAutres(R);
  return `${head}<div class="chip-row" style="margin:12px 0 10px">${tabs}<span class="grow"></span><button class="btn ghost small" data-banque-refresh ${banqueLoading ? "disabled" : ""}>${icon("refresh")} Actualiser</button></div>${body}${rapOpen ? rapDrawerHtml(R) : ""}`;
}

// ---------------------------------------------------------------- branchement des boutons
function wireRapprochement(c) {
  if (!c.querySelector("[data-rap-tab]")) return;
  const R = rapCalcul(); if (!R || !R.res) return;
  const on = (sel, fn) => c.querySelectorAll(sel).forEach((b) => (b.onclick = (ev) => fn(b, ev)));
  on("[data-rap-tab]", (b) => { rapTab = b.dataset.rapTab; rapOpen = null; rapApercu = null; render(); });
  on("[data-rap-tout]", (b) => { rapTout[b.dataset.rapTout] = true; render(); });
  on("[data-rap-open]", (b, ev) => { if (ev.target.closest("button, a, select")) return; rapOpen = rapOpen === b.dataset.rapOpen ? null : b.dataset.rapOpen; rapApercu = null; render(); });
  on("[data-rap-close]", () => { rapOpen = null; rapApercu = null; render(); });
  on("[data-rap-apercu]", (b) => { rapApercu = b.dataset.rapApercu; render(); });
  on("[data-rap-appliquer]", (b) => { const u = R.U[b.dataset.rapAppliquer]; if (u && rapAppliquer(R, u)) { save(); rapOpen = null; toast("Rapprochement appliqué ✓"); } else toast("Rapprochement impossible : ouvre l'opération dans Transactions"); render(); });
  on("[data-rap-appliquer-tout]", () => {
    const us = rapCertains(R); if (!us.length) return;
    if (!confirm(`Appliquer les ${us.length} rapprochements certains ?\n\nChaque opération reçoit sa pièce ; les opérations pas encore importées deviennent des écritures.`)) return;
    let ok = 0, ko = 0; for (const u of us) { if (rapAppliquer(R, u)) ok++; else { ko++; if (!ok) break; } }
    save(); toast(ok + " rapprochement" + (ok > 1 ? "s appliqués" : " appliqué") + " ✓" + (ko ? " · " + ko + " à reprendre" : "")); render();
  });
  on("[data-rap-remplacer]", (b) => { const u = R.U[b.dataset.rapRemplacer]; if (u && rapAppliquer(R, u, null, true)) { save(); rapOpen = null; toast("Pièce remplacée ✓"); } else toast("Remplacement impossible : ouvre l'opération dans Transactions"); render(); });
  on("[data-rap-lien-ok]", (b) => { rapDec()["lk:" + b.dataset.rapLienOk] = 1; save(); render(); });
  on("[data-rap-fusionner]", (b) => { const [e, o] = b.dataset.rapFusionner.split("|"); if (rapFusionner(R, e, o)) { save(); toast("Écritures fusionnées ✓"); } else toast("Fusion impossible : ouvre l'écriture dans Finances"); render(); });
  on("[data-rap-fusionner-tout]", () => {
    const l = rapDoubles(R).filter((d) => d.sur); if (!l.length) return;
    if (!confirm(`Fusionner ${l.length} écriture${l.length > 1 ? "s" : ""} saisie${l.length > 1 ? "s" : ""} à la main avec leur opération bancaire ?\n\nTon écriture est gardée (titre, TVA, pièce) ; l'écriture importée en double disparaît.`)) return;
    let ok = 0; l.forEach((d) => { if (rapFusionner(R, d.ecriture, d.opId)) ok++; });
    save(); toast(ok + " écriture" + (ok > 1 ? "s fusionnées" : " fusionnée") + " ✓"); render();
  });
  on("[data-rap-pasdouble]", (b) => { rapDec()["ed:" + b.dataset.rapPasdouble] = 1; save(); render(); });
  on("[data-rap-refuser]", (b) => { const u = R.U[b.dataset.rapRefuser]; if (!u) return; rapRefuserLien(u, [u.opId].concat(u.opsPlus || [])); save(); rapOpen = null; render(); });
  on("[data-rap-relier]", (b) => { const [uid_, opId] = b.dataset.rapRelier.split("|"); const u = R.U[uid_]; if (u && rapAppliquer(R, u, opId)) { save(); rapOpen = null; toast("Rapprochement appliqué ✓"); } else toast("Cette opération porte déjà un autre justificatif"); render(); });
  on("[data-rap-aucune]", (b) => { const u = R.U[b.dataset.rapAucune]; if (!u) return; rapRefuserLien(u, (u.candidats || []).map((x) => x.opId)); save(); render(); });
  on("[data-rap-doute-oui]", (b) => { const g = (R.res.doutes || [])[+b.dataset.rapDouteOui]; if (!g) return; g.paires.forEach((k) => (rapDec()["od:" + k] = 1)); save(); render(); });
  on("[data-rap-doute-non]", (b) => { const g = (R.res.doutes || [])[+b.dataset.rapDouteNon]; if (!g) return; g.paires.forEach((k) => (rapDec()["nd:" + k] = 1)); save(); render(); });
  const gs = rapDoublons(R);
  on("[data-rap-ranger]", (b) => { const g = gs[+b.dataset.rapRanger]; if (!g) return; g.autres.forEach((id) => (rapDec()["rg:" + id] = "doublon")); save(); rapEnvoyerRangement(); toast("Rangement demandé ✓"); render(); });
  on("[data-rap-ranger-tout]", (b) => {
    const l = gs.filter((g) => !!g.avant === (b.dataset.rapRangerTout === "avant")), n = l.reduce((a, g) => a + g.autres.length, 0); if (!n) return;
    if (!confirm(`Ranger ${n} copie${n > 1 ? "s" : ""} dans « Justificatifs / Doublons » ?\n\nUn exemplaire de chaque pièce reste à sa place. Rien n'est supprimé, et chaque fichier peut être remis.`)) return;
    l.forEach((g) => g.autres.forEach((id) => (rapDec()["rg:" + id] = "doublon"))); save(); rapEnvoyerRangement(); toast(n + " fichier" + (n > 1 ? "s" : "") + " à ranger ✓"); render();
  });
  on("[data-rap-pasdoublon]", (b) => { const g = gs[+b.dataset.rapPasdoublon]; if (!g) return; const ids = [g.garder].concat(g.autres); for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) rapDec()["nd:" + rapPaire(ids[i], ids[j])] = 1; save(); render(); });
  on("[data-rap-comparer]", (b) => { b.dataset.rapComparer.split("|").forEach((id) => { const f = R.F[id]; if (f && f.url) window.open(f.url, "_blank", "noopener"); }); });
  on("[data-rap-remettre]", (b) => { rapDec()["rg:" + b.dataset.rapRemettre] = "remettre"; save(); rapEnvoyerRangement(); toast("Remise en place demandée ✓"); render(); });
  on("[data-rap-renvoyer]", () => { rapEnvoyerRangement(); render(); });
  const sa = c.querySelector("[data-rap-assoc]"); if (sa) sa.onchange = () => { rapAssoc = sa.value; render(); };
  const ss = c.querySelector("[data-rap-soc]"); if (ss) ss.onchange = () => { rapSoc = ss.value; render(); };
  on("[data-rap-cca]", (b) => { const u = R.U[b.dataset.rapCca]; const v = u && rapCreerCca(R, u); if (v) { save(); rapOpen = null; toast("Écriture créée en compte courant d'associé ✓"); } render(); });
  on("[data-rap-cca-tout]", () => {
    const us = rapUnites(R, "cca").filter((u) => u.sur && u.eur != null); if (!us.length) return;
    const asso = rapAssocie();
    if (!asso) { toast("Choisis d'abord l'associé qui a payé"); return; }
    if (!rapSociete()) { toast("Choisis d'abord la société concernée"); return; }
    const total = us.reduce((a, u) => a + (u.avoir ? -1 : 1) * u.eur, 0);
    if (!confirm(`Passer ${us.length} dépense${us.length > 1 ? "s" : ""} en compte courant d'associé, pour ${euros(total)} ?\n\nUne écriture « payée par l'associé » est créée pour chacune, au nom de ${contactName(asso)}. Écarte d'abord, avec « Personnel », celles qui ne sont pas des dépenses de la société.`)) return;
    let ok = 0; us.forEach((u) => { if (rapCreerCca(R, u)) ok++; });
    save(); rapOpen = null; toast(ok + " écriture" + (ok > 1 ? "s créées" : " créée") + " en compte courant d'associé ✓" + (ok < us.length ? " · " + (us.length - ok) + " à reprendre" : "")); render();
  });
  on("[data-rap-pas-voisine]", (b) => { const u = R.U[b.dataset.rapPasVoisine]; if (!u || !u.voisine) return; rapRefuserLien(u, [u.voisine]); save(); render(); });
  on("[data-rap-perso]", (b) => { const u = R.U[b.dataset.rapPerso], p = u && R.P[u.principal]; if (!p) return; rapDec()["cca:" + p.id] = "non"; save(); rapOpen = null; render(); });
  on("[data-rap-retablir]", (b) => { const u = R.U[b.dataset.rapRetablir], p = u && R.P[u.principal]; if (!p) return; const dec = rapDec(); [p.id].concat(u.pieces || []).forEach((id) => delete dec["cca:" + id]); save(); render(); });
  on("[data-rap-vir-oui]", (b) => {
    const op = R.O[b.dataset.rapVirOui], asso = rapAssocie(); if (!op) return;
    if (!asso) { toast("Choisis d'abord l'associé"); return; }
    const cid = bankCompanyFor(op._compte, op._titulaire) || rapSociete();
    state.ccaMovements.push({ id: uid(), date: op.date, associateId: asso.id, companyId: cid || null, kind: op.montant < 0 ? "remboursement" : "apport", amount: Math.abs(op.montant), notes: (op.montant < 0 ? "Virement à l'associé" : "Virement de l'associé") + " — " + rapCompte(op) + (rapMotif(op) ? " — " + rapMotif(op) : ""), bankOpId: op.id });
    save(); toast("Mouvement ajouté au compte courant ✓"); render();
  });
  on("[data-rap-vir-non]", (b) => { rapDec()["va:" + b.dataset.rapVirNon] = "non"; save(); render(); });
  on("[data-rap-voir-op]", (b) => { financeTab = "transactions"; txFilter.statut = "tous"; txFilter.compte = ""; txFilter.mois = ""; txFilter.q = ""; txFilter.sens = ""; txOpen = b.dataset.rapVoirOp; rapOpen = null; render(); });
}
