/* Minuteur (v198) : un compte à rebours, 15 minutes par défaut, et trois sonneries au choix.

   Il ne touche à aucune donnée de l'app : ni projet, ni temps passé, ni journal, ni synchronisation. Son état
   reste sur l'appareil où il est lancé (localStorage) et survit à la fermeture de l'app :
     { dur, ends, f } en cours  (dur en secondes, ends : heure de fin en millisecondes, f : fenêtre qui sonnera)
     { dur, left }   en pause   (left : secondes restantes)
     { dur, fini }   terminé    (fini : heure de fin), jusqu'à ce que le message soit fermé
   Fonctions partagées avec app.js : state, save, icon, showModal, closeModal. */

const MN_CLE = "op01_minuteur_simple", MN_REGLAGES = "op01_minuteur_reglages";
const MN_RETARD = 2 * 60000;      // au-delà, l'appareil dormait : on affiche la fin, sans sonner après coup
const MN_RAPPEL = 3600000;        // le message de fin reste affiché une heure
const mnLire = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
const mnGarder = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch (e) {} };

// ---- Les trois sonneries, produites par le navigateur (aucun fichier à charger) ----
// `duree` : durée d'un motif ; `fois` : nombre de répétitions à la fin du minuteur (une seule à l'essai).
// Une note s'éteint doucement ; avec une `forme`, elle est tenue (bip).
function mnNote(ctx, sortie, t, hz, duree, volume, forme) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = forme || "sine"; o.frequency.value = hz;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(volume, t + 0.012); if (forme) g.gain.setValueAtTime(volume, t + duree - 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + duree);
  o.connect(g); g.connect(sortie); o.start(t); o.stop(t + duree + 0.02);
}
const MN_SONS = {
  carillon: { nom: "Carillon", duree: 2.6, fois: 3, jouer: (ctx, s, t) => [659.25, 830.61, 987.77, 1318.51].forEach((hz, i) => { mnNote(ctx, s, t + i * 0.2, hz, 1.7, 0.3); mnNote(ctx, s, t + i * 0.2, hz * 2, 0.8, 0.05); }) },
  cloche: { nom: "Cloche", duree: 3.4, fois: 3, jouer: (ctx, s, t) => [[0.5, 0.2, 4], [1, 0.3, 3.4], [1.19, 0.16, 2.6], [1.71, 0.1, 2], [2, 0.14, 1.7], [2.74, 0.1, 1.2], [3.76, 0.06, 0.7]].forEach(([r, v, d]) => mnNote(ctx, s, t, 392 * r, d, v)) },
  reveil: { nom: "Réveil", duree: 1.5, fois: 6, jouer: (ctx, s, t) => [0, 0.17, 0.34, 0.51].forEach((d) => { mnNote(ctx, s, t + d, 1046.5, 0.12, 0.28, "square"); mnNote(ctx, s, t + d, 2093, 0.12, 0.16, "sine"); }) },
};

let mnReglages = (() => { const r = mnLire(MN_REGLAGES) || {}; return { min: mnBorne(r.min), son: MN_SONS[r.son] ? r.son : "carillon" }; })();
let mnEtat = mnLire(MN_CLE);
const mnFenetre = (() => { const neuf = Math.random().toString(36).slice(2); try { const f = sessionStorage.getItem(MN_CLE) || neuf; sessionStorage.setItem(MN_CLE, f); return f; } catch (e) { return neuf; } })();
function mnBorne(v) { return Math.min(180, Math.max(1, Math.round(Number(v)) || 15)); }
function mnPoser(o) { mnEtat = o; mnGarder(MN_CLE, o); mnMontrer(); }
const mnReste = (now) => { const s = mnEtat; return !s || s.fini ? 0 : Math.max(0, s.ends ? (s.ends - (now || Date.now())) / 1000 : Number(s.left) || 0); };
// 15:00 au départ, 0:01 à la dernière seconde.
function mnHorloge(sec) { const t = Math.max(0, Math.ceil(sec - 0.05)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; }
const mnHeure = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const mnCompte = () => !!(mnEtat && !mnEtat.fini);               // en cours ou en pause
const minuteurBadge = () => (mnCompte() ? mnHorloge(mnReste()) : "");   // menu de gauche

// ---- Départ, pause, reprise, arrêt ----
function minuteurDemarrer() { const dur = mnReglages.min * 60; mnSonPret(); mnTaire(); mnPoser({ dur, ends: Date.now() + dur * 1000, f: mnFenetre }); }
function minuteurPause() { if (mnEtat && mnEtat.ends && mnReste() > 0) mnPoser({ dur: mnEtat.dur, left: mnReste() }); }
function minuteurReprendre() { if (!mnEtat || !mnEtat.left) return; mnSonPret(); mnPoser({ dur: mnEtat.dur, ends: Date.now() + mnEtat.left * 1000, f: mnFenetre }); }
function minuteurArreter() { mnTaire(); mnPoser(null); }

// ---- Chaque seconde ----
function minuteurTick() {
  const now = Date.now();
  if (mnEtat && mnEtat.ends && now >= mnEtat.ends) {
    const fin = mnEtat.ends, fait = { dur: mnEtat.dur, fini: fin };
    const finir = () => { mnPoser(fait); if (Date.now() - fin <= MN_RETARD) { mnSonner(mnReglages.son, MN_SONS[mnReglages.son].fois); mnNotifier(); } };
    // La fenêtre où il a été lancé sonne. Une autre ne prend le relais que si celle-là n'est plus ouverte.
    if (mnEtat.f === mnFenetre) finir();
    else { mnEtat = fait; mnMontrer(); setTimeout(() => { const s = mnLire(MN_CLE); if (s && s.ends === fin) finir(); }, 1500); }
  }
  if (mnEtat && mnEtat.fini && now - mnEtat.fini > MN_RAPPEL) mnPoser(null);
  mnChiffres(now);
}
function mnChiffres(now) {
  if (mnCompte()) {
    const reste = mnReste(now), txt = mnHorloge(reste), part = mnEtat.dur ? reste / mnEtat.dur : 0;
    document.querySelectorAll("[data-mn-reste]").forEach((x) => { if (x.textContent !== txt) x.textContent = txt; });
    document.querySelectorAll("[data-mn-arc]").forEach((x) => x.setAttribute("stroke-dashoffset", (Number(x.dataset.mnArc) * (1 - part)).toFixed(2)));
  }
  const b = document.getElementById("navMinuteur"); if (b) { b.textContent = minuteurBadge(); b.hidden = !mnCompte(); }
  // Titre de l'onglet : le temps restant se lit depuis une autre fenêtre. Un titre posé par un export PDF est laissé tel quel.
  const titre = mnEtat && mnEtat.ends ? minuteurBadge() + " · choice" : mnEtat && mnEtat.fini ? "Terminé · choice" : "choice";
  if (document.title !== titre && /(^|· )choice$/.test(document.title)) document.title = titre;
  mnEcranAllume(!!(mnEtat && mnEtat.ends && document.querySelector("[data-mn-panneau]")));
}

// ---- Affichage : pastille sur tous les écrans, message de fin, fenêtre ----
function mnAnneau(part, taille, trait) {
  const m = taille / 2, r = (taille - trait) / 2, c = 2 * Math.PI * r, rond = `cx="${m}" cy="${m}" r="${r}" fill="none" stroke-width="${trait}"`;
  return `<svg class="mn-anneau" width="${taille}" height="${taille}" viewBox="0 0 ${taille} ${taille}" aria-hidden="true"><circle ${rond} stroke="var(--line)"/>
    <circle ${rond} data-mn-arc="${c.toFixed(2)}" stroke="var(--primary)" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - part)).toFixed(2)}" transform="rotate(-90 ${m} ${m})"/></svg>`;
}
const mnPart = () => (mnCompte() && mnEtat.dur ? mnReste() / mnEtat.dur : 0);
function mnMontrer() {
  let z = document.getElementById("minuteur");
  if (!z) { z = document.createElement("div"); z.id = "minuteur"; document.body.appendChild(z); }
  const s = mnEtat, fin = s && s.fini;
  z.className = fin ? "mn-fin" : s ? "mn-pastille" + (s.ends ? "" : " pause") : "";
  z.innerHTML = fin ? `<strong class="grow" role="status">${icon("check-circle")} Terminé à ${mnHeure(s.fini)}</strong><button class="btn small" data-mn="demarrer">Relancer ${mnReglages.min} min</button>
      <button class="btn ghost small" data-mn="arreter" title="Fermer" aria-label="Fermer">${icon("x")}</button>`
    : s ? `<button data-mn="ouvrir" title="Ouvrir le minuteur">${mnAnneau(mnPart(), 26, 3.5)}<b data-mn-reste>${mnHorloge(mnReste())}</b>${s.ends ? "" : '<span class="muted">En pause</span>'}</button>` : "";
  if (document.querySelector("[data-mn-panneau]")) minuteurOuvrir();
  mnReveil(); mnChiffres(Date.now());
}
function minuteurOuvrir() {
  const s = mnEtat, compte = mnCompte(), tactile = (() => { try { return matchMedia("(pointer: coarse)").matches; } catch (e) { return false; } })();
  const petit = !s ? "" : s.fini ? `terminé à ${mnHeure(s.fini)}` : s.ends ? `fin à ${mnHeure(s.ends)}` : "en pause";
  const html = `<div data-mn-panneau><div class="modal-head"><strong class="grow">Minuteur</strong><button class="btn ghost small" data-modal-close aria-label="Fermer">${icon("x")}</button></div>
    <div class="mn-cadran">${mnAnneau(compte ? mnPart() : s ? 0 : 1, 196, 10)}<div><div class="mn-gros" ${compte ? "data-mn-reste" : "data-mn-duree"}>${mnHorloge(compte ? mnReste() : mnReglages.min * 60)}</div><div class="muted">${petit}</div></div></div>
    <div class="mn-boutons">${!compte ? `<button class="btn" data-mn="demarrer">▶ ${s ? "Relancer" : "Démarrer"}</button>`
      : `${s.ends ? '<button class="btn secondary" data-mn="pause">Pause</button>' : '<button class="btn" data-mn="reprendre">▶ Reprendre</button>'}<button class="btn danger" data-mn="arreter">■ Arrêter</button>`}</div>
    ${compte ? "" : `<label class="mn-opt"><span class="grow">Durée</span><input type="number" min="1" max="180" inputmode="numeric" data-mn-min value="${mnReglages.min}"/> min</label>`}
    <div class="mn-opt mn-sons" role="group" aria-label="Sonnerie"><span class="grow">Sonnerie</span>${Object.keys(MN_SONS).map((k) => `<button class="chip ${k === mnReglages.son ? "active" : ""}" data-mn="son" data-son="${k}" aria-pressed="${k === mnReglages.son}">${MN_SONS[k].nom}</button>`).join("")}</div>
    ${s && s.ends && tactile ? '<div class="muted mn-note">Gardez cette fenêtre ouverte pour que l\'écran reste allumé et que la sonnerie retentisse.</div>' : ""}</div>`;
  const ouvert = document.querySelector("[data-mn-panneau]");
  if (ouvert) ouvert.parentNode.innerHTML = html; else showModal(html);
  document.querySelectorAll("#modalOverlay [data-modal-close]").forEach((x) => x.onclick = () => { closeModal(); mnTaire(); });
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest && ev.target.closest("[data-mn]"); if (!b) return;
  const quoi = b.dataset.mn; ev.stopPropagation();
  if (quoi === "ouvrir") { closeModal(); minuteurOuvrir(); mnChiffres(Date.now()); }
  else if (quoi === "demarrer") minuteurDemarrer();
  else if (quoi === "pause") minuteurPause();
  else if (quoi === "reprendre") minuteurReprendre();
  else if (quoi === "arreter") minuteurArreter();
  else if (quoi === "son") {      // choisir une sonnerie la fait entendre
    mnReglages.son = b.dataset.son; mnGarder(MN_REGLAGES, mnReglages); mnSonPret(); mnSonner(mnReglages.son, 1);
    document.querySelectorAll('[data-mn="son"]').forEach((x) => { const oui = x === b; x.classList.toggle("active", oui); x.setAttribute("aria-pressed", oui); });
  }
});
// La durée se met à jour sur place : redessiner la fenêtre ferait perdre le clic sur « Démarrer » juste après la saisie.
["input", "change"].forEach((type) => document.addEventListener(type, (ev) => {
  const x = ev.target; if (!x || !x.dataset || x.dataset.mnMin === undefined) return;
  if (type === "change") x.value = mnBorne(x.value); else if (!(Number(x.value) >= 1)) return;
  mnReglages.min = mnBorne(x.value); mnGarder(MN_REGLAGES, mnReglages);
  document.querySelectorAll("[data-mn-duree]").forEach((d) => { d.textContent = mnHorloge(mnReglages.min * 60); });
}));

// ---- Son : un navigateur ne laisse sonner une page qu'après un geste ----
// On le prépare au départ, et au premier contact si la page a été rechargée entre-temps.
let mnAudio = null, mnSortie = null;
function mnSonPret() {
  try { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; if (!mnAudio) mnAudio = new A(); if (mnAudio.state !== "running") mnAudio.resume().catch(() => {}); } catch (e) {}
}
document.addEventListener("pointerdown", () => { if (mnEtat && mnEtat.ends && (!mnAudio || mnAudio.state !== "running")) mnSonPret(); }, { capture: true, passive: true });
function mnSonner(nom, fois) {
  try {
    if (!mnAudio) return; mnTaire(); if (mnAudio.state !== "running") mnAudio.resume().catch(() => {});
    mnSortie = mnAudio.createGain(); mnSortie.connect(mnAudio.destination);
    for (let i = 0; i < fois; i++) MN_SONS[nom].jouer(mnAudio, mnSortie, mnAudio.currentTime + 0.05 + i * MN_SONS[nom].duree);
  } catch (e) {}
}
function mnTaire() { const s = mnSortie; mnSortie = null; if (s) try { s.disconnect(); } catch (e) {} }
// Notification du système : si elles sont déjà autorisées, et seulement si l'app n'est pas au premier plan.
function mnNotifier() {
  if (!("Notification" in window) || Notification.permission !== "granted" || (document.visibilityState === "visible" && document.hasFocus())) return;
  const titre = "Minuteur terminé", opts = { body: `${Math.round(((mnEtat && mnEtat.dur) || 0) / 60)} min écoulées`, tag: "minuteur", icon: "icon-192.png" };
  const simple = () => { try { const n = new Notification(titre, opts); n.onclick = () => { try { window.focus(); } catch (e) {} }; } catch (e) {} }, sw = navigator.serviceWorker;
  if (!sw || !sw.getRegistration) { simple(); return; }
  sw.getRegistration().then((r) => (r && r.active ? r.showNotification(titre, Object.assign({ renotify: true, data: { url: "./", section: "minuteur" } }, opts)) : simple())).catch(simple);
}
let mnVerrou = null, mnVerrouVoulu = false;
async function mnEcranAllume(oui) {
  oui = oui && document.visibilityState === "visible";
  if (oui === mnVerrouVoulu) return; mnVerrouVoulu = oui;
  try {
    if (!oui) { const v = mnVerrou; mnVerrou = null; if (v) await v.release(); return; }
    if (!navigator.wakeLock) return;
    const v = await navigator.wakeLock.request("screen");
    if (!mnVerrouVoulu) { v.release(); return; }
    mnVerrou = v; v.addEventListener("release", () => { if (mnVerrou === v) { mnVerrou = null; mnVerrouVoulu = false; } });
  } catch (e) {}
}
// Dans un onglet caché, les minuteries de la page ne passent plus qu'une fois par minute. Celles d'un « worker »
// gardent leur précision : c'est lui qui réveille la page à l'heure dite.
let mnOuvrier = null;
function mnReveil() {
  try {
    const ends = mnEtat && mnEtat.ends;
    if (!mnOuvrier) {
      if (!ends || typeof Worker === "undefined") return;
      mnOuvrier = new Worker(URL.createObjectURL(new Blob(["let t;onmessage=(e)=>{clearTimeout(t);if(e.data>0)t=setTimeout(()=>postMessage(1),e.data)}"], { type: "text/javascript" })));
      mnOuvrier.onmessage = () => minuteurTick();
    }
    mnOuvrier.postMessage(ends ? Math.max(1, ends - Date.now() + 30) : 0);
  } catch (e) { mnOuvrier = null; }
}
// Lancé par app.js une fois les données lues.
function minuteurInit() {
  // La v197 liait le minuteur au temps des projets : une session restée ouverte est retirée, sans temps ajouté.
  let n = 0; state.missions.forEach((m) => (m.entries || []).forEach((e) => { if (e && e.session) { delete e.session; e.timerStartedAt = null; n++; } }));
  if (n) save();
  ["op01_minuteur", "op01_minuteur_dernier"].forEach((k) => mnGarder(k, null));
  mnMontrer(); minuteurTick(); setInterval(minuteurTick, 1000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") minuteurTick(); else mnEcranAllume(false); });
  window.addEventListener("storage", (ev) => { if (ev.key === MN_CLE) { mnEtat = mnLire(MN_CLE); if (!mnEtat || !mnEtat.fini) mnTaire(); mnMontrer(); } });   // autre fenêtre de l'app
}
