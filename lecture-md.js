/* Lecture d'un fichier .md là où l'on est (v196).

   Toucher un .md, où qu'il soit dans l'app, l'ouvre par-dessus l'écran en cours, en police
   Ubuntu : plus de passage par Documents ni par Google Drive. ✕ (ou Échap) rend l'écran tel
   qu'il était.

   Usage : ouvrirMd({ id, nom, url, texte }) ; ou, dans le HTML d'un écran, un lien vers le Drive
   portant data-md="nom du fichier". Un lien Drive sans cet attribut est reconnu quand le fichier
   est un journal de bord, un document de l'app ou un document joint, ou quand son texte finit
   par « .md ». Un lien marqué data-drive ouvre toujours Google Drive.

   Lecture : un journal vient des entrées elles-mêmes (toujours à jour, hors connexion compris) ;
   un document de l'app, de sa copie locale ou du Drive ; un autre fichier (correspondances), du
   Drive avec l'accord « lecture du Drive », le même que pour l'aperçu des pièces. */

const mdPile = [];             // fichiers ouverts : le dernier est affiché, les autres attendent « ‹ »
let mdRetour = null;           // élément à qui rendre le focus à la fermeture
const MD_VOIX = "md:feuille";

const mdTitre = (nom) => String(nom || "").replace(/\.(md|markdown|txt)$/i, "").trim() || "Document";
const mdProjet = (id) => (id && state.missions.find((m) => m.journal && m.journal.fileId === id)) || null;
// Nom du fichier s'il s'agit d'un .md connu de l'app, sinon "".
function mdConnu(id) {
  if (!id) return "";
  const m = mdProjet(id); if (m) return m.journal.name || "Journal de bord.md";
  const d = readerLib.docs.find((x) => x.id === id); if (d) return d.name || "Document.md";
  const e = (state.journalEntries || []).find((x) => x && x.ref && x.ref.kind === "doc" && x.ref.id === id);
  return e ? mdNomJoint(e) : "";
}
// « Document joint : « Titre » (fichier.md) » → fichier.md
function mdNomJoint(e) { const r = /\(([^()]+\.(?:md|markdown|txt))\)\s*$/i.exec(String((e && e.text) || "")); return r ? r[1] : "Document.md"; }

function ouvrirMd(o) {
  const f = { id: o.id || "", nom: o.nom || mdConnu(o.id) || "Document", url: o.url || (o.id ? `https://drive.google.com/file/d/${encodeURIComponent(o.id)}/view` : ""),
    texte: o.texte != null ? String(o.texte) : null, etat: o.texte != null ? "ok" : "charge", message: "", y: 0 };
  if (mdPile.length) mdPile[mdPile.length - 1].y = mdDefilement(); else mdRetour = document.activeElement;
  mdPile.push(f); mdTaire(); mdPeindre(0);
  if (f.etat === "charge") mdCharger(f);
}
const mdActuel = () => mdPile[mdPile.length - 1] || null;
const mdDefilement = () => { const c = document.querySelector("#mdFeuille .mdf-corps"); return c ? c.scrollTop : 0; };

async function mdCharger(f) {
  f.etat = "charge"; f.message = "";
  const m = mdProjet(f.id);
  try {
    if (m) f.texte = journalMarkdown(m);
    else if (readerLib.texts[f.id] != null) f.texte = readerLib.texts[f.id];
    else {
      if (!(window.DriveSync && DriveSync.isConnected())) throw new Error("Non connecté.");
      const octets = await DriveSync.readForPreview(f.id);
      if (!octets) throw new Error("Le Drive n'a rien renvoyé pour ce fichier.");
      if (apercuGenre(octets)) throw new Error("Ce fichier n'est pas un texte : ouvre-le dans Drive.");
      f.texte = new TextDecoder("utf-8").decode(octets);
      // Un document de l'app est gardé pour la lecture hors connexion ; les autres sont relus à chaque fois.
      if (readerLib.docs.some((d) => d.id === f.id)) { readerLib.texts[f.id] = f.texte; saveCache(); }
    }
    f.etat = "ok";
  } catch (err) {
    const st = err && err.status, lit = !!(window.DriveSync && DriveSync.canReadDrive && DriveSync.canReadDrive());
    if ((st === 404 || st === 403) && !lit) f.etat = "refus";
    else { f.etat = "erreur"; f.message = apercuRaison(err, f.id); }
  }
  if (mdActuel() === f) mdPeindre(f.y);
}
// Accord de lecture donné, ou Drive de nouveau relié : la feuille restée en échec se relit seule.
function mdRelance() { const f = mdActuel(); if (f && (f.etat === "refus" || f.etat === "erreur")) { mdCharger(f); mdPeindre(0); } }

function mdCorps(f) {
  if (f.etat === "ok") return f.texte.trim() ? `<div class="md-doc mdf-doc">${mdToHtml(f.texte)}</div>` : '<div class="center-empty">Ce document est vide.</div>';
  if (f.etat === "charge") return '<div class="center-empty">Lecture du document…</div>';
  return `<div class="center-empty">${f.etat === "refus" ? "Pour afficher ce document ici, autorise une fois l'app à lire ton Drive (lecture seule)." : esc(f.message)}
      <div class="inline" style="justify-content:center;margin-top:14px">${f.etat === "refus" ? '<button type="button" class="btn" data-mdf-autoriser>Autoriser la lecture</button>' : '<button type="button" class="btn secondary" data-mdf-encore>Réessayer</button>'}</div></div>`;
}
function mdPeindre(y) {
  const f = mdActuel(); if (!f) return;
  let ov = document.getElementById("mdFeuille");
  const neuve = !ov;
  if (neuve) { ov = document.createElement("div"); ov.id = "mdFeuille"; ov.className = "mdf"; document.body.appendChild(ov); document.documentElement.classList.add("mdf-ouverte"); }
  ov.innerHTML = `<section class="mdf-page" role="dialog" aria-modal="true" aria-label="${esc(mdTitre(f.nom))}">
      <header class="mdf-tete">${mdPile.length > 1 ? '<button type="button" class="btn ghost small mdf-rond" data-mdf-retour aria-label="Document précédent">‹</button>' : ""}
        <div class="mdf-titre">${esc(mdTitre(f.nom))}</div><span data-mdf-voix></span>
        ${f.url ? `<a class="btn ghost small" data-drive href="${esc(f.url)}" target="_blank" rel="noopener" aria-label="Ouvrir dans Google Drive">↗<span class="mot-large"> Drive</span></a>` : ""}
        ${f.etat === "ok" && f.texte.trim() ? '<button type="button" class="btn ghost small" data-mdf-imprimer aria-label="Imprimer" title="Imprimer">🖨️<span class="mot-large"> Imprimer</span></button>' : ""}
        <button type="button" class="btn secondary small mdf-rond" data-mdf-fermer aria-label="Fermer">✕</button></header>
      <div class="mdf-corps" tabindex="-1">${mdCorps(f)}</div></section>`;
  mdVoix();
  const c = ov.querySelector(".mdf-corps"); c.scrollTop = y || 0;
  if (neuve || !ov.contains(document.activeElement)) c.focus({ preventScroll: true });
}
function mdFermer() {
  const ov = document.getElementById("mdFeuille"); if (!ov) return;
  mdPile.length = 0; mdTaire(); ov.remove(); document.documentElement.classList.remove("mdf-ouverte");
  const r = mdRetour; mdRetour = null; if (r && r.isConnected && r.focus) r.focus({ preventScroll: true });
}
function mdPrecedent() { if (mdPile.length < 2) { mdFermer(); return; } mdPile.pop(); mdTaire(); mdPeindre(mdActuel().y); }

// Le document affiché, sur papier ou en PDF (choix fait dans la fenêtre d'impression de l'appareil).
function mdImprimer(f) { const t = mdTitre(f.nom); printReport("choice - " + t, [t], `<div class="md-doc md-print papier">${mdToHtml(f.texte)}</div>`); }

// ---- Lecture à voix haute du document affiché ----
const mdParle = () => tts.playing && tts.kind === "text" && tts.docId === MD_VOIX;
function mdTaire() { if (mdParle()) ttsStop(); }
function mdVoix() {
  const h = document.querySelector("#mdFeuille [data-mdf-voix]"), f = mdActuel(); if (!h || !f) return;
  const b = (act, txt, nom) => `<button type="button" class="btn ghost small" data-mdf-lire="${act}" aria-label="${nom}">${txt}</button>`;
  h.innerHTML = !ttsAvailable() || f.etat !== "ok" || !f.texte.trim() ? "" : !mdParle() ? b("play", "🔊", "Écouter")
    : (tts.paused ? b("reprendre", "▶", "Reprendre la lecture") : b("pause", "⏸", "Mettre en pause")) + b("stop", "■", "Arrêter la lecture");
}

document.addEventListener("click", (ev) => {
  const t = ev.target; if (!t || !t.closest) return;
  const ov = t.closest("#mdFeuille");
  if (ov) {
    if (t === ov || t.closest("[data-mdf-fermer]")) { mdFermer(); return; }
    if (t.closest("[data-mdf-retour]")) { mdPrecedent(); return; }
    if (t.closest("[data-mdf-imprimer]")) { mdImprimer(mdActuel()); return; }
    if (t.closest("[data-mdf-encore]")) { mdCharger(mdActuel()); mdPeindre(0); return; }
    if (t.closest("[data-mdf-autoriser]")) { apercuAutoriser(); return; }
    const v = t.closest("[data-mdf-lire]");
    if (v) {
      const a = v.dataset.mdfLire;
      if (a === "pause") ttsPause(); else if (a === "reprendre") ttsResume(); else if (a === "stop") mdTaire(); else ttsStartText(mdToPlain(mdActuel().texte), MD_VOIX, view.section);
      mdVoix(); return;
    }
  }
  // Un lien vers un .md : lu ici. Avec ⌘, Ctrl, Maj ou le bouton du milieu, le lien garde son effet.
  const a = t.closest("a[href]");
  if (!a || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || a.hasAttribute("data-drive")) return;
  if (!/^https:\/\/(drive|docs)\.google\.com\//.test(a.href)) return;
  const id = driveIdOf(a.href), txt = a.textContent.trim();
  const nom = id && (a.dataset.md || mdConnu(id) || (/\.(md|markdown)$/i.test(txt) ? txt : ""));
  if (!nom) return;
  ev.preventDefault(); ev.stopPropagation();
  ouvrirMd({ id, nom, url: a.href });
}, true);
document.addEventListener("keydown", (ev) => {
  if (!mdPile.length) return;
  if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); mdPrecedent(); return; }
  if (ev.key !== "Tab") return;                     // le clavier reste dans la feuille
  const l = [...document.querySelectorAll("#mdFeuille button, #mdFeuille a[href]")], i = l.indexOf(document.activeElement);
  if (l.length && (i < 0 || i === (ev.shiftKey ? 0 : l.length - 1))) { ev.preventDefault(); l[ev.shiftKey ? l.length - 1 : 0].focus(); }
}, true);
if (window.DriveSync && DriveSync.onStatus) DriveSync.onStatus((s) => { if (s === "connecté") mdRelance(); });
