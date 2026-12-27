/* Aperçu d'une pièce (facture, reçu, relevé), dessiné par l'app elle-même.

   Pourquoi : le cadre « /preview » de Google n'affiche un fichier privé que si le navigateur
   lui laisse ses cookies dans une page tierce. Safari (iPhone, iPad, Mac) et Firefox les
   bloquent : Google répond alors par une page d'erreur à la place de la pièce. Ici l'app lit
   le fichier avec son propre jeton et l'affiche : PDF dessiné page par page (pdf.js), photo
   montrée telle quelle. Même afficheur pour une pièce jointe de mail, dont les octets sont
   déjà en main (un PDF dans un cadre ne montre que sa première page sur iPhone).

   Lecture : les fichiers créés par l'app se lisent d'emblée (portée drive.file). Pour les
   autres — factures rangées à la main, reçus déposés par les scripts — il faut l'accord
   « lecture du Drive », demandé une seule fois par appareil sur « Autoriser l'aperçu ».
   Sans cet accord : le cadre Google là où il fonctionne (Chrome, Edge), sinon une carte
   claire. Jamais une page d'erreur.

   Usage : apercuHtml(id, { hauteur, lien, octets }) dans le HTML d'un écran, puis
   apercuHydrate() une fois ce HTML posé dans la page (render() et les fenêtres le font). */

const APERCU_GARDE = 6;          // pièces gardées en mémoire : les dernières ouvertes
const APERCU_PAGES = 15;         // pages dessinées au plus par document
const APERCU_LARGEUR = 2000;     // largeur de dessin d'une page, en pixels : net une fois agrandi
const APERCU_PIXELS = 8e6;       // plafond par page (tickets très longs, mémoire d'un iPhone)
const APERCU_ASK_KEY = "op01_apercuDemande";
const apercus = new Map();       // id → { etat: "charge" | "ok" | "refus" | "erreur", pages: [{ url, w, h }], total, fini, message }
const apercuVue = {};            // id → { zoom, x, y } : agrandissement et défilement gardés d'un redessin à l'autre
const apercuSources = {};        // id → octets fournis par l'appelant (pièce jointe de mail)

// Une pièce tirée d'un fichier qui en contient plusieurs porte « <fichier>#<n> » : le fichier seul compte ici.
const apercuId = (id) => String(id || "").split("#")[0];
const apercuLocal = (id) => id.indexOf("pj:") === 0;
// Le cadre Google ne marche que là où les cookies tiers passent encore : Chrome et ses cousins, hors iPhone et iPad.
const apercuCadreGoogle = () => { const ua = navigator.userAgent || ""; return /Chrome\/|Chromium\//.test(ua) && !/iPhone|iPad|iPod/.test(ua); };

function apercuHtml(fileId, opts) {
  const o = opts || {}, id = apercuId(fileId);
  if (!id) return "";
  if (o.octets && !apercus.has(id)) apercuSources[id] = o.octets;
  const e = apercus.get(id);
  if (e) { apercus.delete(id); apercus.set(id, e); }      // la dernière affichée est la dernière libérée
  return `<div class="apercu" data-apercu="${esc(id)}"${o.lien === false ? " data-apercu-sans-lien" : ""} style="height:${esc(o.hauteur || "60vh")}">${apercuContenu(id, o.lien !== false)}</div>`;
}

const apercuPage = (p, i) => `<img class="apercu-page" src="${p.url}"${p.w ? ` width="${p.w}" height="${p.h}"` : ""} alt="Page ${i + 1}" draggable="false"/>`;
function apercuSuite(e) {
  if (!e.fini) return `<div class="apercu-suite muted">Pages suivantes en cours…</div>`;
  if (e.message) return `<div class="apercu-suite muted">${esc(e.message)}</div>`;
  if (e.total > e.pages.length) return `<div class="apercu-suite muted">Ce document compte ${e.total} pages : les ${e.pages.length} premières sont affichées ici.</div>`;
  return "";
}
const apercuCompte = (e) => (e.total > 1 ? e.total + " pages" : "");

function apercuContenu(id, lien) {
  const e = apercus.get(id);
  const ouvrir = lien && !apercuLocal(id) ? `<a class="btn ghost small" href="https://drive.google.com/file/d/${encodeURIComponent(id)}/view" target="_blank" rel="noopener">${icon("external")} Ouvrir dans Drive</a>` : "";
  if (!e || e.etat === "charge") return `<div class="apercu-msg"><span class="apercu-roue"></span><div class="muted apercu-texte">Chargement de la pièce…</div></div>`;
  if (e.etat === "ok") {
    const v = apercuVue[id] || {}, n = apercuCompte(e);
    return `<div class="apercu-pages${v.zoom ? " zoom" : ""}" data-apercu-pages>${e.pages.map(apercuPage).join("")}${apercuSuite(e)}</div>
      <div class="apercu-outils"><span class="apercu-n"${n ? "" : " hidden"}>${n}</span><button type="button" class="apercu-btn" data-apercu-zoom title="Agrandir ou réduire" aria-label="Agrandir ou réduire">${v.zoom ? "−" : "+"}</button></div>`;
  }
  if (e.etat === "refus") {
    if (apercuCadreGoogle()) return `<iframe class="apercu-cadre" src="https://drive.google.com/file/d/${encodeURIComponent(id)}/preview" title="Aperçu" allow="autoplay"></iframe>
      <div class="apercu-note muted">La pièce ne s'affiche pas ? <button type="button" class="apercu-lien" data-apercu-autoriser>Autoriser l'aperçu dans l'app</button></div>`;
    return `<div class="apercu-msg"><div class="apercu-titre">Afficher la pièce ici</div>
      <div class="muted apercu-texte">Sur cet appareil, Google ne laisse pas afficher un fichier du Drive dans une autre app. Autorise choice à lire tes fichiers Drive — en lecture seule : rien n'est modifié ni supprimé — et tes pièces s'afficheront ici.</div>
      <div class="inline apercu-actions"><button type="button" class="btn small" data-apercu-autoriser>Autoriser l'aperçu</button>${ouvrir}</div></div>`;
  }
  return `<div class="apercu-msg"><div class="apercu-titre">Aperçu impossible</div><div class="muted apercu-texte">${esc(e.message || "La pièce n'a pas pu être lue.")}</div>
    <div class="inline apercu-actions"><button type="button" class="btn secondary small" data-apercu-encore>Réessayer</button>${ouvrir}</div></div>`;
}

// À appeler une fois le HTML posé dans la page : lance la lecture des pièces pas encore
// connues, et remet l'agrandissement et le défilement là où on les avait laissés.
function apercuHydrate(racine) {
  try {
    (racine || document).querySelectorAll("[data-apercu]").forEach((host) => {
      const id = host.dataset.apercu;
      if (!apercus.has(id)) apercuCharger(id); else apercuReplacer(host);
    });
  } catch (e) { /* l'aperçu ne doit jamais empêcher l'écran de s'afficher */ }
}
function apercuReplacer(host) {
  const box = host.querySelector("[data-apercu-pages]"), v = apercuVue[host.dataset.apercu];
  if (box && v) { box.scrollLeft = v.x || 0; box.scrollTop = v.y || 0; }
}
// Redessine la pièce partout où elle est à l'écran. Les pages déjà montrées restent en
// place : on n'ajoute que les nouvelles, sans toucher au défilement.
function apercuPeindre(id) {
  document.querySelectorAll("[data-apercu]").forEach((host) => {
    if (host.dataset.apercu !== id) return;
    const e = apercus.get(id), box = host.querySelector("[data-apercu-pages]"), deja = box ? box.querySelectorAll(".apercu-page").length : 0;
    if (e && e.etat === "ok" && deja && deja <= e.pages.length) {
      const suite = box.querySelector(".apercu-suite"); if (suite) suite.remove();
      box.insertAdjacentHTML("beforeend", e.pages.slice(deja).map((p, k) => apercuPage(p, deja + k)).join("") + apercuSuite(e));
      const n = host.querySelector(".apercu-n"); if (n) { n.textContent = apercuCompte(e); n.hidden = !n.textContent; }
    } else {
      host.innerHTML = apercuContenu(id, !host.hasAttribute("data-apercu-sans-lien"));
      apercuReplacer(host);
    }
  });
}

function apercuLiberer(id) {
  const e = apercus.get(id); if (!e) return;
  e.pages.forEach((p) => { try { URL.revokeObjectURL(p.url); } catch (x) {} });
  apercus.delete(id); delete apercuVue[id];
}
function apercuRanger(id, e) {
  apercus.delete(id); apercus.set(id, e);
  if (apercus.size <= APERCU_GARDE) return;
  const montres = new Set(Array.from(document.querySelectorAll("[data-apercu]")).map((h) => h.dataset.apercu));
  for (const k of Array.from(apercus.keys())) {
    if (apercus.size <= APERCU_GARDE) break;
    if (k !== id && !montres.has(k)) apercuLiberer(k);
  }
}

// Nature du fichier d'après ses premiers octets : le nom et le type annoncés ne sont pas fiables.
function apercuGenre(o) {
  if (!o || o.length < 12) return "";
  let t = ""; for (let i = 0; i < Math.min(1024, o.length); i++) t += String.fromCharCode(o[i]);
  if (t.indexOf("%PDF-") > -1) return "pdf";
  if (o[0] === 0xFF && o[1] === 0xD8 && o[2] === 0xFF) return "image/jpeg";
  if (o[0] === 0x89 && t.slice(1, 4) === "PNG") return "image/png";
  if (t.slice(0, 4) === "GIF8") return "image/gif";
  if (t.slice(0, 4) === "RIFF" && t.slice(8, 12) === "WEBP") return "image/webp";
  if (t.slice(4, 8) === "ftyp") { const m = t.slice(8, 40); if (/avif|avis/.test(m)) return "image/avif"; if (/heic|heix|hevc|mif1|msf1/.test(m)) return "image/heic"; }
  return "";
}
function apercuRaison(err, id) {
  const st = err && err.status, m = String((err && err.message) || err || "");
  if (st === 404) return "Ce fichier est introuvable sur le Drive : il a peut-être été déplacé à la corbeille.";
  if (st === 403) return "Google refuse la lecture de ce fichier" + (err.detail ? " : " + err.detail : ".");
  if (err && err.name === "PasswordException") return "Ce PDF est protégé par un mot de passe.";
  if (err && /InvalidPDF|MissingPDF|FormatError/.test(err.name || "")) return "Ce PDF est abîmé ou incomplet : il ne peut pas être dessiné ici.";
  if (err && err.name === "AbortError") return "La lecture a pris trop de temps. Vérifie la connexion, puis réessaie.";
  if (/Failed to fetch|Load failed|NetworkError/i.test(m)) return "Pas de connexion : la pièce n'a pas pu être lue.";
  if (/Non connecté|Reconnexion nécessaire/i.test(m)) return apercuLocal(id) ? m : "Google Drive est à reconnecter (bouton « Reconnecter »), puis réessaie.";
  if (/Renouvellement en cours/i.test(m)) return "La connexion à Google se renouvelle : la pièce s'affichera dans un instant.";
  return m || "La pièce n'a pas pu être lue.";
}

async function apercuCharger(id) {
  const e = { etat: "charge", pages: [], total: 0, fini: false, message: "" };
  apercuRanger(id, e);
  apercuPeindre(id);
  try {
    let octets = apercuSources[id];
    if (octets) { delete apercuSources[id]; octets = octets.slice(); }   // pdf.js garde les octets pour lui : l'appelant conserve les siens
    else if (apercuLocal(id)) throw new Error("La pièce jointe n'est plus en mémoire : rouvre-la depuis le mail.");
    else {
      if (!(window.DriveSync && DriveSync.readForPreview && DriveSync.isConnected())) throw new Error("Non connecté.");
      octets = await DriveSync.readForPreview(id);
    }
    if (apercus.get(id) !== e) return;
    const genre = apercuGenre(octets);
    if (genre === "pdf") await apercuPdf(id, e, octets);
    else if (genre) {
      e.pages.push({ url: URL.createObjectURL(new Blob([octets], { type: genre })), w: 0, h: 0 });
      e.total = 1; e.fini = true; e.etat = "ok"; apercuPeindre(id);
    } else throw new Error("Ce type de fichier ne s'affiche pas ici" + (apercuLocal(id) ? "." : " : ouvre-le dans Drive."));
  } catch (err) {
    if (apercus.get(id) !== e) return;
    if (e.pages.length) { e.fini = true; e.message = "La suite du document n'a pas pu être dessinée" + (apercuLocal(id) ? "." : " : ouvre-le dans Drive pour le voir en entier."); }
    else {
      const st = err && err.status, lit = !!(window.DriveSync && DriveSync.canReadDrive && DriveSync.canReadDrive());
      // Sans l'accord de lecture, un fichier que l'app n'a pas créé lui est invisible : Google répond « introuvable ».
      if ((st === 404 || st === 403) && !lit && !apercuLocal(id)) e.etat = "refus";
      else { e.etat = "erreur"; e.message = apercuRaison(err, id); e.reseau = !st && !apercuLocal(id) && !/PDF|Password/.test((err && err.name) || ""); }
    }
    apercuPeindre(id);
  }
}
// Chaque page devient une image : elle survit aux redessins de l'écran, se garde en mémoire
// à peu de frais et s'agrandit comme une photo.
async function apercuPdf(id, e, octets) {
  const pdfjs = await needPdfJs();
  const doc = await pdfjs.getDocument({ data: octets, standardFontDataUrl: "vendor/standard_fonts/" }).promise;
  try {
    e.total = doc.numPages;
    const n = Math.min(doc.numPages, APERCU_PAGES);
    for (let i = 1; i <= n; i++) {
      if (apercus.get(id) !== e) return;
      const page = await doc.getPage(i), base = page.getViewport({ scale: 1 });
      let scale = APERCU_LARGEUR / base.width;
      if (base.width * base.height * scale * scale > APERCU_PIXELS) scale = Math.sqrt(APERCU_PIXELS / (base.width * base.height));
      const vp = page.getViewport({ scale }), cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.floor(vp.width)); cv.height = Math.max(1, Math.floor(vp.height));
      const ctx = cv.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise((ok) => cv.toBlob(ok, "image/jpeg", 0.9));
      const w = cv.width, h = cv.height;
      cv.width = cv.height = 0;                       // rend tout de suite la mémoire du dessin
      try { page.cleanup(); } catch (x) {}
      if (!blob) throw new Error("La page " + i + " n'a pas pu être dessinée.");
      if (apercus.get(id) !== e) return;
      e.pages.push({ url: URL.createObjectURL(blob), w, h });
      e.etat = "ok"; e.fini = i === n;
      apercuPeindre(id);
    }
  } finally { try { doc.destroy(); } catch (x) {} }
}

// Agrandit ou réduit, en gardant sous le doigt le point touché (ou le centre, depuis le bouton).
function apercuZoomer(host, ev) {
  const id = host.dataset.apercu, box = host.querySelector("[data-apercu-pages]"); if (!box) return;
  const r = box.getBoundingClientRect();
  const cx = ev ? ev.clientX - r.left : box.clientWidth / 2, cy = ev ? ev.clientY - r.top : box.clientHeight / 2;
  const fx = (box.scrollLeft + cx) / (box.scrollWidth || 1), fy = (box.scrollTop + cy) / (box.scrollHeight || 1);
  const zoom = !box.classList.contains("zoom");
  box.classList.toggle("zoom", zoom);
  box.scrollLeft = fx * box.scrollWidth - cx; box.scrollTop = fy * box.scrollHeight - cy;
  apercuVue[id] = { zoom, x: box.scrollLeft, y: box.scrollTop };
  const b = host.querySelector("[data-apercu-zoom]"); if (b) b.textContent = zoom ? "−" : "+";
}

// Oublie les pièces restées sans aperçu et retente celles qui sont à l'écran : toutes après un
// accord (`tout`), sinon seulement celles qu'une coupure de connexion avait empêché de lire.
function apercuRelance(tout) {
  let n = 0;
  Array.from(apercus.keys()).forEach((k) => { const e = apercus.get(k); if (tout ? e.etat === "refus" || e.etat === "erreur" : e.etat === "erreur" && e.reseau) { apercuLiberer(k); n++; } });
  if (n) apercuHydrate();
}

// Demande l'accord « lecture du Drive ». Sur Chrome et Edge d'ordinateur, une fenêtre Google
// s'ouvre et l'app ne bouge pas. Partout ailleurs (iPhone, iPad, Safari, Firefox), où cette
// fenêtre ne rend pas toujours la main, la page part chez Google et revient (apercuRetour).
function apercuAutoriser(parRedirection) {
  if (!(window.DriveSync && DriveSync.enableDriveRead)) return;
  try { localStorage.setItem(APERCU_ASK_KEY, String(Date.now())); } catch (e) {}
  const fenetre = apercuCadreGoogle() && !/Android/.test(navigator.userAgent || "");
  Promise.resolve(DriveSync.enableDriveRead(!!parRedirection || !fenetre)).then((ok) => {
    if (ok === null) return;
    apercuFinDemande(ok);
  }).catch((e) => {
    try { localStorage.removeItem(APERCU_ASK_KEY); } catch (x) {}
    const m = String((e && e.message) || e || "");
    if (/refus/i.test(m)) { apercuFinDemande(false); return; }
    // Fenêtre fermée, bloquée ou restée muette (Safari sur Mac) : la même demande par la page Google.
    if (confirm("La fenêtre Google n'a pas abouti.\n\nRecommencer en passant par la page Google ? L'app se rouvrira ensuite au même endroit.")) apercuAutoriser(true);
  });
}
function apercuFinDemande(ok) {
  try { localStorage.removeItem(APERCU_ASK_KEY); } catch (x) {}
  if (ok) { apercuRelance(true); if (typeof mdRelance === "function") mdRelance(); }
  if (typeof toast === "function") toast(ok ? "Aperçu des pièces autorisé ✓" : "Lecture du Drive non accordée : l'aperçu reste indisponible ici.");
}
// Au chargement de l'app : si l'on revient de Google après une demande d'aperçu, on le dit.
function apercuRetour() {
  let t = 0;
  try { t = Number(localStorage.getItem(APERCU_ASK_KEY)) || 0; localStorage.removeItem(APERCU_ASK_KEY); } catch (e) {}
  if (!t || Date.now() - t > 10 * 60000) return;
  if (!(window.DriveSync && DriveSync.cameBack && DriveSync.cameBack())) return;
  const ok = !!(DriveSync.canReadDrive && DriveSync.canReadDrive());
  setTimeout(() => { if (typeof toast === "function") toast(ok ? "Aperçu des pièces autorisé ✓" : "Lecture du Drive non accordée : l'aperçu reste indisponible ici."); }, 700);
}

// Un seul branchement pour toutes les pièces, où qu'elles soient dans la page.
document.addEventListener("click", (ev) => {
  const t = ev.target; if (!t || !t.closest) return;
  const host = t.closest("[data-apercu]"); if (!host) return;
  if (t.closest("[data-apercu-autoriser]")) { apercuAutoriser(); return; }
  if (t.closest("[data-apercu-encore]")) { apercuLiberer(host.dataset.apercu); apercuHydrate(); return; }
  if (t.closest("[data-apercu-zoom]")) { apercuZoomer(host, null); return; }
  if (t.closest(".apercu-page")) apercuZoomer(host, ev);
});
// Le défilement ne remonte pas dans la page : on l'écoute à la descente.
document.addEventListener("scroll", (ev) => {
  const box = ev.target; if (!box || !box.hasAttribute || !box.hasAttribute("data-apercu-pages")) return;
  const host = box.closest("[data-apercu]"); if (!host) return;
  apercuVue[host.dataset.apercu] = { zoom: box.classList.contains("zoom"), x: box.scrollLeft, y: box.scrollTop };
}, true);
// Une image que le navigateur ne sait pas montrer (HEIC hors Safari) : on le dit, plutôt qu'un cadre vide.
document.addEventListener("error", (ev) => {
  const img = ev.target; if (!img || !img.classList || !img.classList.contains("apercu-page")) return;
  const host = img.closest("[data-apercu]"), id = host && host.dataset.apercu, e = id && apercus.get(id);
  if (!e || e.etat !== "ok") return;
  e.pages.forEach((p) => { try { URL.revokeObjectURL(p.url); } catch (x) {} });
  e.pages = []; e.etat = "erreur"; e.message = "Ce format d'image ne s'affiche pas dans ce navigateur" + (apercuLocal(id) ? "." : " : ouvre la pièce dans Drive.");
  apercuPeindre(id);
}, true);
// Drive de nouveau relié (jeton renouvelé, reconnexion) : les pièces restées en erreur se relisent seules.
if (window.DriveSync && DriveSync.onStatus) DriveSync.onStatus((s) => { if (s === "connecté") apercuRelance(false); });
