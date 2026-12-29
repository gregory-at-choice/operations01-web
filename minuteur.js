/* Minuteur (v197) : le temps de travail découpé en sessions, 15 minutes par défaut.

   Une session n'est pas un second compteur : c'est le chrono du projet (ou d'une tâche) avec une fin.
   Elle vit dans l'élément d'historique qui porte déjà le temps :
     e.timerStartedAt                          départ du chrono, comme avant
     e.session = { dur, endsAt, chain, k }     session en cours (dur en secondes, endsAt en millisecondes)
     e.session = { dur, left, pausedAt, ... }  session en pause (left : secondes restantes)
     e.sessions                                sessions menées à leur terme sur cet élément (donc ce jour-là)
   Elle suit donc la synchronisation : lancée sur le Mac, elle se voit sur l'iPhone.

   Le temps compté s'arrête à endsAt, jamais après : app fermée, téléphone verrouillé ou Mac en veille, une
   session de 15 minutes vaut 15 minutes. N'importe quel appareil peut la clore ; il écrit la même chose que les
   autres (mêmes valeurs, même date endsAt), si bien que la fusion ne compte rien deux fois et qu'un appareil
   qui se réveille tard n'écrase pas ce qui a été fait ailleurs entre-temps.

   La sonnerie et la notification ne concernent que l'appareil où la session a été lancée ou reprise.
   Fonctions partagées avec app.js : state, save, render, startProjectTimer, stopEntry, journal, icônes. */

const MN_REGLAGES_KEY = "op01_minuteur_reglages", MN_ICI_KEY = "op01_minuteur";
const MN_RETARD = 2 * 60000;          // au-delà, l'appareil dormait : ni sonnerie, ni session enchaînée
const MN_PAUSE_MAX = 4 * 3600000;     // une pause plus longue met fin à la session
const MN_SUITE_MAX = 4 * 3600;        // sessions enchaînées : on redemande au bout de 4 heures
const MN_RAPPEL_MAX = 3 * 3600000;    // « Session terminée » reste proposé 3 heures
const mnLire = (k, d) => { try { return Object.assign({}, d, JSON.parse(localStorage.getItem(k) || "null")); } catch (e) { return Object.assign({}, d); } };
const mnGarder = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch (e) {} };

let mnReglages = mnLire(MN_REGLAGES_KEY, { min: 15, chain: false, son: true });
// Ce que cet appareil doit annoncer : { id, mid, taskId, ends, fini }. `ends` : fin attendue (0 en pause).
let mnIci = (() => { const o = mnLire(MN_ICI_KEY, {}); return o.id ? o : null; })();
function mnPoserIci(o) { mnIci = o; mnGarder(MN_ICI_KEY, o); }

const mnMinutes = () => Math.min(180, Math.max(1, Math.round(Number(mnReglages.min)) || 15));
const mnReste = (s, now) => Math.max(0, s.endsAt ? (s.endsAt - (now || Date.now())) / 1000 : Number(s.left) || 0);
// Compte à rebours : 15:00 au départ, 0:01 à la dernière seconde.
function mnHorloge(sec) { const t = Math.max(0, Math.ceil(sec - 0.05)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; }
const mnTitre = (m, e) => e && e.taskId ? `${e.title || "Tâche"} · ${m.title || "Projet"}` : (m.title || "Projet");

// La session à l'écran : en cours ou en pause. S'il y en a deux (deux appareils), la plus récente.
function minuteurActif() {
  let best = null;
  state.missions.forEach((m) => (m.entries || []).forEach((e) => {
    if (!e || !e.session) return;
    const t = e.timerStartedAt || e.session.pausedAt || 0;
    if (!best || t > best.t) best = { m, e, s: e.session, t };
  }));
  return best;
}
// Sessions menées à terme et temps travaillé aujourd'hui, tous projets confondus.
function minuteurBilan() {
  const jour = todayISO(); let n = 0, sec = 0; const par = [];
  state.missions.forEach((m) => {
    let k = 0, s = 0;
    (m.entries || []).forEach((e) => { if (e.date === jour) { k += Number(e.sessions) || 0; s += entryElapsed(e); } });
    n += k; sec += s; if (k) par.push({ m, n: k, s });
  });
  return { n, sec, par: par.sort((a, b) => b.n - a.n) };
}
const mnSessions = (n) => `${n} session${n > 1 ? "s" : ""}`;

// ---- Départ, pause, reprise, arrêt ----
function minuteurDemarrer(mid, taskId) {
  const m = findMission(mid); if (!m) { toast("Choisis d'abord un projet"); return null; }
  mnSonPret();
  state.missions.forEach((x) => (x.entries || []).forEach((e) => { if (e.session) stopEntry(e, x); }));   // une session à la fois
  const suivi = (m.entries || []).find((x) => x.timerStartedAt && x.date === todayISO() && (taskId ? x.taskId === taskId : x.kind === "suivi" && !x.taskId));
  if (suivi) stopEntry(suivi, m);     // chrono déjà lancé au même endroit : son temps est gardé, la session part de zéro
  const e = startProjectTimer(m, taskId || null), now = Date.now(), dur = mnMinutes() * 60;
  e.timerStartedAt = now;
  e.session = { dur, endsAt: now + dur * 1000, chain: !!mnReglages.chain, k: 1 };
  mnPoserIci({ id: e.id, mid: m.id, taskId: taskId || "", ends: e.session.endsAt });
  save(); mnRedessiner(true);
  return e;
}
function minuteurPause() {
  const a = minuteurActif(); if (!a || !a.s.endsAt) return;
  const now = Date.now(); if (now >= a.s.endsAt) { minuteurTick(); return; }
  a.e.accumulatedSeconds = (a.e.accumulatedSeconds || 0) + (now - a.e.timerStartedAt) / 1000; a.e.timerStartedAt = null;
  a.e.session = { dur: a.s.dur, left: (a.s.endsAt - now) / 1000, pausedAt: now, chain: !!a.s.chain, k: a.s.k || 1 };
  if (mnIci && mnIci.id === a.e.id) mnPoserIci(Object.assign({}, mnIci, { ends: 0 }));
  save(); mnRedessiner(true);
}
// Remet le chrono d'un élément en marche : la session en pause reprend où elle en était, sinon chrono simple.
function minuteurRelancer(e, m) {
  const now = Date.now(), s = e.session; e.timerStartedAt = now;
  if (!s || s.endsAt) return;
  e.session = { dur: s.dur, endsAt: now + (Number(s.left) || 0) * 1000, chain: !!s.chain, k: s.k || 1 };
  mnSonPret();
  mnPoserIci({ id: e.id, mid: m.id, taskId: e.taskId || "", ends: e.session.endsAt });
}
function minuteurReprendre() { const a = minuteurActif(); if (!a || a.s.endsAt) return; minuteurRelancer(a.e, a.m); save(); mnRedessiner(true); }
function minuteurArreter() { const a = minuteurActif(); if (!a) return; stopEntry(a.e, a.m); mnPoserIci(null); save(); mnRedessiner(true); }

// Clôt la session d'un élément : le temps travaillé rejoint son total, une session allée au bout est comptée.
function minuteurClore(e, m, at) {
  const s = e.session, t = at || Date.now(), complete = !!s.endsAt && t >= s.endsAt;
  const reste = complete ? 0 : mnReste(s, t);
  if (e.timerStartedAt) e.accumulatedSeconds = (e.accumulatedSeconds || 0) + Math.max(0, Math.min(t, s.endsAt || t) - e.timerStartedAt) / 1000;
  e.timerStartedAt = null; delete e.session;
  if (complete) e.sessions = (Number(e.sessions) || 0) + 1;
  return minuteurJournal(e, m, complete ? s.endsAt : t, s.dur - reste);
}
// Journal de bord : une seule ligne par jour et par projet (ou tâche), tenue à jour — pas une par quart d'heure.
function minuteurJournal(e, m, at, fait) {
  if (!m || (!e.sessions && fait < 30)) return null;
  const id = "mn-" + e.id, total = fmtDuration(e.accumulatedSeconds);
  const text = `${e.title || "Suivi du projet"} · ${e.sessions ? mnSessions(e.sessions) : fmtDuration(fait)} (total ${total})`;
  state.journalEntries = state.journalEntries || [];
  let j = state.journalEntries.find((x) => x.id === id);
  if (!j) { j = { id, missionId: m.id, type: "temps", auto: true, ref: { kind: e.taskId ? "task" : "entry", id: e.taskId || e.id }, createdAt: at }; state.journalEntries.push(j); }
  j.at = new Date(at).toISOString(); j.text = text;
  scheduleJournalWrite(m.id);
  return j;
}
// Clôture automatique : datée de la fin de la session et non de l'instant où l'appareil s'en aperçoit (voir l'en-tête).
function mnDater(m, e, j, at) {
  [["missions:" + m.id + "/" + e.id, e], ["missions:" + m.id, m]].concat(j ? [["journalEntries:" + j.id, j]] : [])
    .forEach(([cle, r]) => { r._t = Math.max(Number(r._t) || 0, at); stampIndex[cle] = sigOf(r); });
}

// ---- Chaque seconde : fins de session, annonces, affichage ----
let mnSignature = "", mnARendre = false;
function minuteurTick() {
  const now = Date.now(); let clos = 0;
  state.missions.forEach((m) => (m.entries || []).forEach((e) => {
    const s = e && e.session; if (!s) return;
    if (!s.endsAt) {      // en pause depuis trop longtemps : la session est abandonnée, son temps est déjà compté
      if (now - (Number(s.pausedAt) || 0) > MN_PAUSE_MAX) { mnDater(m, e, minuteurClore(e, m, s.pausedAt), s.pausedAt); clos++; }
      return;
    }
    if (now < s.endsAt) return;
    const j = minuteurClore(e, m, s.endsAt), k = (Number(s.k) || 1) + 1;
    if (s.chain && now - s.endsAt < MN_RETARD && k * s.dur <= MN_SUITE_MAX) {
      e.timerStartedAt = s.endsAt; e.session = { dur: s.dur, endsAt: s.endsAt + s.dur * 1000, chain: true, k };
    }
    mnDater(m, e, j, s.endsAt); clos++;
  }));
  if (clos) save({ silent: true });
  mnAnnoncer(now);
  mnAfficher(now);
  // L'écran en cours montre peut-être ce chrono : on le redessine, mais jamais pendant une saisie.
  if (mnARendre && !enSaisie()) { mnARendre = false; if (/^(missions|tasks|time)$/.test(view.section)) render(); else renderNav(); }
}
// Fin de la session lancée ici, qu'elle ait été close par cet appareil ou par un autre.
function mnAnnoncer(now) {
  if (!mnIci) return;
  if (mnIci.fini) { if (now - mnIci.fini > MN_RAPPEL_MAX) mnPoserIci(null); return; }
  const m = findMission(mnIci.mid), e = m && findEntry(m, mnIci.id), s = e && e.session;
  if (s && !s.endsAt) { if (mnIci.ends) mnPoserIci(Object.assign({}, mnIci, { ends: 0 })); return; }   // mise en pause ailleurs
  if (s && s.endsAt === mnIci.ends) return;
  const finie = mnIci.ends && mnIci.ends <= now, fin = mnIci.ends;
  if (s) mnPoserIci(Object.assign({}, mnIci, { ends: s.endsAt }));                       // enchaînée, ou reprise ailleurs
  else if (finie && e && now - fin <= MN_RAPPEL_MAX) mnPoserIci(Object.assign({}, mnIci, { fini: fin }));
  else mnPoserIci(null);                                                                   // arrêtée avant la fin
  if (!finie || !e || now - fin > MN_RETARD) return;
  const n = minuteurBilan().n;
  if (mnReglages.son) mnSonner();
  mnNotifier(s ? "La session suivante a commencé" : "Session terminée", `${mnTitre(m, e)} · ${mnSessions(n)} aujourd'hui`);
  if (s) toast(`${mnSessions(n)} aujourd'hui ✓ La suivante a commencé`);
}
function mnRedessiner(tout) { mnSignature = null; mnAfficher(Date.now()); if (tout) render(); }

// ---- Affichage : pastille flottante, « Session terminée », fenêtre, menu, titre de l'onglet ----
function mnAnneau(part, taille, trait) {
  const r = (taille - trait) / 2, c = 2 * Math.PI * r;
  return `<svg class="mn-anneau" width="${taille}" height="${taille}" viewBox="0 0 ${taille} ${taille}" aria-hidden="true"><circle cx="${taille / 2}" cy="${taille / 2}" r="${r}" fill="none" stroke="var(--line)" stroke-width="${trait}"/>
    <circle data-mn-arc="${c.toFixed(2)}" cx="${taille / 2}" cy="${taille / 2}" r="${r}" fill="none" stroke="var(--primary)" stroke-width="${trait}" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - part)).toFixed(2)}" transform="rotate(-90 ${taille / 2} ${taille / 2})"/></svg>`;
}
const mnFini = () => { if (!mnIci || !mnIci.fini) return null; const m = findMission(mnIci.mid); return m ? { m, e: findEntry(m, mnIci.id), at: mnIci.fini, taskId: mnIci.taskId } : null; };
function mnAfficher(now) {
  const a = minuteurActif(), f = a ? null : mnFini();
  const sig = a ? [a.e.id, a.s.endsAt || "pause", a.m.title, a.e.title].join("|") : f ? "fini|" + f.at + "|" + f.m.title : "";
  if (sig !== mnSignature) {
    if (mnSignature || sig) mnARendre = true;
    mnSignature = sig;
    mnPastille(a, f, now); mnReveil(a);
    if (document.querySelector("[data-mn-panneau]")) minuteurOuvrir();
  }
  if (a) {
    const reste = mnReste(a.s, now), txt = mnHorloge(reste), part = a.s.dur ? reste / a.s.dur : 0;
    document.querySelectorAll("[data-mn-reste]").forEach((x) => { if (x.textContent !== txt) x.textContent = txt; });
    document.querySelectorAll("[data-mn-arc]").forEach((x) => { const c = Number(x.dataset.mnArc); x.setAttribute("stroke-dashoffset", (c * (1 - part)).toFixed(2)); });
  }
  const b = document.getElementById("navMinuteur");
  if (b) { b.textContent = a ? mnHorloge(mnReste(a.s, now)) : ""; b.hidden = !a; }
  // Titre de l'onglet : le temps restant se lit depuis une autre fenêtre. Un titre posé par un export PDF est laissé tel quel.
  const titre = a && a.s.endsAt ? mnHorloge(mnReste(a.s, now)) + " · choice" : f ? "Session terminée · choice" : "choice";
  if (document.title !== titre && /(^|· )choice$/.test(document.title)) document.title = titre;
  mnEcranAllume(!!(a && a.s.endsAt && document.querySelector("[data-mn-panneau]")));
}
function mnPastille(a, f, now) {
  let z = document.getElementById("minuteur");
  if (!z) { z = document.createElement("div"); z.id = "minuteur"; document.body.appendChild(z); }
  z.className = f ? "mn-fin" : a ? "mn-pastille" + (a.s.endsAt ? "" : " pause") : "";
  z.innerHTML = a ? `<button data-mn="ouvrir" title="Ouvrir le minuteur">${mnAnneau(a.s.dur ? mnReste(a.s, now) / a.s.dur : 0, 26, 3.5)}<b data-mn-reste>${mnHorloge(mnReste(a.s, now))}</b><span class="mn-nom">${a.s.endsAt ? "" : "En pause · "}${esc(mnTitre(a.m, a.e))}</span></button>`
    : f ? `<div class="grow" role="status"><strong>${icon("check-circle")} Session terminée</strong><div class="mn-nom">${esc(mnTitre(f.m, f.e))} · ${journalTime(new Date(f.at).toISOString())}</div></div>
      <button class="btn small" data-mn="suivante">Session suivante</button><button class="btn ghost small" data-mn="oublier" title="Fermer" aria-label="Fermer">${icon("x")}</button>` : "";
}
// Bandeau d'un projet : le temps restant, à la place du temps écoulé.
function minuteurBandeau(m, e) {
  const s = e.session;
  return `<div class="run-banner mn-bandeau${s.endsAt ? "" : " pause"}">${s.endsAt ? '<span class="run-dot"></span>' : icon("timer")}
      <span class="grow">${esc(e.title || "Suivi du projet")} · ${s.endsAt ? "session en cours" : "session en pause"} · <span class="timer" data-mn-reste>${mnHorloge(mnReste(s))}</span></span>
      ${s.endsAt ? '<button class="btn secondary small" data-mn="pause">Pause</button>' : '<button class="btn small" data-mn="reprendre">Reprendre</button>'}
      <button class="btn danger small" data-stop-entry="${e.id}" data-m="${m.id}">■ Arrêter</button></div>`;
}
const minuteurBouton = (mid, taskId, court) => `<button class="btn secondary${court ? " small" : ""}" data-mn="demarrer" data-m="${mid}"${taskId ? ` data-t="${taskId}"` : ""} title="Chrono qui s'arrête et sonne au bout de ${mnMinutes()} min">${icon("timer")} ${court ? "" : "Session de "}${mnMinutes()} min</button>`;
// Carte de la page Temps.
function minuteurCarte() {
  const a = minuteurActif(), b = minuteurBilan();
  const jour = b.n ? `${mnSessions(b.n)} aujourd'hui · ${fmtDuration(b.sec)} de travail` : "Aucune session aujourd'hui";
  return `<div class="card mn-carte"><span class="mn-ic">${icon("timer")}</span><div class="grow"><strong>${a ? `<span data-mn-reste>${mnHorloge(mnReste(a.s))}</span> · ${esc(mnTitre(a.m, a.e))}` : "Minuteur"}</strong>
      <div class="muted" style="font-size:13px">${jour}</div></div>
      <button class="btn ${a ? "secondary" : ""} small" data-mn="ouvrir">${a ? "Ouvrir" : `Session de ${mnMinutes()} min`}</button></div>`;
}

// ---- Fenêtre du minuteur ----
let mnChoix = null;     // projet et tâche choisis dans la fenêtre
function mnChoixInitial() {
  const d = mnLire("op01_minuteur_dernier", {});
  if (view.section === "missions" && view.detailId && findMission(view.detailId)) return { mid: view.detailId, taskId: "" };
  if (view.section === "tasks" && view.detailId) { const t = state.tasks.find((x) => x.id === view.detailId); if (t && findMission(t.missionId)) return { mid: t.missionId, taskId: t.id }; }
  if (d.mid && findMission(d.mid)) { const t = state.tasks.find((x) => x.id === d.taskId); return { mid: d.mid, taskId: t && !taskDone(t) ? t.id : "" }; }
  const m = state.missions.filter((x) => !missionDone(x)).sort((x, y) => (missionLast(y) || "").localeCompare(missionLast(x) || ""))[0];
  return { mid: m ? m.id : "", taskId: "" };
}
function minuteurOuvrir() {
  const now = Date.now(), a = minuteurActif(), f = a ? null : mnFini(), b = minuteurBilan();
  if (!mnChoix) mnChoix = f ? { mid: f.m.id, taskId: f.taskId } : mnChoixInitial();
  const coche = (cle, lbl, aide) => `<label class="mn-opt"><span class="grow">${lbl}${aide ? `<span class="muted">${aide}</span>` : ""}</span><input type="checkbox" data-mn-opt="${cle}" ${(cle === "chain" && a ? a.s.chain : mnReglages[cle]) ? "checked" : ""}/></label>`;
  const cadran = (part, gros, petit) => `<div class="mn-cadran">${mnAnneau(part, 196, 10)}<div><div class="mn-gros"${a ? " data-mn-reste" : ""}>${gros}</div><div class="muted">${petit}</div></div></div>`;
  let corps;
  if (a) {
    corps = `${cadran(a.s.dur ? mnReste(a.s, now) / a.s.dur : 0, mnHorloge(mnReste(a.s, now)), a.s.endsAt ? `fin à ${journalTime(new Date(a.s.endsAt).toISOString())}` : "en pause")}
      <div class="mn-sujet">${esc(mnTitre(a.m, a.e))}</div>
      <div class="mn-boutons">${a.s.endsAt ? '<button class="btn secondary" data-mn="pause">Pause</button>' : '<button class="btn" data-mn="reprendre">▶ Reprendre</button>'}<button class="btn danger" data-mn="arreter">■ Arrêter</button></div>`;
  } else {
    const actifs = sortMissions(state.missions.filter((m) => !missionDone(m) || m.id === mnChoix.mid));
    const taches = sortTasks(state.tasks.filter((t) => t.missionId === mnChoix.mid && (!taskDone(t) || t.id === mnChoix.taskId)));
    corps = `${f ? `<div class="mn-sujet mn-ok">${icon("check-circle")} Session terminée à ${journalTime(new Date(f.at).toISOString())}</div>` : ""}
      <label class="field"><span>Projet</span><select data-mn-projet>${mnChoix.mid ? "" : '<option value="">Choisir…</option>'}${actifs.map((m) => `<option value="${m.id}" ${m.id === mnChoix.mid ? "selected" : ""}>${esc(m.title || "Sans titre")}</option>`).join("")}</select></label>
      <label class="field"><span>Tâche (facultatif)</span><select data-mn-tache><option value="">Le projet en général</option>${taches.map((t) => `<option value="${t.id}" ${t.id === mnChoix.taskId ? "selected" : ""}>${esc((t.key ? t.key + " · " : "") + (t.title || "Sans titre"))}</option>`).join("")}</select></label>
      <button class="btn mn-go" data-mn="lancer" ${mnChoix.mid ? "" : "disabled"}>▶ ${f ? "Session suivante" : "Démarrer"} · ${mnMinutes()} min</button>
      <label class="mn-opt"><span class="grow">Durée d'une session</span><input type="number" min="1" max="180" step="5" inputmode="numeric" data-mn-min value="${mnMinutes()}"/> min</label>`;
  }
  const autres = state.missions.reduce((l, m) => l.concat(projectRunning(m).filter((e) => !e.session).map((e) => mnTitre(m, e))), []);
  const notif = "Notification" in window && Notification.permission === "default"
    ? '<div class="mn-opt"><span class="grow">Être prévenu quand je suis dans une autre application</span><button class="btn secondary small" data-mn="notifs">Activer</button></div>' : "";
  const html = `<div data-mn-panneau><div class="modal-head"><strong class="grow">Minuteur</strong><button class="btn ghost small" data-modal-close aria-label="Fermer">${icon("x")}</button></div>
    ${corps}
    ${coche("chain", "Enchaîner les sessions", "La suivante démarre toute seule après la sonnerie.")}${coche("son", "Sonner à la fin")}${notif}
    ${a && a.s.endsAt && mnTactile() ? '<div class="muted mn-note">Tant que cette fenêtre est ouverte, l\'écran reste allumé et la sonnerie peut retentir.</div>' : ""}
    ${autres.length ? `<div class="mn-note mn-alerte">Un chrono tourne aussi sur : ${esc(autres.join(", "))}.</div>` : ""}
    <div class="muted mn-note">${b.n ? `Aujourd'hui : ${mnSessions(b.n)} · ${b.par.map((x) => `${esc(x.m.title || "Projet")} ${x.n}`).join(", ")}` : "Le temps de chaque session s'ajoute à celui du projet."}</div></div>`;
  const ouvert = document.querySelector("[data-mn-panneau]"), boite = ouvert ? ouvert.parentNode : null;
  if (boite) boite.innerHTML = html; else showModal(html);
  document.querySelectorAll("#modalOverlay [data-modal-close]").forEach((x) => x.onclick = closeModal);
}
const mnTactile = () => { try { return matchMedia("(pointer: coarse)").matches; } catch (e) { return false; } };

document.addEventListener("click", (ev) => {
  const b = ev.target.closest && ev.target.closest("[data-mn]"); if (!b) return;
  const quoi = b.dataset.mn; ev.stopPropagation();
  const lancer = (mid, tid) => { const e = minuteurDemarrer(mid, tid); if (e) { mnGarder("op01_minuteur_dernier", { mid, taskId: tid || "" }); mnChoix = null; } return e; };
  if (quoi === "ouvrir") { if (!document.querySelector("[data-mn-panneau]")) mnChoix = null; closeModal(); minuteurOuvrir(); mnAfficher(Date.now()); }
  else if (quoi === "demarrer") { if (lancer(b.dataset.m, b.dataset.t)) toast(`Session de ${mnMinutes()} min lancée`); }
  else if (quoi === "lancer") { const c = mnChoix; if (c && c.mid) lancer(c.mid, c.taskId); }
  else if (quoi === "suivante") { const f = mnFini(); if (f) lancer(f.m.id, f.taskId); }
  else if (quoi === "oublier") { mnPoserIci(null); mnRedessiner(false); }
  else if (quoi === "pause") minuteurPause();
  else if (quoi === "reprendre") minuteurReprendre();
  else if (quoi === "arreter") minuteurArreter();
  else if (quoi === "notifs") { try { Promise.resolve(Notification.requestPermission()).then(() => { if (document.querySelector("[data-mn-panneau]")) minuteurOuvrir(); }); } catch (e) {} }
});
document.addEventListener("change", (ev) => {
  const x = ev.target, d = x && x.dataset; if (!d) return;
  if (d.mnProjet !== undefined) { mnChoix = { mid: x.value, taskId: "" }; minuteurOuvrir(); }
  else if (d.mnTache !== undefined) { mnChoix = Object.assign({}, mnChoix, { taskId: x.value }); }
  else if (d.mnMin !== undefined) { mnReglages.min = x.value; mnReglages.min = mnMinutes(); mnGarder(MN_REGLAGES_KEY, mnReglages); minuteurOuvrir(); mnARendre = true; }
  else if (d.mnOpt) {
    mnReglages[d.mnOpt] = x.checked; mnGarder(MN_REGLAGES_KEY, mnReglages);
    if (d.mnOpt === "son" && x.checked) { mnSonPret(); mnSonner(); }     // on entend tout de suite ce que ça donne
    if (d.mnOpt === "chain") { const a = minuteurActif(); if (a) { a.e.session = Object.assign({}, a.s, { chain: x.checked }); save(); } }
  }
});

// ---- Sonnerie, notification, écran allumé, réveil précis ----
// Un navigateur ne laisse sonner une page qu'après un geste : on prépare le son au lancement de la session, et au
// premier contact si la page a été rechargée entre-temps.
let mnSon = null;
function mnSonPret() {
  try { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; if (!mnSon) mnSon = new A(); if (mnSon.state !== "running") mnSon.resume().catch(() => {}); } catch (e) {}
}
document.addEventListener("pointerdown", () => { if (mnReglages.son && mnIci && !mnIci.fini && (!mnSon || mnSon.state !== "running")) mnSonPret(); }, { capture: true, passive: true });
function mnSonner() {
  try {
    if (!mnSon) return; if (mnSon.state !== "running") mnSon.resume().catch(() => {});
    const t0 = mnSon.currentTime + 0.05;
    [[0, 659.25], [0.18, 830.61], [0.36, 987.77], [1.1, 659.25], [1.28, 830.61], [1.46, 987.77]].forEach(([d, hz]) => {
      const o = mnSon.createOscillator(), g = mnSon.createGain(); o.type = "sine"; o.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.32, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.85);
      o.connect(g); g.connect(mnSon.destination); o.start(t0 + d); o.stop(t0 + d + 0.9);
    });
  } catch (e) {}
}
// Notification du système, seulement si l'app n'est pas au premier plan.
function mnNotifier(titre, corps) {
  if (!("Notification" in window) || Notification.permission !== "granted" || (document.visibilityState === "visible" && document.hasFocus())) return;
  const simple = () => { try { const n = new Notification(titre, { body: corps, tag: "minuteur" }); n.onclick = () => { try { window.focus(); } catch (e) {} }; } catch (e) {} };
  const sw = navigator.serviceWorker;
  if (!sw || !sw.getRegistration) { simple(); return; }
  sw.getRegistration().then((r) => (r && r.active ? r.showNotification(titre, { body: corps, tag: "minuteur", renotify: true, icon: "icon-192.png", data: { url: "./", section: "minuteur" } }) : simple())).catch(simple);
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
// gardent leur précision : c'est lui qui réveille la page à la fin de la session.
let mnOuvrier = null;
function mnReveil(a) {
  try {
    if (!mnOuvrier) {
      if (!a || !a.s.endsAt || typeof Worker === "undefined") return;
      const url = URL.createObjectURL(new Blob(["let t;onmessage=(e)=>{clearTimeout(t);if(e.data>0)t=setTimeout(()=>postMessage(1),e.data)}"], { type: "text/javascript" }));
      mnOuvrier = new Worker(url); mnOuvrier.onmessage = () => minuteurTick();
    }
    mnOuvrier.postMessage(a && a.s.endsAt ? Math.max(1, a.s.endsAt - Date.now() + 30) : 0);
  } catch (e) { mnOuvrier = null; }
}
// Lancé par app.js une fois les données lues.
function minuteurInit() {
  minuteurTick(); setInterval(minuteurTick, 1000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") minuteurTick(); else mnEcranAllume(false); });
}
