/* Prévisionnel (v199) : le compte de résultat et la trésorerie prévus pour un exercice, à côté du réel.
 *
 * Le prévu vient d'un prévisionnel reçu par lien (correctionsLire) et gardé dans les données de l'utilisateur
 * (state.previsionnels, un par exercice) : ce fichier ne contient aucun montant. Le réel n'est jamais saisi ici :
 *   - résultat   : les mêmes lignes que l'onglet « Compte de résultat » (cdrLinesIn), par catégorie, HT ;
 *   - trésorerie : la somme des soldes de fin de mois imprimés sur les relevés de tous les comptes. Un mois n'est connu
 *                  que si chaque compte a son relevé ; sinon il reste vide, jamais estimé.
 * Un écart n'est montré que sur des mois terminés : comparer un mois en cours à un mois entier tromperait.
 *
 * Fiche : { id: "pv-AAAA", year, ref, etabli, ca (HT, an), tva (%), delai (mois), depart (solde au 1er janvier), creditTva,
 *   init: { ca, delai, depart }, lignes: [{ cat, nom, groupe, tva (%), m: [12 montants HT], an (total modifié, facultatif),
 *             part (% du chiffre d'affaires du mois, en plus de m ; facultatif), partMod (part modifiée) }],
 *   capital: [12], hors: { nom, m: [12] }, creances: [{ nom, mois, ttc }], recettes: [idem], dettes: [{ nom, mois, ttc, tva }],
 *   fiscal: { reint, deficits, t1, plafond, t2, credit } }.
 * Groupes : « pret » (intérêts, assurance : sans TVA), « nc » (dotation : jamais décaissée), les autres sont payés dans le mois.
 */
"use strict";

let pvVue = { year: 0, periode: "" };   // periode : "" (défaut), "an", "cumul" ou "1" à "12"
const pvOuverts = {};                   // lignes dépliées
const PV_COL = { prevu: "#0f8fa3", reel: "#d9772b" };
const PV_GROUPES = { maj: "Management fees", locaux: "Locaux, énergie, télécoms", depl: "Déplacements", fonct: "Fonctionnement", impots: "Impôts et taxes" };
const pvSomme = (a) => a.reduce((t, x) => t + x, 0);
const pvE = (x) => { const n = Math.round(x || 0); return (n < 0 ? "−" : "") + Math.abs(n).toLocaleString("fr-FR") + " €"; };
const pvSigne = (x) => { const n = Math.round(x || 0); return (n > 0 ? "+" : "") + pvE(n); };
const pvFiches = () => (state.previsionnels || []).filter((p) => p && p.year && Array.isArray(p.lignes)).sort((a, b) => b.year - a.year);

// ---------------------------------------------------------------- lecture d'un prévisionnel reçu
// Mois : un nombre (le même chaque mois), une liste de 12, ou { mois: montant }.
function pvMois(x) {
  const n = (v) => (Number.isFinite(v) && Math.abs(v) < 1e8 ? v : 0);
  if (Number.isFinite(x)) return Array(12).fill(n(x));
  if (Array.isArray(x)) return Array.from({ length: 12 }, (_, i) => n(x[i]));
  return Array.from({ length: 12 }, (_, i) => n(x && typeof x === "object" ? x[String(i + 1)] : 0));
}
function pvLire(j) {
  if (!j || typeof j !== "object" || !Number.isInteger(j.y) || j.y < 2020 || j.y > 2100 || !Array.isArray(j.l) || !Array.isArray(j.ca)) return null;
  const str = (x) => (typeof x === "string" ? x.trim().slice(0, 120) : ""), num = (x) => (Number.isFinite(x) && Math.abs(x) < 1e8 ? x : 0);
  const liste = (x) => (Array.isArray(x) ? x.filter(Array.isArray).slice(0, 200) : []), taux = (x) => Math.min(100, Math.max(0, num(x)));
  const mois = (x) => (Number.isInteger(x) && x >= 1 && x <= 12 ? x : 0);
  const lignes = liste(j.l).filter((l) => str(l[0])).map((l) => Object.assign({ cat: str(l[0]), nom: str(l[1]) || str(l[0]), groupe: str(l[2]) || "fonct", tva: taux(l[3]), m: pvMois(l[4]) }, taux(l[5]) ? { part: taux(l[5]) } : {}));
  if (!lignes.length) return null;
  const flux = (x) => liste(x).filter((r) => mois(r[1])).map((r) => ({ nom: str(r[0]) || "Autre", mois: r[1], ttc: num(r[2]), tva: taux(r[3]) }));
  const h = Array.isArray(j.h) ? j.h : [], t = Array.isArray(j.t) ? j.t : [], i = Array.isArray(j.i) ? j.i : [];
  const ca = num(j.ca[0]), delai = Math.min(12, Math.max(0, Math.round(num(j.ca[3])))), depart = num(t[0]);
  return { id: "pv-" + j.y, year: j.y, ref: str(j.ref), etabli: str(j.e), ca, tva: taux(j.ca[2]), delai, depart, creditTva: num(t[1]), init: { ca, delai, depart }, lignes, capital: pvMois(j.k),
    hors: { nom: str(h[0]) || "Amortissements hors app", m: pvMois(h[2]) }, creances: flux(j.a), recettes: flux(j.r), dettes: flux(j.d),
    fiscal: { reint: num(i[0]), deficits: num(i[1]), t1: taux(i[2]), plafond: num(i[3]), t2: taux(i[4]), credit: num(i[5]) } };
}
// Rangement dans les données : une fiche par exercice, la nouvelle remplace l'ancienne.
function pvEnregistrer(p) { state.previsionnels = (state.previsionnels || []).filter((x) => x.id !== p.id).concat([p]); }

// ---------------------------------------------------------------- calcul du prévu
// Montants mensuels d'une ligne ; un total annuel modifié répartit la différence au prorata des mois.
// Une part du chiffre d'affaires (commission) suit les ventes facturées dans le mois.
const pvPart = (l) => (l.partMod != null ? l.partMod : l.part || 0);
function pvLigneMois(l, ca) { const part = pvPart(l) / 100 * (ca || 0) / 12; return part ? pvFixe(l).map((x) => x + part) : pvFixe(l); }
function pvFixe(l) {
  const base = pvSomme(l.m); if (l.an == null || Math.abs(l.an - base) < 0.005) return l.m;
  return Math.abs(base) >= 0.005 ? l.m.map((x) => x * l.an / base) : Array(12).fill(l.an / 12);
}
function pvCalcul(p) {
  const M = [...Array(12).keys()], L = p.lignes.map((l) => Object.assign({}, l, { v: pvLigneMois(l, p.ca) })), cats = {};
  L.forEach((l) => { const c = cats[l.cat] = cats[l.cat] || Array(12).fill(0); l.v.forEach((x, i) => { c[i] += x; }); });
  const suivies = M.map((i) => pvSomme(L.map((l) => l.v[i]))), charges = M.map((i) => suivies[i] + p.hors.m[i]), ca = Array(12).fill(p.ca / 12);
  const avant = p.ca - pvSomme(charges), base = avant + p.fiscal.reint - p.fiscal.deficits;
  const is = Math.min(p.fiscal.plafond, Math.max(0, base)) * p.fiscal.t1 / 100 + Math.max(0, base - p.fiscal.plafond) * p.fiscal.t2 / 100;
  // Trésorerie, TTC : les ventes sont encaissées après le délai ; la TVA (sur les encaissements) est versée le mois suivant,
  // un crédit de TVA s'impute sur les mois qui suivent.
  const t = p.tva / 100, tr = []; let solde = p.depart, credit = p.creditTva, du = 0;
  M.forEach((i) => {
    const au = (l) => l.filter((x) => x.mois === i + 1).map((x) => [x.nom, x.ttc]);
    const ventes = i >= p.delai ? ca[i - p.delai] * (1 + t) : 0, creances = au(p.creances), dettes = au(p.dettes);
    const enc = creances.concat(ventes ? [["Ventes " + p.year, ventes]] : [], au(p.recettes));
    const dec = Object.keys(PV_GROUPES).map((g) => [PV_GROUPES[g], pvSomme(L.filter((l) => l.groupe === g || (g === "fonct" && !PV_GROUPES[l.groupe] && l.groupe !== "pret" && l.groupe !== "nc")).map((l) => l.v[i] * (1 + l.tva / 100)))])
      .concat([["Prêts (capital, intérêts, assurance)", p.capital[i] + pvSomme(L.filter((l) => l.groupe === "pret").map((l) => l.v[i]))]], dettes, [["TVA versée", du]]).filter((x) => Math.abs(x[1]) >= 0.005);
    const tvaEnc = (ventes + pvSomme(creances.map((x) => x[1]))) * t / (1 + t);
    const tvaDed = pvSomme(L.filter((l) => l.groupe !== "nc" && l.groupe !== "pret").map((l) => l.v[i] * l.tva / 100)) + pvSomme(p.dettes.filter((x) => x.mois === i + 1).map((x) => x.ttc * x.tva / (100 + x.tva)));
    const e = pvSomme(enc.map((x) => x[1])), d = pvSomme(dec.map((x) => x[1])), net = tvaEnc - tvaDed - credit;
    solde += e - d; du = Math.max(0, net); credit = Math.max(0, -net);
    tr.push({ enc, dec, entrees: e, sorties: d, solde });
  });
  return { L, cats, ca, suivies, charges, avant, is, net: avant - is + p.fiscal.credit, tr, plusBas: Math.min(...tr.map((x) => x.solde)) };
}

// Chiffre d'affaires qui donne un résultat net de 1 €, au centime supérieur, toutes les autres hypothèses gardées. Le
// résultat net croît avec les ventes tant que les parts qui en dépendent restent sous 100 % ; sinon : null.
function pvEquilibre(p) {
  const net = (ca) => pvCalcul(Object.assign({}, p, { ca })).net; let a = 0, z = 1e7; if (net(a) >= 1 || net(z) < 1) return null;
  for (let i = 0; i < 60; i++) { const k = (a + z) / 2; if (net(k) >= 1) z = k; else a = k; }
  return Math.ceil(z * 100 - 1e-4) / 100;
}

// ---------------------------------------------------------------- réel
// Mois terminés d'un exercice : 0 s'il n'a pas commencé, 12 s'il est clos.
function pvMoisFinis(y) { const d = new Date(), c = d.getFullYear(); return y < c ? 12 : y > c ? 0 : d.getMonth(); }
// Soldes de fin de mois, tous comptes ensemble. Le relevé d'un mois se termine le dernier jour ouvré (4 jours de marge).
function pvTresoReelle(y) {
  const R = banqueReleves().filter((r) => r.compte && r.du && r.au && Number.isFinite(r.soldeFin)), comptes = [...new Set(R.map((r) => r.compte))];
  const internes = new Set(cdrCalcul().postes.filter((p) => p.cle === CAT_INTERNE && p.v.bankOpId).map((p) => p.v.bankOpId));
  return Array.from({ length: 12 }, (_, i) => {
    const fin = new Date(Date.UTC(y, i + 1, 0)), iso = (d) => d.toISOString().slice(0, 10), decale = (n) => iso(new Date(fin.getTime() + n * 86400000)), der = iso(fin);
    // Un compte sans relevé depuis plus de trois mois (clôturé, ou pas encore ouvert) n'est pas attendu.
    const actifs = comptes.filter((c) => R.some((r) => r.compte === c && r.au >= decale(-100) && r.du <= der)); if (!actifs.length) return null;
    const derniers = actifs.map((c) => R.filter((r) => r.compte === c && r.au <= der && r.au >= decale(-4)).sort((a, b) => a.au.localeCompare(b.au)).pop());
    if (derniers.some((r) => !r)) return null;
    const vus = new Set(), ops = []; R.filter((r) => r.au.slice(0, 7) === der.slice(0, 7)).forEach((r) => (r.ops || []).forEach((o) => { if (!vus.has(o.id) && !internes.has(o.id)) { vus.add(o.id); ops.push(Number(o.montant) || 0); } }));
    return { solde: pvSomme(derniers.map((r) => r.soldeFin)), entrees: pvSomme(ops.filter((x) => x > 0)), sorties: -pvSomme(ops.filter((x) => x < 0)) };
  });
}
// Réel d'un mois : les lignes du compte de résultat ; une dotation aux amortissements n'est réelle qu'une fois son mois venu.
function pvReel(nature, y, m) { const d = new Date(), venu = y * 12 + m <= d.getFullYear() * 12 + d.getMonth() + 1; return cdrLinesIn(nature, y, m).filter((l) => venu || l[0] !== DOTATIONS); }
const pvReelMap = (nature, y, mois) => { const o = {}; mois.forEach((m) => pvReel(nature, y, m).forEach((l) => { o[l[0]] = (o[l[0]] || 0) + l[1]; })); return o; };
const pvTotal = (o) => cdrArrondi(pvSomme(Object.keys(o).map((k) => o[k])));

// ---------------------------------------------------------------- affichage
function pvLegende(l) { return `<div class="pl-legend">${l.map(([c, n, cls]) => `<span><i class="${cls || ""}" style="background:${c}"></i>${n}</span>`).join("")}</div>`; }
// Largeur du dessin : celle de l'écran, pour que les textes gardent leur taille sur téléphone.
const pvLargeur = () => Math.round(Math.min(1120, Math.max(320, window.innerWidth - (window.innerWidth <= 760 ? 44 : 190))));
function pvAxe(min, max, Y, W, pad) {
  const brut = (max - min) / 4 || 1, p10 = Math.pow(10, Math.floor(Math.log10(brut))), pas = [1, 2, 2.5, 5, 10].map((k) => k * p10).find((k) => k >= brut), v = [];
  for (let x = Math.ceil(min / pas) * pas; x <= max + 1e-6; x += pas) v.push(Math.abs(x) < 1e-6 ? 0 : x);
  return v.map((x) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(x).toFixed(1)}" y2="${Y(x).toFixed(1)}" stroke="${x === 0 ? "var(--muted)" : "var(--line)"}"/><text x="${pad.l - 6}" y="${(Y(x) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--muted)">${x === 0 ? "0" : (Math.round(x / 100) / 10).toLocaleString("fr-FR") + " k€"}</text>`).join("");
}
// Trésorerie : le réel de l'an passé, le prévu de l'exercice, et le réel qui vient se poser dessus.
function pvGrapheTreso(p, C, avant, reel) {
  const W = pvLargeur(), petit = W < 560, H = petit ? 210 : 260, pad = { l: petit ? 44 : 58, r: petit ? 4 : 16, t: 14, b: 40 }, y = p.year;
  const R = avant.concat(reel).map((x, i) => (x ? { i, v: x.solde } : null)).filter(Boolean), P = [{ i: 11, v: p.depart }].concat(C.tr.map((x, i) => ({ i: 12 + i, v: x.solde })));
  const i0 = R.length ? Math.min(R[0].i, 11) : 11, vs = R.concat(P).map((x) => x.v), max = Math.max(1, ...vs) * 1.06, min = Math.min(0, ...vs) * 1.1;
  const X = (i) => pad.l + 8 + (i - i0) / (23 - i0) * (W - pad.l - pad.r - 16), Y = (v) => pad.t + (max - v) / (max - min) * (H - pad.t - pad.b);
  // Un mois sans relevé coupe la ligne du réel : rien n'est supposé entre les deux.
  const trait = (S) => S.map((q, k) => `${k && S[k - 1].i === q.i - 1 ? "L" : "M"}${X(q.i).toFixed(1)} ${Y(q.v).toFixed(1)}`).join("");
  const nomMois = (i) => `${MOIS_LONG_FR[i % 12]} ${i < 12 ? y - 1 : y}`, lw = (W - pad.l - pad.r) / (24 - i0);
  const points = (S, c, n) => S.map((q) => `<circle cx="${X(q.i).toFixed(1)}" cy="${Y(q.v).toFixed(1)}" r="${petit ? 2.5 : 4}" fill="${c}" stroke="var(--card)" stroke-width="${petit ? 0.5 : 1.5}"><title>${n}, fin ${nomMois(q.i)} : ${pvE(q.v)}</title></circle>`).join("");
  const ticks = Array.from({ length: 24 - i0 }, (_, k) => i0 + k).map((i) => `<text x="${X(i).toFixed(1)}" y="${H - 22}" text-anchor="middle" font-size="10" fill="var(--muted)">${"JFMAMJJASOND"[i % 12]}</text>`).join("");
  const an = (deb, fin, t) => `<text x="${((X(deb) + X(fin)) / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="11" font-weight="600" fill="var(--muted)">${t}</text>`;
  return `<div class="pl-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Trésorerie de fin de mois, prévue et réelle">${pvAxe(min, max, Y, W, pad)}
    <line x1="${((X(11) + X(12)) / 2).toFixed(1)}" x2="${((X(11) + X(12)) / 2).toFixed(1)}" y1="${pad.t}" y2="${H - pad.b}" stroke="var(--line)"/>
    <path d="${trait(P)}" fill="none" stroke="${PV_COL.prevu}" stroke-width="2" stroke-dasharray="6 4"/><path d="${trait(R)}" fill="none" stroke="${PV_COL.reel}" stroke-width="2"/>
    ${points(P, PV_COL.prevu, "Prévu")}${points(R, PV_COL.reel, "Réel")}${ticks}${i0 < 11 ? an(i0, 11, y - 1) : ""}${an(12, 23, y)}
    ${Array.from({ length: 12 }, (_, i) => `<rect x="${(X(12 + i) - lw / 2).toFixed(1)}" y="${pad.t}" width="${lw.toFixed(1)}" height="${H - pad.t}" fill="transparent" class="pv-zone" data-pv-tmois="${i + 1}"><title>${nomMois(12 + i)} : prévu ${pvE(C.tr[i].solde)}${reel[i] ? `, réel ${pvE(reel[i].solde)}` : ""}</title></rect>`).join("")}
  </svg>${pvLegende([[PV_COL.reel, "Réel (soldes des relevés)"], [PV_COL.prevu, "Prévu", "tirets"]])}</div>`;
}
// Charges par mois : prévu et réel de l'exercice (celui de l'an passé tant que l'exercice n'a rien).
function pvGrapheCharges(p, C, ref) {
  const W = pvLargeur(), petit = W < 560, H = petit ? 190 : 230, pad = { l: petit ? 44 : 58, r: petit ? 4 : 16, t: 12, b: 24 }, R = Array.from({ length: 12 }, (_, i) => sumLines(pvReel("charge", ref, i + 1)));
  const max = Math.max(1, ...C.suivies, ...R) * 1.05, min = Math.min(0, ...C.suivies, ...R), Y = (v) => pad.t + (max - v) / (max - min) * (H - pad.t - pad.b), cw = (W - pad.l - pad.r) / 12, bw = Math.min(18, cw * 0.34);
  const barre = (v, x, c, n) => (Math.abs(v) >= 0.5 ? `<rect x="${x.toFixed(1)}" y="${Math.min(Y(v), Y(0)).toFixed(1)}" width="${bw}" height="${Math.max(2, Math.abs(Y(v) - Y(0))).toFixed(1)}" rx="3" fill="${c}"><title>${n} : ${pvE(v)}</title></rect>` : "");
  return `<div class="pl-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Charges par mois, prévues et réelles">${pvAxe(min, max, Y, W, pad)}${MOIS_COURT.map((n, i) => { const x = pad.l + i * cw + cw / 2; return barre(C.suivies[i], x - bw - 1, PV_COL.prevu, `Prévu ${MOIS_LONG_FR[i]} ${p.year}`) + barre(R[i], x + 1, PV_COL.reel, `Réel ${MOIS_LONG_FR[i]} ${ref}`) + `<text x="${x.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="11" fill="var(--muted)">${petit ? n[0].toUpperCase() : n}</text>`; }).join("")}</svg>${pvLegende([[PV_COL.prevu, `Charges prévues ${p.year}${pvSomme(p.hors.m) ? ", hors amortissements non suivis dans l'app" : ""}`], [PV_COL.reel, `Charges réelles ${ref}`]])}</div>`;
}
function financePrevisionnel() {
  if (!banqueStore && !banqueLoading && !banqueError) setTimeout(loadBanque, 0);   // soldes réels
  const F = pvFiches();
  if (!F.length) return `<div class="card pv-vide"><strong>Aucun prévisionnel n'est encore chargé.</strong><div class="muted">Ouvrez le lien de prévisionnel que vous avez reçu, puis touchez « Appliquer ». Le prévu s'affichera ici à côté du réel : compte de résultat et trésorerie.</div><button class="btn secondary small" data-cdr-corrections>Coller un lien</button></div>`;
  const p = F.find((x) => x.year === pvVue.year) || F.find((x) => x.year === thisYear()) || F[0], y = p.year, C = pvCalcul(p), finis = pvMoisFinis(y), an1 = y - 1;
  const partiel = an1 === thisYear() ? " à ce jour" : "";
  // Période : l'année tant qu'aucun mois n'est terminé, sinon depuis janvier.
  let per = pvVue.periode || (finis > 0 && finis < 12 ? "cumul" : "an"); if (per === "cumul" && !(finis > 0 && finis < 12)) per = "an";
  const mois = per === "an" ? [...Array(12).keys()].map((i) => i + 1) : per === "cumul" ? [...Array(finis).keys()].map((i) => i + 1) : [Number(per)];
  const S = (a) => pvSomme(mois.map((m) => a[m - 1])), fini = mois[mois.length - 1] <= finis;
  const PR = pvReelMap("produit", y, mois), CR = pvReelMap("charge", y, mois), PA = pvReelMap("produit", an1, mois), CA = pvReelMap("charge", an1, mois);
  const totPR = pvTotal(PR), totCR = pvTotal(CR), totPA = pvTotal(PA), totCA = pvTotal(CA), vide = !Object.keys(PR).length && !Object.keys(CR).length;
  const libPer = per === "an" ? "Année " + y : per === "cumul" ? `Janvier à ${MOIS_LONG_FR[finis - 1]} ${y}` : `${MOIS_LONG_FR[mois[0] - 1]} ${y}`;
  // Écart : seulement sur des mois terminés. Pour l'année en cours, ce qui reste par rapport au prévu.
  const titreEcart = fini || vide ? "Écart" : "Reste";
  const cellules = (pv, re, a1, bon, hors) => {   // hors : part du prévu que l'app ne suit pas, laissée hors de l'écart
    const r = vide ? null : re, e = r == null || pv == null ? null : fini ? r - (pv - (hors || 0)) : pv - r, cls = fini && e != null && Math.abs(e) >= 1 ? (bon(e) ? " bien" : " mal") : "";
    const ecart = e == null ? "—" : fini ? pvSigne(e) : pvE(e);
    return { col: `<span class="pv-c">${pv == null ? "—" : pvE(pv)}</span><span class="pv-c pv-r">${r == null ? "—" : pvE(r)}</span><span class="pv-c pv-l${cls}">${ecart}</span><span class="pv-c pv-l pv-a muted">${a1 == null ? "—" : pvE(a1)}</span>`,
      sous: `<span class="pv-s muted">${a1 == null ? "" : `réel ${an1} : ${pvE(a1)}`}${e == null ? "" : `${a1 == null ? "" : " · "}${titreEcart.toLowerCase()} : <span class="${cls.trim()}">${ecart}</span>`}</span>` };
  };
  const tete = (nom) => `<div class="pv-ligne pv-tete muted"><span class="pv-nom">${nom}</span><span class="pv-c">Prévu ${y}</span><span class="pv-c pv-r">Réel ${y}</span><span class="pv-c pv-l">${titreEcart}</span><span class="pv-c pv-l pv-a">Réel ${an1}${partiel ? `<span class="pv-l">${partiel}</span>` : ""}</span></div>`;
  const plus = (e) => e >= 0, moins = (e) => e <= 0;
  const total = (nom, pv, re, a1, bon, cls, hors) => { const x = cellules(pv, re, a1, bon, hors); return `<div class="pv-ligne pv-total ${cls || ""}"><strong class="pv-nom">${nom}${hors && fini && !vide ? '<span class="pv-n muted">écart hors amortissements non suivis dans l\'app</span>' : ""}${x.sous}</strong>${x.col}</div>`; };
  const seul = (nom, pv, note) => `<div class="pv-ligne pv-seul"><span class="pv-nom">${nom}${note ? `<span class="pv-n muted">${note}</span>` : ""}</span><span class="pv-c">${pvE(pv)}</span><span class="pv-c pv-r muted">—</span><span class="pv-c pv-l"></span><span class="pv-c pv-l pv-a"></span></div>`;
  // Une catégorie, dépliable : ses lignes prévues (total annuel modifiable) et ses écritures réelles.
  const horsP = S(p.hors.m), aHors = pvSomme(p.hors.m) !== 0;
  const cats = [...new Set(Object.keys(C.cats).concat(aHors ? [DOTATIONS] : [], Object.keys(CR), Object.keys(CA)))].map((k) => ({ k, hors: k === DOTATIONS ? horsP : 0, pv: (C.cats[k] ? S(C.cats[k]) : 0) + (k === DOTATIONS ? horsP : 0), re: CR[k] || 0, a1: CA[k] || 0 }))
    .filter((x) => Math.abs(x.pv) >= 0.005 || Math.abs(x.re) >= 0.005 || Math.abs(x.a1) >= 0.005).sort((a, b) => b.pv - a.pv || b.re - a.re || b.a1 - a.a1);
  const detail = (k) => {
    const L = p.lignes.map((l, i) => ({ l, i })).filter((x) => x.l.cat === k);
    const lien = (yy) => { const n = cdrGroupes("charge", yy, 0).find((g) => g.cle === k); return n && n.n ? `<button class="btn ghost small" data-pv-ecr="${yy}|${esc(k)}">Voir les écritures ${yy} (${n.n})</button>` : ""; };
    const hors = k === DOTATIONS && aHors ? `<div class="pv-poste"><span class="pv-nom">${esc(p.hors.nom)}<span class="pv-n muted">passés par l'expert-comptable, non suivis dans l'app</span></span><span class="pv-an">${pvE(pvSomme(p.hors.m))}</span></div>` : "";
    return `<div class="cdr-detail pv-detail">${hors}${L.map(({ l, i }) => { const tot = pvSomme(pvFixe(l)), fixe = l.groupe === "pret", chg = l.an != null && Math.abs(l.an - pvSomme(l.m)) >= 0.005;
      if (l.part != null) return `<div class="pv-poste"><span class="pv-nom">${esc(l.nom)}<span class="pv-n muted">${pvE(pvSomme(pvLigneMois(l, p.ca)))} sur l'année${l.partMod != null ? ` · prévu au départ : ${String(l.part).replace(".", ",")} %` : ""}</span></span><label class="pv-an"><input type="number" inputmode="decimal" step="0.5" min="0" max="100" data-pv-part="${i}" value="${pvPart(l)}" aria-label="Part du chiffre d'affaires, ${esc(l.nom)}"/> % du CA</label></div>`;
      return `<div class="pv-poste"><span class="pv-nom">${esc(l.nom)}${chg ? `<span class="pv-n muted">prévu au départ : ${pvE(pvSomme(l.m))}</span>` : ""}</span>${fixe ? `<span class="pv-an">${pvE(tot)}</span>` : `<label class="pv-an"><input type="number" inputmode="decimal" step="1" data-pv-an="${i}" value="${Math.round(tot)}" aria-label="Montant annuel HT, ${esc(l.nom)}"/> €</label>`}</div>`; }).join("") || (hors ? "" : '<div class="muted cdr-vide">Rien n\'est prévu dans cette catégorie.</div>')}
      ${L.length ? '<div class="cdr-note">Montants HT sur l\'année entière. Modifiez-en un : le résultat et la trésorerie se recalculent.</div>' : ""}<div class="cdr-acts">${lien(y)}${lien(an1)}</div></div>`;
  };
  const ligneCat = (x) => { const id = "c|" + x.k, o = !!pvOuverts[id], c = cellules(x.pv, x.re, x.a1, moins, x.hors); return `<button type="button" class="pv-ligne pv-btn${o ? " open" : ""}" data-pv-ligne="${esc(id)}" aria-expanded="${o}"><span class="pv-nom"><span class="cdr-chev">${icon("chevron")}</span><span>${esc(x.k)}${x.hors ? `<span class="pv-n muted">dont ${pvE(x.hors)} non suivis dans l'app${fini && !vide ? ", hors écart" : ""}</span>` : ""}${c.sous}</span></span>${c.col}</button>${o ? detail(x.k) : ""}`; };
  const chP = S(C.charges), caP = S(C.ca), eq = pvEquilibre(p);
  // Trésorerie réelle : relevés de l'an passé et de l'exercice.
  const T0 = pvTresoReelle(an1), T1 = pvTresoReelle(y), dep = T0[11], dernier = T1.reduce((m, x, i) => (x ? i : m), -1), recale = dernier >= 0 && dernier < 11 ? T1[dernier].solde + C.tr[11].solde - C.tr[dernier].solde : null;
  const ligneTr = (x, i) => {
    const id = "t|" + (i + 1), o = !!pvOuverts[id], r = T1[i], a = T0[i], e = r ? r.solde - x.solde : null, cls = e == null || Math.abs(e) < 1 ? "" : e >= 0 ? " bien" : " mal";
    const bloc = (nom, l, tp, tr) => `<div class="pv-ligne pv-sous"><strong class="pv-nom">${nom}</strong><strong class="pv-c">${pvE(tp)}</strong><strong class="pv-c pv-r">${tr == null ? "—" : pvE(tr)}</strong><span class="pv-c pv-l"></span><span class="pv-c pv-l pv-a"></span></div>${l.map((z) => `<div class="pv-ligne pv-sous"><span class="pv-nom">${esc(z[0])}</span><span class="pv-c">${pvE(z[1])}</span><span class="pv-c pv-r"></span><span class="pv-c pv-l"></span><span class="pv-c pv-l pv-a"></span></div>`).join("")}`;
    return `<button type="button" class="pv-ligne pv-btn${o ? " open" : ""}" data-pv-ligne="${id}" aria-expanded="${o}"><span class="pv-nom"><span class="cdr-chev">${icon("chevron")}</span><span>${MOIS_LONG_FR[i][0].toUpperCase() + MOIS_LONG_FR[i].slice(1)}<span class="pv-s muted">${a ? `réel ${an1} : ${pvE(a.solde)}` : ""}${e == null ? "" : `${a ? " · " : ""}écart : <span class="${cls.trim()}">${pvSigne(e)}</span>`}</span></span></span>
      <span class="pv-c${x.solde < 0 ? " mal" : ""}">${pvE(x.solde)}</span><span class="pv-c pv-r">${r ? pvE(r.solde) : "—"}</span><span class="pv-c pv-l${cls}">${e == null ? "—" : pvSigne(e)}</span><span class="pv-c pv-l pv-a muted">${a ? pvE(a.solde) : "—"}</span></button>${o ? `<div class="pv-mois">${bloc("Encaissements", x.enc, x.entrees, r && r.entrees)}${bloc("Décaissements", x.dec, x.sorties, r && r.sorties)}</div>` : ""}`;
  };
  const toute = [...Array(12).keys()].map((i) => i + 1), an = (n, yy) => pvTotal(pvReelMap(n, yy, toute)), reelAn = { ca: an("produit", y), ch: an("charge", y) }, commence = !!(reelAn.ca || reelAn.ch);
  const kpi = (nom, v, sous, mal) => `<div class="kpi pv-kpi"><span class="kpi-label">${nom}</span><span class="kpi-val${mal ? " mal" : ""}">${pvE(v)}</span><span class="kpi-sub muted">${sous}</span></div>`;
  const modifie = p.ca !== p.init.ca || p.delai !== p.init.delai || p.depart !== p.init.depart || p.lignes.some((l) => l.an != null || l.partMod != null), depReel = dep ? dep.solde : null;
  const opt = (v, t) => `<option value="${v}" ${per === String(v) ? "selected" : ""}>${t}</option>`;
  return `<div class="pv">
    <div class="toolbar pv-barre">${F.length > 1 ? `<label class="md-ctl"><span>Exercice</span><select data-pv-year style="width:auto">${F.map((x) => `<option value="${x.year}" ${x === p ? "selected" : ""}>${x.year}</option>`).join("")}</select></label>` : ""}
      <span class="grow muted">${finis === 0 ? `${y} n'a pas commencé : la colonne « Réel ${y} » se remplira avec vos écritures et vos relevés. En attendant, comparez au réel ${an1}.` : finis === 12 ? `Exercice ${y} terminé.` : `Le réel se met à jour avec vos écritures et vos relevés.`}</span></div>
    <div class="kpi-grid">
      ${kpi(`Chiffre d'affaires ${y}, HT`, p.ca, commence ? `réel : ${pvE(reelAn.ca)}` : `réel ${an1} : ${pvE(an("produit", an1))}`)}
      ${kpi(`Charges ${y}, HT`, pvSomme(C.charges), commence ? `réel : ${pvE(reelAn.ch)}` : `réel ${an1} : ${pvE(an("charge", an1))}`)}
      ${kpi(`Résultat net ${y}`, C.net, `avant impôt : ${pvE(C.avant)}`, C.net < 0)}
      ${kpi(`Trésorerie fin ${y}`, C.tr[11].solde, recale != null ? `recalée sur le relevé de ${MOIS_LONG_FR[dernier]} : ${pvE(recale)}` : `au plus bas : ${pvE(C.plusBas)}`, C.tr[11].solde < 0)}
    </div>
    <div class="pv-h"><div class="section-h">Compte de résultat, HT</div><label class="md-ctl"><span>Période</span><select data-pv-periode style="width:auto">${opt("an", "Année entière")}${finis > 0 && finis < 12 ? opt("cumul", `Janvier à ${MOIS_LONG_FR[finis - 1]}`) : ""}${MOIS_LONG_FR.map((n, i) => opt(i + 1, n[0].toUpperCase() + n.slice(1))).join("")}</select></label></div>
    <div class="card cdr-card${vide ? " pv-an1" : ""}">${tete(libPer[0].toUpperCase() + libPer.slice(1))}
      ${total("Chiffre d'affaires", caP, totPR, totPA, plus)}
      ${cats.map(ligneCat).join("")}
      ${total("Total des charges", chP, totCR, totCA, moins, "", horsP)}
      ${total("Résultat avant impôt", caP - chP, cdrArrondi(totPR - totCR), cdrArrondi(totPA - totCA), plus, "pv-res", -horsP)}
      ${per === "an" ? `${seul("Impôt sur les sociétés", -C.is)}${p.fiscal.credit ? seul("Crédit d'impôt recherche", p.fiscal.credit) : ""}${seul("<strong>Résultat net prévu</strong>", C.net)}` : ""}
      <div class="cdr-note pv-pied">Le réel reprend l'onglet « Compte de résultat » : mêmes catégories, mêmes écritures${finis < 12 ? ", amortissements comptés jusqu'au mois en cours" : ""}.${partiel ? ` ${an1} n'est pas terminé.` : ""}</div></div>
    ${pvGrapheCharges(p, C, commence ? y : an1)}
    <div class="pv-h"><div class="section-h">Trésorerie, TTC</div></div>
    ${pvGrapheTreso(p, C, T0, T1)}
    <div class="card cdr-card${dernier < 0 && !dep ? " pv-an1" : ""}"><div class="pv-ligne pv-tete muted"><span class="pv-nom">Solde en fin de mois</span><span class="pv-c">Prévu ${y}</span><span class="pv-c pv-r">Réel ${y}</span><span class="pv-c pv-l">Écart</span><span class="pv-c pv-l pv-a">Réel ${an1}</span></div>
      <div class="pv-ligne pv-seul"><span class="pv-nom">Départ, au 1er janvier</span><span class="pv-c">${pvE(p.depart)}</span><span class="pv-c pv-r">${depReel == null ? "—" : pvE(depReel)}</span><span class="pv-c pv-l">${depReel == null ? "—" : pvSigne(depReel - p.depart)}</span><span class="pv-c pv-l pv-a"></span></div>
      ${C.tr.map(ligneTr).join("")}
      <div class="cdr-note pv-pied">Le réel additionne les soldes imprimés sur les relevés de tous vos comptes. Un mois apparaît quand chaque compte a son relevé.${banqueStore ? "" : banqueError ? " <strong>Relevés illisibles pour l'instant.</strong>" : " <strong>Lecture des relevés…</strong>"}</div></div>
    <div class="section-h">Hypothèses</div>
    <div class="card pv-hyp">
      <label class="field"><span>Chiffre d'affaires ${y}, HT</span><input type="number" inputmode="decimal" step="1000" min="0" data-pv-h="ca" value="${p.ca}"/></label>
      <label class="field"><span>Délai de paiement des clients</span><select data-pv-h="delai">${Array.from({ length: Math.max(6, p.delai) + 1 }, (_, i) => `<option value="${i}" ${p.delai === i ? "selected" : ""}>${i ? i + " mois" : "comptant"}</option>`).join("")}</select></label>
      <label class="field"><span>Solde bancaire au 1er janvier</span><input type="number" inputmode="decimal" step="100" data-pv-h="depart" value="${p.depart}"/></label>
      <div class="pv-act pv-eq"><span>Pour un résultat net de 1 € : ${eq == null ? "aucun chiffre d'affaires ne convient" : `<strong>${euros(eq)}</strong> de chiffre d'affaires HT`}</span>${eq != null && Math.abs(eq - p.ca) >= 0.005 ? `<button class="btn secondary small" data-pv-eq="${eq}">Prendre ce chiffre</button>` : ""}</div>
      ${depReel != null && Math.abs(depReel - p.depart) >= 0.005 ? `<div class="pv-act"><button class="btn secondary small" data-pv-depart="${cdrArrondi(depReel)}">Prendre le solde des relevés : ${euros(depReel)}</button></div>` : ""}
      ${modifie ? '<div class="pv-act"><button class="btn ghost small" data-pv-init>Revenir au prévisionnel de départ</button></div>' : ""}
      <div class="muted pv-pied">Chaque dépense se modifie aussi : touchez sa catégorie dans le compte de résultat.${p.etabli ? ` Prévisionnel établi le ${esc(fmtDate(p.etabli))}.` : ""}</div></div></div>`;
}
function wirePrevisionnel(c) {
  const p = () => { const F = pvFiches(); return F.find((x) => x.year === pvVue.year) || F.find((x) => x.year === thisYear()) || F[0]; };
  const on = (sel, ev, fn) => c.querySelectorAll(sel).forEach((b) => { b[ev] = () => fn(b); });
  const nombre = (v) => { const n = Number(String(v).replace(/\s/g, "").replace(",", ".")); return String(v).trim() !== "" && Number.isFinite(n) && Math.abs(n) < 1e8 ? n : null; };
  const maj = () => { save(); render(); };
  on("[data-pv-year]", "onchange", (b) => { pvVue = { year: Number(b.value), periode: "" }; render(); });
  on("[data-pv-periode]", "onchange", (b) => { pvVue.periode = b.value; render(); });
  on("[data-pv-ligne]", "onclick", (b) => { const k = b.dataset.pvLigne; if (pvOuverts[k]) delete pvOuverts[k]; else pvOuverts[k] = true; render(); });
  on("[data-pv-tmois]", "onclick", (b) => { const k = "t|" + b.dataset.pvTmois; if (pvOuverts[k]) delete pvOuverts[k]; else pvOuverts[k] = true; render(); });
  on("[data-pv-ecr]", "onclick", (b) => { const s = b.dataset.pvEcr, i = s.indexOf("|"); cdrPeriod = { year: Number(s.slice(0, i)), month: 0 }; cdrOuverts["charge|" + s.slice(i + 1)] = true; financeTab = "cdr"; render(); const l = document.querySelector(`[data-cdr-ligne="${CSS.escape("charge|" + s.slice(i + 1))}"]`); if (l) l.scrollIntoView({ block: "center" }); });
  // Une valeur illisible est refusée : l'ancienne revient.
  on("[data-pv-an]", "onchange", (b) => { const l = p().lignes[Number(b.dataset.pvAn)], n = nombre(b.value); if (l && n != null) { if (Math.abs(n - Math.round(pvSomme(l.m))) < 0.005) delete l.an; else l.an = n; save(); } render(); });
  on("[data-pv-h]", "onchange", (b) => { const k = b.dataset.pvH, n = nombre(b.value); if (n != null && (k === "depart" || n >= 0)) { p()[k] = n; save(); } render(); });
  on("[data-pv-depart]", "onclick", (b) => { p().depart = Number(b.dataset.pvDepart); maj(); toast("Solde de départ repris des relevés ✓"); });
  on("[data-pv-part]", "onchange", (b) => { const l = p().lignes[Number(b.dataset.pvPart)], n = nombre(b.value); if (l && n != null && n >= 0 && n <= 100) { if (n === l.part) delete l.partMod; else l.partMod = n; save(); } render(); });
  on("[data-pv-eq]", "onclick", (b) => { p().ca = Number(b.dataset.pvEq); maj(); toast("Chiffre d'affaires repris ✓"); });
  on("[data-pv-init]", "onclick", () => { const f = p(); Object.assign(f, f.init); f.lignes.forEach((l) => { delete l.an; delete l.partMod; }); maj(); toast("Prévisionnel de départ rétabli ✓"); });
}
