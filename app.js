/* Operations01 — web app (PWA). Données locales (localStorage) + Google Drive.
   Sections : Missions, Temps, Finances, Contacts, Groupe, Tableau de bord. */
"use strict";

// ----------------------------- Référentiels -----------------------------
const STATUSES = [
  { code: "enCours", label: "En cours", rank: 0 },
  { code: "aDemarrer", label: "À démarrer", rank: 1 },
  { code: "enPause", label: "En pause", rank: 2 },
  { code: "terminee", label: "Terminée", rank: 3 },
];
const statusLabel = (c) => (STATUSES.find((s) => s.code === c) || STATUSES[1]).label;
const statusRank = (c) => (STATUSES.find((s) => s.code === c) || STATUSES[1]).rank;

const KINDS = [
  { code: "note", label: "Note", ic: "📝" }, { code: "email", label: "E-mail", ic: "✉️" },
  { code: "visio", label: "Visio", ic: "🎥" }, { code: "action", label: "Action", ic: "✅" },
  { code: "deliverable", label: "Livrable", ic: "📦" }, { code: "suivi", label: "Suivi du projet", ic: "⏱️" },
];
const kindMeta = (c) => KINDS.find((k) => k.code === c) || KINDS[0];

const ROLES = [{ code: "holding", label: "Holding" }, { code: "filiale", label: "Filiale" }];
const CONTACT_CATS = [
  { code: "client", label: "Client" }, { code: "prospect", label: "Prospect" },
  { code: "financeur", label: "Financeur" }, { code: "partenaire", label: "Partenaire" },
  { code: "fournisseur", label: "Fournisseur" }, { code: "institution", label: "Institution" },
  { code: "concurrent", label: "Concurrent" }, { code: "associe", label: "Associé" },
];
const contactCatLabel = (c) => (CONTACT_CATS.find((x) => x.code === c) || CONTACT_CATS[0]).label;
const DIRECTIONS = [{ code: "recette", label: "Recette" }, { code: "depense", label: "Dépense" }];
const INV_STATUSES = [
  { code: "aEmettre", label: "À émettre" }, { code: "emise", label: "Émise" },
  { code: "aPayer", label: "À payer" }, { code: "payee", label: "Payée" },
];
const invStatusLabel = (c) => (INV_STATUSES.find((x) => x.code === c) || INV_STATUSES[0]).label;
const TASK_STATUSES = [{ code: "aFaire", label: "À faire" }, { code: "enCours", label: "En cours" }, { code: "enAttente", label: "En attente" }, { code: "termine", label: "Terminée" }];
const TASK_PRIORITIES = [["haute", "Haute", "#d23c3c"], ["moyenne", "Moyenne", "#d98c2b"], ["basse", "Basse", "#8e8e93"]];
const TASK_TYPES = [["tache", "Tâche"], ["jalon", "Jalon"], ["bug", "Anomalie"]];

// Version de l'application : affichée dans le menu pour vérifier d'un coup d'œil
// que l'appareil exécute bien la dernière version publiée.
const APP_VERSION = "v192";

// ----------------------------- Données -----------------------------
const STORE_KEY = "operations01";
const STORE_T_KEY = "operations01_t";       // date de la copie de localStorage (voir load)
let stateStamp = 0;                          // date du dernier enregistrement local (strictement croissante)
let state = load();

function blankState() {
  return { companies: [], contacts: [], categories: [], invoices: [], missions: [], tasks: [], actions: [], rendezvous: [], recurrences: [], slots: [], accounts: [], ccaMovements: [], salaries: [], journalEntries: [], pushSubscriptions: [], recordings: [], lexique: [], leave: defaultLeave(), readerOrder: [], readerCurrent: null, pdfOrder: [], pdfCurrent: null, mailboxes: [], mailLinks: {}, notifs: [], notifSeen: {}, evSteps: {}, evEdits: {}, evDecisions: {}, evClassement: {}, evLearn: {}, evRequests: {}, bankRules: [], bankMap: {}, bankSkip: {}, rapDecisions: {}, vipSenders: [], budgets: [], pipelines: [], deals: [], contactIgnore: {}, updatedAt: 0 };
}
// Où sont les données sur l'appareil (v176) : dans IndexedDB (lu par stockage.js avant le lancement de l'app,
// voir ce fichier), et en double dans localStorage quand il a la place. Chaque copie est datée (`t`) : au
// démarrage, la plus récente l'emporte ; à défaut de date (versions ≤ v175), localStorage.
function stockageInitial() { return (window.Stockage && window.Stockage.initial) || {}; }
function load() {
  let ls = null, lsT = 0;
  try { ls = localStorage.getItem(STORE_KEY); lsT = ls ? Number(localStorage.getItem(STORE_T_KEY)) || 0 : 0; } catch (e) { ls = null; }
  const ini = stockageInitial().etat, idb = ini && typeof ini.json === "string" ? ini : null;
  stateStamp = Math.max(lsT, idb ? Number(idb.t) || 0 : 0);
  const copies = idb && (!ls || (Number(idb.t) || 0) > lsT) ? [idb.json, ls] : [ls, idb && idb.json];
  for (const raw of copies) {
    if (!raw) continue;
    try { const o = JSON.parse(raw); if (o && typeof o === "object") return Object.assign(blankState(), o); } catch (e) {}
  }
  return blankState();
}
// `updatedAt` date la dernière modification faite par l'utilisateur : c'est elle
// qui départage deux appareils. Les écritures automatiques (notifications
// calculées en tâche de fond) passent en « silent » pour ne pas la faire
// avancer : sinon un appareil laissé ouvert sur de vieilles données se croirait
// plus récent que les autres et les écraserait.
function save(opts) {
  if (!(opts && opts.silent)) {
    const now = Date.now();
    state.updatedAt = now;
    state.syncT = now;          // dernière modification réelle (jamais avancée par une écriture silencieuse)
    stampChanges(state, now);   // date chaque fiche modifiée (fusion entre appareils)
  }
  storeState();
  if (window.DriveSync && DriveSync.isConnected()) DriveSync.push(state);
}
// Écriture locale de l'état : IndexedDB d'abord (la place ne manque pas), et un double dans localStorage
// tant qu'il tient (Safari : 5 Mo pour tout le site). Un double qui ne tient plus est retiré — une copie
// ancienne ne doit jamais passer pour la bonne — et on n'insiste plus de la session. Un enregistrement local
// impossible ne fait jamais échouer l'action : le Drive reste à jour.
let storeFullWarned = false, lsSansPlace = false;
function storeState() {
  let json;
  try { json = JSON.stringify(state); } catch (e) { reportError(e, "enregistrement local"); return false; }
  const t = stateStamp = Math.max(Date.now(), stateStamp + 1);
  const idb = !!(window.Stockage && window.Stockage.actif());
  if (idb) window.Stockage.ecrire("etat", { t, json });
  if (!lsSansPlace) {
    try { localStorage.setItem(STORE_KEY, json); localStorage.setItem(STORE_T_KEY, String(t)); }
    catch (e) {
      try { localStorage.removeItem(STORE_KEY); localStorage.removeItem(STORE_T_KEY); } catch (e2) {}
      if (idb) lsSansPlace = true;
      else storeFailed(e, "enregistrement local");
    }
  }
  return true;
}
function storeFailed(e, where) {
  reportError(e, where);
  if (!storeFullWarned) { storeFullWarned = true; try { toast("Enregistrement sur l'appareil impossible : les données restent sur le Drive."); } catch (e2) {} }
}
// IndexedDB qui refuse une écriture (disque plein…) : on le signale une fois, et localStorage reprend le relais
// s'il en a la place.
const idbFailed = {};
if (window.Stockage && window.Stockage.surEchec) window.Stockage.surEchec((e, cle) => {
  if (cle === "etat") {
    lsSansPlace = false;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); localStorage.setItem(STORE_T_KEY, String(stateStamp)); }
    catch (e2) { try { localStorage.removeItem(STORE_KEY); localStorage.removeItem(STORE_T_KEY); } catch (e3) {} }
  }
  if (idbFailed[cle]) return;
  idbFailed[cle] = true;
  if (cle === "etat") storeFailed(e, "enregistrement sur l'appareil (IndexedDB)");
  else reportError(e, "enregistrement de la base de synchronisation (IndexedDB)");
});
// L'état venant de Drive (fusionné avec le nôtre) devient l'état courant.
function adoptRemote(remote, why) {
  state = Object.assign(blankState(), remote);
  storeState();
  rebuildStampIndex(state);
  render(); renderNotifBell();
  if (why) toast(why);
}

// ----------------------------- Synchronisation entre appareils -----------------------------
// Chaque appareil garde une copie de l'état tel qu'il l'a vu sur Drive pour la
// dernière fois (la « base »). Quand un autre appareil a écrit entre-temps, on
// ne choisit plus un état entier : on fusionne fiche par fiche, à trois voies
// (base, local, distant). Une fiche n'a changé que d'un côté → ce côté gagne ;
// changée des deux côtés → la plus récemment modifiée (`_t`) gagne. Un état
// distant qui ne fait que « revenir en arrière » (vieille copie poussée par un
// appareil resté fermé) est reconnu à ses dates et ne fait rien perdre.
const BASE_KEY = "operations01_base";
// ---- Lexique : noms propres que Whisper et le résumé écorchent (« Drotech » → Drotek). ----
// Les corrections sont appliquées à l'affichage de toute transcription (texte, résumé, décisions,
// actions, questions), aux entrées de journal et tâches déjà créées, et exportées au Mac mini
// (relais v18, clé `lexique`) qui les donne à Whisper (initial_prompt) et au résumé.
const DEFAULT_LEXIQUE = [["Drotech", "Drotek"]];
const lexiqueEntries = () => DEFAULT_LEXIQUE.map(([faux, juste]) => ({ faux, juste, builtin: true })).concat((state.lexique || []).filter((e) => e && e.faux && e.juste));
const lexiqueRegex = (faux) => new RegExp("(^|[^\\p{L}\\p{N}])(" + faux.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")(?![\\p{L}\\p{N}])", "giu");
function applyLexique(text, entries) {
  if (typeof text !== "string" || !text) return text;
  (entries || lexiqueEntries()).forEach((e) => { text = text.replace(lexiqueRegex(e.faux), (m, pre, w) => pre + (w === w.toUpperCase() && w.length > 2 ? e.juste.toUpperCase() : e.juste)); });
  return text;
}
const SYNC_COLLECTIONS = ["companies", "contacts", "categories", "invoices", "missions", "tasks", "actions", "rendezvous", "recurrences", "slots", "accounts", "ccaMovements", "salaries", "mailboxes", "notifs", "bankRules", "vipSenders", "budgets", "pipelines", "deals", "journalEntries", "pushSubscriptions", "recordings", "lexique"];
const SYNC_NESTED = { missions: "entries" };
const SYNC_MAPS = ["mailLinks", "notifSeen", "evSteps", "evEdits", "evDecisions", "evClassement", "evLearn", "evRequests", "evRequested", "livraisonsVues", "bankMap", "bankSkip", "contactIgnore", "rapDecisions"];
const sigOf = (r) => JSON.stringify(r, (k, v) => (k === "_t" ? undefined : v));
// La base vit dans IndexedDB depuis la v176 ; localStorage ne sert plus que si IndexedDB manque. Une base qui
// n'a pas pu être enregistrée est retirée : une base périmée fausserait la prochaine fusion (voir mergeStates).
let syncBase = (() => {
  const ini = stockageInitial().base;
  let json = ini && typeof ini.json === "string" ? ini.json : null;
  if (!json) { try { json = localStorage.getItem(BASE_KEY); } catch (e) { json = null; } }
  try { return json ? JSON.parse(json) : null; } catch (e) { return null; }
})();
function setSyncBase(obj) {
  let json;
  try { json = typeof obj === "string" ? obj : JSON.stringify(obj); syncBase = JSON.parse(json); }   // copie : l'état ne la modifie pas en place
  catch (e) { return; }
  if (window.Stockage && window.Stockage.actif()) {
    window.Stockage.ecrire("base", { t: Date.now(), json });
    try { localStorage.removeItem(BASE_KEY); } catch (e) {}
  } else {
    try { localStorage.setItem(BASE_KEY, json); } catch (e) { try { localStorage.removeItem(BASE_KEY); } catch (e2) {} }
  }
}
// Index des signatures au dernier enregistrement : sert à repérer les fiches
// modifiées pour les dater.
let stampIndex = {};
function eachRecord(st, fn) {
  SYNC_COLLECTIONS.forEach((k) => (st[k] || []).forEach((r) => {
    if (!r || !r.id) return;
    fn(k + ":" + r.id, r);
    const nk = SYNC_NESTED[k];
    if (nk) (r[nk] || []).forEach((e) => { if (e && e.id) fn(k + ":" + r.id + "/" + e.id, e); });
  }));
  ((st.leave && st.leave.adjustments) || []).forEach((a) => { if (a && a.id) fn("leave:" + a.id, a); });
}
function rebuildStampIndex(st) { stampIndex = {}; eachRecord(st, (key, r) => { stampIndex[key] = sigOf(r); }); }
function stampChanges(st, now) {
  const next = {};
  eachRecord(st, (key, r) => { const s = sigOf(r); next[key] = s; if (stampIndex[key] !== s) r._t = now; });
  stampIndex = next;
}
// Anciennes versions : le drapeau « déplié » était enregistré dans l'élément ; on l'oublie.
state.missions.forEach((m) => (m.entries || []).forEach((e) => { if (e && "_open" in e) delete e._open; }));
rebuildStampIndex(state);
// « Avancement » d'une fiche sans date (écrite par une ancienne version de
// l'app) : le temps ne fait que s'accumuler, une tâche ne fait qu'avancer, une
// action se clôt… Entre deux copies non datées, la plus avancée est la plus
// récente ; à égalité, le local.
const TASK_RANK = { aFaire: 0, enAttente: 1, enCours: 2, termine: 3 };
function legacyScore(kind, r) {
  if (!r) return -1;
  if (kind === "entries") return (r.accumulatedSeconds || 0) + (r.timerStartedAt ? 0.5 : 0);
  if (kind === "tasks") return (TASK_RANK[r.status] || 0) * 1000 + (Number(r.progress) || 0);
  if (kind === "actions") return r.closed ? 1 : 0;
  if (kind === "missions") return (r.entries || []).reduce((s, e) => s + (e.accumulatedSeconds || 0), 0);
  return 0;
}
function mergeList(base, local, remote, ctx, kind, nestedKey) {
  const index = (arr) => { const m = {}; (arr || []).forEach((r) => { if (r && r.id) m[r.id] = r; }); return m; };
  const B = index(base), L = index(local), R = index(remote);
  const out = [], seen = {};
  const order = [].concat((local || []).map((r) => r && r.id), (remote || []).map((r) => r && r.id)).filter(Boolean);
  const tOf = (r) => (r && r._t) || 0;
  // Un distant sans aucune date (ancienne version de l'app, ou copie jamais
  // enregistrée) ne peut pas prouver qu'une suppression est récente.
  const legacyRemote = !(ctx.remote.syncT > 0);
  order.forEach((id) => {
    if (seen[id]) return; seen[id] = 1;
    const b = B[id], l = L[id], r = R[id];
    let pick;
    if (!l && !r) return;
    if (l && r && sigOf(l) === sigOf(r)) pick = l;
    else {
      const localChanged = b ? (!l || sigOf(l) !== sigOf(b)) : !!l;
      const remoteChanged = b ? (!r || sigOf(r) !== sigOf(b)) : !!r;
      if (!localChanged && remoteChanged) {
        // Le distant a bougé. Sauf s'il ne fait que revenir en arrière par rapport
        // à ce que nous avions déjà vu (vieille copie) : dans ce cas on garde le local.
        let stale = false;
        if (!r) stale = legacyRemote || (ctx.remote.syncT || 0) < tOf(b);
        else if (tOf(b)) stale = tOf(r) < tOf(b);
        else stale = !tOf(r) && legacyScore(kind, r) < legacyScore(kind, b);
        pick = stale ? l : r;
      } else if (localChanged && !remoteChanged) pick = l;
      else if (!l) pick = tOf(r) > (ctx.local.syncT || 0) ? r : undefined;        // supprimé ici, modifié là-bas
      else if (!r) pick = legacyRemote || tOf(l) > (ctx.remote.syncT || 0) ? l : undefined; // modifié ici, supprimé là-bas
      else {
        // Modifié des deux côtés : la fiche la plus récente l'emporte (à défaut
        // de dates, la plus avancée, puis le local), et ses sous-éléments
        // (temps d'un projet) sont fusionnés à leur tour.
        const localWins = tOf(l) !== tOf(r) ? tOf(l) > tOf(r) : legacyScore(kind, l) >= legacyScore(kind, r);
        pick = Object.assign({}, localWins ? l : r);
        if (nestedKey) pick[nestedKey] = mergeList(b && b[nestedKey], l[nestedKey], r[nestedKey], ctx, nestedKey);
      }
    }
    if (pick !== undefined) out.push(pick);
  });
  return out;
}
function mergeMap(base, local, remote) {
  base = base || {}; local = local || {}; remote = remote || {};
  const out = Object.assign({}, remote);
  Object.keys(local).forEach((k) => { if (JSON.stringify(local[k]) !== JSON.stringify(base[k])) out[k] = local[k]; });
  Object.keys(base).forEach((k) => { if (!(k in local) && JSON.stringify(remote[k]) === JSON.stringify(base[k])) delete out[k]; });
  return out;
}
function mergeStates(base, local, remote) {
  base = base || {}; local = local || {}; remote = remote || {};
  // La base doit être un ancêtre de la copie locale. Une copie locale plus ancienne que la base (son
  // enregistrement a échoué — stockage plein — ou l'app a été fermée avant) n'a rien que le Drive n'ait déjà :
  // la comparer à la base ferait passer ses anciennes versions pour des modifications, et ses fiches absentes
  // pour des suppressions. Elle sert alors elle-même de base : le Drive l'emporte partout où il diffère.
  if ((Number(local.syncT) || 0) < (Number(base.syncT) || 0)) base = local;
  const ctx = { local, remote };
  const out = Object.assign(blankState(), remote);
  SYNC_COLLECTIONS.forEach((k) => { out[k] = mergeList(base[k], local[k], remote[k], ctx, k, SYNC_NESTED[k]); });
  SYNC_MAPS.forEach((k) => { out[k] = mergeMap(base[k], local[k], remote[k]); });
  // Congés : réglages = côté modifié (local prioritaire), ajustements fusionnés.
  // v159 : un appareil neuf (réglages par défaut, mois de départ = mois courant, solde 0) n'écrase
  // jamais des réglages existants : c'est ce qui remettait le compteur de congés à zéro à chaque
  // nouvel appareil ou nouveau profil de navigateur.
  const leaveDefaultLike = (lv) => !lv || ((Number(lv.initialBalance) || 0) === 0 && !(lv.adjustments || []).length && (lv.monthlyCredit == null || Number(lv.monthlyCredit) === 20) && (lv.weeklyQuota == null || Number(lv.weeklyQuota) === 40) && (lv.hoursPerDay == null || Number(lv.hoursPerDay) === 8));
  const localTouched = base.leave ? JSON.stringify(local.leave) !== JSON.stringify(base.leave) : !leaveDefaultLike(local.leave);
  const localWins = localTouched && !(leaveDefaultLike(local.leave) && remote.leave && !leaveDefaultLike(remote.leave));
  const lv = Object.assign({}, remote.leave || {}, localWins ? (local.leave || {}) : {});
  lv.adjustments = mergeList((base.leave || {}).adjustments, (local.leave || {}).adjustments, (remote.leave || {}).adjustments, ctx, "adjustments");
  out.leave = lv;
  ["readerOrder", "readerCurrent", "pdfOrder", "pdfCurrent"].forEach((k) => {
    out[k] = JSON.stringify(local[k]) !== JSON.stringify(base[k]) ? local[k] : remote[k];
  });
  out.updatedAt = Math.max(local.updatedAt || 0, remote.updatedAt || 0);
  out.syncT = Math.max(local.syncT || 0, remote.syncT || 0);
  return out;
}
// À la connexion : on fusionne l'état distant avec le nôtre, puis on écrit le
// résultat s'il diffère de ce qui est sur Drive.
function applyRemote(remote) {
  if (!remote) { DriveSync.push(state); return; }
  const merged = mergeStates(syncBase, state, remote);
  state = Object.assign(blankState(), merged);
  // L'état d'abord, la base ensuite : si l'app est fermée entre les deux, la base enregistrée reste plus
  // ancienne que l'état (fusion juste), jamais l'inverse.
  storeState();
  setSyncBase(remote);
  rebuildStampIndex(state);
  if (sigOf(state) !== sigOf(remote)) DriveSync.push(state);
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ----------------------------- Utilitaires -----------------------------
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}
// ----------------------------- Icônes (SVG en ligne, trait fin, couleur courante) -----------------------------
// Remplacent les émojis dans l'interface : rendu identique sur tous les appareils, teinte héritée du texte.
const ICONS = {
  columns: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 5L2 7"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  tray: '<path d="M12 3v12"/><path d="m8 11 4 4 4-4"/><path d="M8 5H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-4"/>',
  folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
  "check-circle": '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m22 4-10 10.01-3-3"/>',
  ticket: '<path d="M2 9a3 3 0 0 1 0 6v3a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-3a3 3 0 0 1 0-6V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2M13 17v2M13 11v2"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  "calendar-days": '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01"/>',
  "calendar-check": '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="m9 16 2 2 4-4"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  euro: '<path d="M4 10h12M4 14h9"/><path d="M19 6a7.7 7.7 0 0 0-5.2-2A7.9 7.9 0 0 0 6 12c0 4.4 3.5 8 7.8 8 2 0 3.8-.8 5.2-2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  "file-text": '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m4.93-15.07 1.41-1.41M4.93 19.07l1.41-1.41M2 12h2M20 12h2m-3.66 5.66 1.41 1.41M4.93 4.93l1.41 1.41"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4M12 17h.01"/>',
  message: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  whatsapp: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/><path d="M9 8.6c.2 1.6.9 3.1 2 4.3 1.2 1.1 2.7 1.8 4.3 2l1.2-1.3-1.9-1.1-1 .7a5.3 5.3 0 0 1-1.9-1.9l.7-1-1.1-1.9z" fill="currentColor" stroke="none"/>',
  "message-square": '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  smartphone: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',
  feather: '<path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z"/><path d="M16 8 2 22M17.5 15H9"/>',
  newspaper: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8M15 18h-5M10 6h8v4h-8V6Z"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
  lightbulb: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6M10 22h4"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  star: '<path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>',
  paperclip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  edit: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10a7 7 0 0 1-14 0"/><path d="M12 17v5M8 22h8"/>',
  "panel-open": '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/>',
  "panel-close": '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/>',
  sparkles: '<path d="m12 3 1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3Z"/>'
};
function icon(name, cls) {
  const d = ICONS[name] || ICONS.check;
  return `<svg class="i${cls ? " " + cls : ""}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}
const euros = (v) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(v || 0);
function fmtDuration(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}min`;
  if (m > 0) return `${m}min ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}
function fmtDate(iso) { if (!iso) return "—"; const d = new Date(iso + (iso.length <= 10 ? "T12:00:00" : "")); return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }); }
// Date locale au format AAAA-MM-JJ (toISOString donnerait la date UTC : à
// Paris, un lundi 00:00 deviendrait le dimanche).
const localISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const todayISO = () => localISO(new Date());
const parseDate = (iso) => (iso ? new Date(iso + "T12:00:00") : null);
function validURL(u) { try { return !!new URL(u).protocol; } catch (e) { return false; } }

const companyName = (id) => { const c = state.companies.find((x) => x.id === id); return c ? c.name : ""; };
const contactName = (c) => `${c.firstName || ""} ${c.lastName || ""}`.trim() || "Sans nom";

// ----------------------------- Finances (calculs) -----------------------------
const invTTC = (v) => (v.amount || 0) * (1 + (v.vatRate || 0) / 100);
// ---- Immobilisations et amortissements ----
// Un achat durable (ordinateur, mobilier, véhicule, logiciel…) n'est pas une charge de l'exercice : il sort du
// compte de résultat et y revient par fractions, les dotations aux amortissements. L'écriture porte alors
// amort = { years, start } : amortissement linéaire sur `years` années à compter de la mise en service `start`,
// au prorata du temps en mois de 30 jours (année de 360 jours). La base amortie est le montant HT de l'écriture ;
// l'exercice est l'année civile. Tout se calcule en centimes : la somme des dotations est exactement la base.
const DOTATIONS = "Dotations aux amortissements", IMMOS = "Immobilisations (achats amortis)";
const invImmo = (v) => !!(v && v.amort && v.direction === "depense" && Number(v.amort.years) > 0 && (v.amount || 0) > 0);
const amortStart = (v) => { const d = String((v.amort && v.amort.start) || v.startDate || "").slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : ""; };
// Amortissement cumulé à la fin du mois m de l'année y (m = 12 : fin de l'exercice), en centimes.
function amortCents(v, y, m) {
  const s = invImmo(v) ? amortStart(v) : ""; if (!s) return 0;
  const jours = (y - +s.slice(0, 4)) * 360 + (m - +s.slice(5, 7)) * 30 + 31 - Math.min(30, +s.slice(8, 10));
  const duree = Math.round(Number(v.amort.years) * 360), base = Math.round((v.amount || 0) * 100);
  return jours <= 0 ? 0 : jours >= duree ? base : Math.round(base * jours / duree);
}
// Dernier exercice pris en compte quand aucune période n'est choisie (« Tout ») : celui en cours, ou plus tard si des écritures sont datées au-delà.
const amortHorizon = () => state.invoices.reduce((t, v) => Math.max(t, +String(v.startDate || "").slice(0, 4) || 0), new Date().getFullYear());
// Dotation d'une écriture sur une période : un mois (m de 1 à 12), l'exercice entier (m = 0), ou tout (y = 0).
function amortDotation(v, y, m) {
  if (!y) return amortCents(v, amortHorizon(), 12) / 100;
  return (amortCents(v, y, m || 12) - (m > 1 ? amortCents(v, y, m - 1) : amortCents(v, y - 1, 12))) / 100;
}
// Total des dotations de la période, toutes immobilisations confondues.
const dotations = (y, m) => state.invoices.reduce((t, v) => t + (invImmo(v) ? Math.round(amortDotation(v, y, m) * 100) : 0), 0) / 100;
// Plan d'amortissement d'une écriture, exercice par exercice : dotation, cumul, valeur nette.
function amortPlan(v) {
  const s = invImmo(v) ? amortStart(v) : "", out = []; if (!s) return out;
  const base = Math.round((v.amount || 0) * 100);
  for (let y = +s.slice(0, 4), avant = 0; avant < base && out.length < 80; y++) { const c = amortCents(v, y, 12); out.push({ year: y, dotation: (c - avant) / 100, cumul: c / 100, net: (base - c) / 100 }); avant = c; }
  return out;
}
// Nature d'une écriture : celle de sa catégorie. Un achat immobilisé est hors résultat (seules ses dotations y entrent).
// Une catégorie sans nom n'en est pas une : l'écriture est « à catégoriser ». Le compte de résultat (resultat.js) affine.
// Nature d'une catégorie. La TVA reversée à l'État (ou remboursée par lui) est toujours hors résultat, quelle que
// soit la nature enregistrée sur une copie ancienne.
function catNature(c) { return c && normName(c.name) === "TVA" ? "bilan" : (c && c.nature) || "charge"; }
function invNature(v) { if (invImmo(v)) return "bilan"; const cat = v.categoryName ? state.categories.find((c) => c.name === v.categoryName) : null; return cat ? catNature(cat) : (v.direction === "recette" ? "produit" : "charge"); }
function invCashDate(v) {
  if (v.status === "payee" && v.paymentDate) return parseDate(v.paymentDate);
  if (v.hasDueDate && v.dueDate) return parseDate(v.dueDate);
  return parseDate(v.startDate) || new Date();
}
const invSigned = (v) => (v.direction === "recette" ? 1 : -1) * invTTC(v);
// Une facture réglée par un associé ne fait pas bouger la trésorerie de la société :
// elle alimente le compte courant d'associé.
const paidByAssociate = (v) => v.payMode === "associe";
const companyAccounts = (cid) => state.accounts.filter((a) => a.companyId === cid);
function accountBalance(a, now) {
  const d0 = parseDate(a.balanceDate) || new Date(0);
  let s = a.initialBalance || 0;
  state.invoices.filter((v) => v.accountId === a.id && !paidByAssociate(v)).forEach((v) => { const d = invCashDate(v); if (d > d0 && d <= now) s += invSigned(v); });
  return s;
}
function companyBalance(c, now) {
  const cb = parseDate(c.cashBalanceDate) || new Date(0);
  let s = c.initialCashBalance || 0;
  // factures de la société non rattachées à un compte précis (et non payées par un associé)
  state.invoices.filter((v) => v.companyId === c.id && !paidByAssociate(v) && !v.accountId)
    .forEach((v) => { const d = invCashDate(v); if (d > cb && d <= now) s += invSigned(v); });
  companyAccounts(c.id).forEach((a) => { s += accountBalance(a, now); });
  return s;
}
function treasuryEntities() { return state.companies.filter((c) => (c.initialCashBalance || 0) !== 0 || companyAccounts(c.id).length || state.invoices.some((v) => v.companyId === c.id)); }
function treasuryNow(now) { return treasuryEntities().reduce((t, c) => t + companyBalance(c, now), 0); }
function treasuryProjected(now, days) {
  const limit = new Date(now.getTime() + days * 86400000);
  let base = treasuryNow(now);
  state.invoices.filter((v) => v.companyId && !paidByAssociate(v)).forEach((v) => { const d = invCashDate(v); if (d > now && d <= limit) base += invSigned(v); });
  return base;
}
// ---- Compte courant d'associé ----
// Solde positif = la société doit de l'argent à l'associé.
function associates() {
  const asso = state.contacts.filter((c) => c.category === "associe");
  return asso.length ? asso : state.contacts;
}
// Virement entre la société et un associé dont le relevé dit lui-même qu'il touche le compte courant
// (« MOTIF: Remboursement CCA », « Apport compte courant »…) : il entre dans le solde sans confirmation. Il est
// calculé, jamais enregistré, pour qu'aucun appareil ne puisse le compter deux fois. Un mouvement saisi qui porte
// la même opération le remplace ; « Ce n'est pas le compte courant » (décision va:non) l'en retire.
const MOTIF_CCA = /\bC\.?C\.?A\b|\bCOMPTES? COURANTS?\b/i;
// Mouvement saisi à la main, sans opération du relevé, qui annonce ce virement : même sens, même montant au centime,
// à une semaine près (un remboursement fait avant que le relevé du mois soit importé). Le virement du relevé ne s'y
// ajoute pas : il est déjà compté. Un mouvement saisi n'annonce qu'un virement (« pris »).
function ccaSaisiPour(op, associateId, pris) {
  const kind = op.montant < 0 ? "remboursement" : "apport", c = Math.round(Math.abs(op.montant) * 100), t = op.date ? parseDate(op.date).getTime() : NaN;
  const m = state.ccaMovements.find((x) => !x.bankOpId && x.kind === kind && (!associateId || x.associateId === associateId) && !(pris && pris.has(x.id))
    && Math.round((x.amount || 0) * 100) === c && x.date && Math.abs(parseDate(x.date).getTime() - t) <= 7 * 86400000) || null;
  if (m && pris) pris.add(m.id);
  return m;
}
function ccaVirementsReleve() {
  if (typeof banqueOps !== "function" || typeof rapMotif !== "function") return [];
  const dec = state.rapDecisions || {}, deja = new Set(state.ccaMovements.map((m) => m.bankOpId).filter(Boolean)), out = [], pris = new Set();
  banqueOps().slice().sort((x, y) => String(x.date || "").localeCompare(String(y.date || ""))).forEach((op) => {
    if (!/VIR/i.test(op.nature || "") || deja.has(op.id) || dec["va:" + op.id] === "non") return;
    const motif = rapMotif(op); if (!MOTIF_CCA.test(motif)) return;
    const a = bankAssociateOf(op); if (!a) return;
    if (ccaSaisiPour(op, a.id, pris)) return;
    out.push({ id: "op:" + op.id, date: op.date, associateId: a.id, companyId: bankCompanyFor(op._compte, op._titulaire), kind: op.montant < 0 ? "remboursement" : "apport",
      amount: Math.abs(op.montant), notes: (op.montant < 0 ? "Virement à l'associé" : "Virement de l'associé") + " — " + motif, bankOpId: op.id, releve: true });
  });
  return out;
}
const ccaMouvements = () => state.ccaMovements.concat(ccaVirementsReleve());
// Date d'une dépense au compte courant : celle du paiement par l'associé (un billet payé en décembre pour un vol
// d'avril y entre en décembre).
const ccaDateDe = (v) => v.paymentDate || v.startDate || "";
// Solde constaté (« solde ») : à cette date, le compte courant de l'associé dans cette société vaut ce montant, tout
// compris (solde arrêté avec l'associé ou par l'expert-comptable). Ce qui est daté de ce jour ou avant y est inclus :
// seul ce qui suit s'y ajoute. Par société, seul le plus récent compte.
function ccaSoldesConstates(associateId) {
  const out = {};
  state.ccaMovements.filter((m) => m.kind === "solde" && m.associateId === associateId && m.date).forEach((m) => { const k = m.companyId || ""; if (!out[k] || m.date > out[k].date) out[k] = m; });
  return out;
}
const ccaCompris = (S, companyId, date) => { const s = S[companyId || ""]; return s && date && date <= s.date ? s : null; };
function ccaBalance(associateId, companyId) {
  const S = ccaSoldesConstates(associateId); let s = 0;
  state.invoices.filter((v) => paidByAssociate(v) && v.associateId === associateId && (!companyId || v.companyId === companyId))
    .forEach((v) => { if (!ccaCompris(S, v.companyId, ccaDateDe(v))) s += (v.direction === "depense" ? 1 : -1) * invTTC(v); });
  ccaMouvements().filter((m) => m.associateId === associateId && (!companyId || m.companyId === companyId))
    .forEach((m) => {
      if (m.kind === "solde") { if (S[m.companyId || ""] === m) s += m.amount || 0; return; }
      if (!ccaCompris(S, m.companyId, m.date)) s += (m.kind === "remboursement" ? -1 : 1) * (m.amount || 0);
    });
  return s;
}
const CCA_KIND_LABELS = { apport: "Apport", remboursement: "Remboursement", ouverture: "Solde d'ouverture", solde: "Solde constaté" };
function ccaLines(associateId, companyId) {
  const lines = [], S = ccaSoldesConstates(associateId);
  state.invoices.filter((v) => paidByAssociate(v) && v.associateId === associateId && (!companyId || v.companyId === companyId))
    .forEach((v) => { const d = ccaDateDe(v); lines.push({ date: d, label: v.title || "Facture", detail: companyName(v.companyId), amount: (v.direction === "depense" ? 1 : -1) * invTTC(v), kind: v.direction === "depense" ? "Avance (facture)" : "Encaissement", invoiceId: v.id, compris: ccaCompris(S, v.companyId, d) }); });
  ccaMouvements().filter((m) => m.associateId === associateId && (!companyId || m.companyId === companyId))
    .forEach((m) => lines.push({ date: m.date || "", label: m.notes || (CCA_KIND_LABELS[m.kind] || "Mouvement"), detail: companyName(m.companyId),
      amount: m.kind === "solde" ? m.amount || 0 : (m.kind === "remboursement" ? -1 : 1) * (m.amount || 0), kind: CCA_KIND_LABELS[m.kind] || "Autre",
      solde: m.kind === "solde", compris: m.kind === "solde" ? (S[m.companyId || ""] !== m ? S[m.companyId || ""] : null) : ccaCompris(S, m.companyId, m.date),
      movementId: m.releve ? null : m.id, opId: m.releve ? m.bankOpId : null }));
  // Le plus récent d'abord ; un solde constaté passe avant les mouvements du même jour, qu'il comprend.
  return lines.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.solde ? 1 : 0) - (a.solde ? 1 : 0));
}
const recettes = () => state.invoices.filter((v) => v.direction === "recette");
const depenses = () => state.invoices.filter((v) => v.direction === "depense");
const sumAmount = (arr) => arr.reduce((t, v) => t + (v.amount || 0), 0);

// ----------------------------- Navigation -----------------------------
const SECTIONS = [
  { id: "search", label: "Recherche", ic: icon("search"), fn: renderSearch },
  { id: "relances", label: "Relances", ic: icon("mail"), fn: renderRelances },
  { id: "atraiter", label: "À traiter", ic: icon("tray"), fn: renderATraiterHub },
  { id: "missions", label: "Projets", ic: icon("folder"), fn: renderMissions },
  { id: "tasks", label: "Tâches", ic: icon("check-circle"), fn: renderTasks },
  { id: "rendezvous", label: "Planning", ic: icon("calendar"), fn: renderPlanningHub },
  { id: "time", label: "Temps", ic: icon("clock"), fn: renderTime },
  { id: "finances", label: "Finances", ic: icon("euro"), fn: renderFinances },
  { id: "contacts", label: "Contacts", ic: icon("users"), fn: renderContacts },
  { id: "pipelines", label: "Pipelines", ic: icon("columns"), fn: renderPipelines },
  { id: "groupe", label: "Groupe", ic: icon("building"), fn: renderGroupe },
  { id: "reader", label: "Documents", ic: icon("book"), fn: renderDocuments },
  { id: "reunions", label: "Réunions", ic: icon("mic"), fn: renderReunions },
].sort((a, b) => a.label.localeCompare(b.label, "fr", { sensitivity: "base" }));   // rubriques par ordre alphabétique
const HOME_SECTION = "missions";
let view = { section: HOME_SECTION, detailId: null };
function go(section) {
  if (section === "planning") { section = "rendezvous"; if (planningTab === "rdv") planningTab = "grille"; }
  if (section === "dashboard") { section = "finances"; financeTab = "tableau"; }   // ancien « Tableau de bord » : celui des Finances
  if (section === "actions") { section = "atraiter"; atTab = "actions"; }
  view = { section, detailId: null }; render();
}
function openDetail(section, id) {
  if (section === "actions") { section = "atraiter"; atTab = "actions"; id = "action:" + id; }   // les actions vivent dans « À traiter »
  view = { section, detailId: id }; render();
}
// « À traiter » regroupe les messages classés par le Mac mini et les actions (documents ou informations à recevoir).
let atTab = "messages";
function renderATraiterHub() {
  const did = String(view.detailId || "");
  if (did.indexOf("action:") === 0) return renderActionDetail(did.slice(7));
  if (view.detailId) return renderATraiter();
  const nOpen = state.actions.filter((a) => !a.closed).length, nNew = eventsNew().length;
  const chips = [["messages", `Messages${nNew ? ` <span class="kb-count">${nNew}</span>` : ""}`], ["actions", `Actions${nOpen ? ` <span class="kb-count">${nOpen}</span>` : ""}`]]
    .map(([id, lbl]) => `<button class="chip ${atTab === id ? "active" : ""}" data-attab="${id}">${lbl}</button>`).join("");
  const body = atTab === "actions"
    ? renderActions().replace('<div class="page-title grow" style="margin:0">Actions</div>', '<span class="grow"></span>')
    : renderATraiter().replace('<div class="page-title grow" style="margin:0">À traiter</div>', '<span class="grow"></span>');
  return `<div class="page-title">À traiter</div><div class="chip-row" style="margin-bottom:12px">${chips}</div>${body}`;
}

// ----------------------------- Rendu -----------------------------
function render() {
  const content = document.getElementById("content");
  if (view.section === "pdftools") { view.section = "reader"; docTab = "outils"; }   // ancienne rubrique « Outils PDF »
  if (view.section === "planning") { view.section = "rendezvous"; if (planningTab === "rdv") planningTab = "grille"; }   // ancienne rubrique « Planning »
  if (view.section === "dashboard") { view.section = "finances"; financeTab = "tableau"; }
  if (view.section === "actions") { view.section = "atraiter"; atTab = "actions"; if (view.detailId && String(view.detailId).indexOf("action:") !== 0) view.detailId = "action:" + view.detailId; }
  if (tts.playing && tts.kind === "text" ? view.section !== tts.section : tts.playing && !(view.section === "reader" && docTab === "lecteur" && ((tts.kind === "md" && reader.kind === "md" && state.readerCurrent === tts.docId) || (tts.kind === "pdf" && reader.kind === "pdf" && state.pdfCurrent === tts.docId)))) ttsStop(true);
  const sec = SECTIONS.find((s) => s.id === view.section) || SECTIONS.find((s) => s.id === HOME_SECTION);
  // Une erreur dans le dessin d'un écran ne doit jamais figer l'app : on l'affiche
  // (message + où), on la garde en mémoire (menu Plus → « Dernière erreur ») et
  // les autres écrans restent accessibles.
  // Saisie en cours dans la zone de note du journal : on la retrouve au même endroit après le redessin
  // (le texte lui-même est restauré depuis le brouillon conservé sur l'appareil).
  const ae0 = document.activeElement, keepNote = ae0 && ae0.dataset && ae0.dataset.jnText !== undefined ? { sel: [ae0.selectionStart, ae0.selectionEnd], top: ae0.scrollTop } : null;
  try {
    renderNav();
    content.innerHTML = sec.fn();
    wire();
    apercuHydrate(content);
    renderNotifBell();
    applyFocus(content);
    if (keepNote) { const ta = content.querySelector("[data-jn-text]"); if (ta) { try { ta.focus({ preventScroll: true }); ta.setSelectionRange(keepNote.sel[0], keepNote.sel[1]); ta.scrollTop = keepNote.top; } catch (e) {} } }
  } catch (e) {
    reportError(e, "affichage de « " + sec.label + " »");
    try { renderNav(); } catch (e2) {}
    content.innerHTML = renderErrorCard(e, sec);
    content.querySelectorAll("[data-err-retry]").forEach((b) => b.onclick = () => render());
    content.querySelectorAll("[data-err-home]").forEach((b) => b.onclick = () => go(HOME_SECTION));
    content.querySelectorAll("[data-err-details]").forEach((b) => b.onclick = showErrorPanel);
  }
}
// ----------------------------- Erreurs : jamais silencieuses -----------------------------
// Sur iPhone il n'y a pas de console : les erreurs sont mémorisées sur l'appareil
// (5 dernières) et consultables dans le menu « Plus », avec un bouton « Copier »
// pour les transmettre.
const ERR_KEY = "op01_errors";
const errorLog = () => { try { return JSON.parse(localStorage.getItem(ERR_KEY) || "[]") || []; } catch (e) { return []; } };
function reportError(e, where) {
  const msg = e && e.message ? e.message : String(e);
  const stack = (e && e.stack ? String(e.stack) : "").split("\n").slice(0, 6).join("\n");
  const entry = { t: new Date().toISOString(), v: APP_VERSION, where: where || "", msg, stack, section: view && view.section, ua: (typeof navigator !== "undefined" && navigator.userAgent || "").slice(0, 120) };
  try { localStorage.setItem(ERR_KEY, JSON.stringify([entry].concat(errorLog()).slice(0, 5))); } catch (e2) {}
  try { console.error("[choice]", where, e); } catch (e2) {}
  return entry;
}
function clearErrors() { try { localStorage.removeItem(ERR_KEY); } catch (e) {} }
// Le menu ne signale que les erreurs de la version en cours : une erreur corrigée par une mise à jour ne doit pas
// continuer d'alarmer (elle reste lisible dans « Dernières erreurs »).
const erreursVersion = () => errorLog().filter((x) => x && x.v === APP_VERSION);
function errorReportText() {
  return errorLog().map((x) => `${x.t} · ${x.v} · ${x.where}\n${x.msg}\n${x.stack}\n${x.ua}`).join("\n\n");
}
function renderErrorCard(e, sec) {
  const msg = e && e.message ? e.message : String(e);
  return `<div class="page-title">${esc(sec.label)}</div>
    <div class="card" style="border-left:4px solid #d9534f">
      <div style="font-weight:600;margin-bottom:6px">Cet écran n'a pas pu s'afficher</div>
      <div class="muted" style="font-size:14px;margin-bottom:10px">Erreur : <code>${esc(msg)}</code></div>
      <div class="inline" style="flex-wrap:wrap;gap:8px">
        <button class="btn small" data-err-retry>Réessayer</button>
        <button class="btn ghost small" data-err-home>Revenir à l'accueil</button>
        <button class="btn ghost small" data-err-details>Détails à transmettre</button></div></div>`;
}
function showErrorPanel() {
  const list = errorLog();
  showModal(`<div class="modal-head"><strong class="grow">Dernières erreurs</strong><button class="btn ghost small" data-modal-close>${icon("x")}</button></div>
    ${list.length ? `<pre style="white-space:pre-wrap;font-size:12px;max-height:50vh;overflow:auto;background:var(--bg,#f4f6f6);padding:10px;border-radius:10px">${esc(errorReportText())}</pre>` : `<div class="muted">Aucune erreur enregistrée.</div>`}
    <div class="inline" style="gap:8px;margin-top:10px;flex-wrap:wrap">
      ${list.length ? `<button class="btn small" data-err-copy>Copier</button><button class="btn ghost small" data-err-clear>Effacer</button>` : ""}</div>`);
  document.querySelectorAll("[data-modal-close]").forEach((b) => b.onclick = closeModal);
  const cp = document.querySelector("[data-err-copy]");
  if (cp) cp.onclick = () => { const txt = errorReportText(); const done = () => { cp.textContent = "Copié ✓"; }; if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, () => prompt("Copie ce texte :", txt)); else prompt("Copie ce texte :", txt); };
  const cl = document.querySelector("[data-err-clear]"); if (cl) cl.onclick = () => { clearErrors(); closeModal(); };
}
if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("error", (ev) => { reportError(ev.error || new Error(ev.message || "erreur"), "script" + (ev.filename ? " " + String(ev.filename).split("/").pop() + ":" + ev.lineno : "")); });
  window.addEventListener("unhandledrejection", (ev) => { reportError(ev.reason || new Error("promesse rejetée"), "tâche de fond"); });
}
// Compteur affiché à droite de chaque entrée du menu (null = rien).
function navCount(id) {
  const today = todayISO();
  if (id === "relances") {
    let n = missingReceipts().length;
    if (mailData) n += (mailData.unread || []).length + (mailData.relance || []).length + (mailData.nouveau || []).length + (mailData.rdvPrep || []).length;
    return n || null;
  }
  if (id === "atraiter") return eventsNew().length || null;
  if (id === "missions") return state.missions.filter((m) => (m.statusCode || "aDemarrer") !== "terminee").length || null;
  if (id === "tasks") return state.tasks.filter((t) => (t.status || "aFaire") !== "termine").length || null;
  if (id === "actions") return state.actions.filter((a) => !a.closed).length || null;
  if (id === "rendezvous") return (state.rendezvous.filter((r) => (r.date || "9999") >= today).length
    + calendar.events.filter((e) => e.date >= today).length) || null;   // Planning : rendez-vous et événements à venir
  if (id === "planning") return (state.slots.filter((s) => s.date === today).length
    + calendar.events.filter((e) => e.date === today).length) || null;
  if (id === "time") { const t = weekWorkedSeconds(); return t > 0 ? fmtDurationShort(t) : null; }
  return null;
}
function weekWorkedSeconds() {
  const { start, end } = weekInterval(new Date());
  let total = 0;
  state.missions.forEach((m) => (m.entries || []).forEach((e) => {
    const d = e.date ? new Date(e.date + "T12:00:00") : null;
    if (d && d >= start && d < end) total += entryElapsed(e);
  }));
  return total;
}
function fmtDurationShort(sec) {
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h > 0 ? `${h}h${m > 0 ? String(m).padStart(2, "0") : ""}` : `${m}min`;
}
// Le menu est aussi redessiné par des tâches de fond (pastilles) : une erreur là
// ne doit pas remonter jusqu'au navigateur.
function renderNav() {
  try { renderNavInner(); } catch (e) { reportError(e, "menu"); }
}
function renderNavInner() {
  const sidebar = document.getElementById("sidebar");
  sidebar.querySelectorAll(".nav-item").forEach((n) => n.remove());
  const driveBar = document.getElementById("driveBar");
  SECTIONS.forEach((s) => {
    const b = document.createElement("button");
    b.className = "nav-item" + (s.id === view.section ? " active" : "");
    const n = navCount(s.id);
    const dot = (s.id === "missions" || s.id === "time") && anyTimerRunning() ? '<span class="run-dot" title="Chronomètre en cours"></span>' : "";
    b.innerHTML = `<span class="ic">${s.ic}</span> <span class="nav-lbl">${esc(s.label)}</span>${dot}${n != null ? `<span class="nav-count" id="navCount-${s.id}">${esc(String(n))}</span>` : ""}`;
    b.onclick = () => go(s.id);
    sidebar.insertBefore(b, driveBar);
  });
  // Mobile : quatre onglets principaux et un bouton « Plus » qui ouvre la liste
  // complète (façon barre d'onglets iOS), au lieu d'une barre qui défile.
  const tabbar = document.getElementById("tabbar");
  tabbar.innerHTML = "";
  const tabBtn = (s) => {
    const b = document.createElement("button");
    b.className = s.id === view.section ? "active" : "";
    const n = navCount(s.id);
    b.innerHTML = `<span class="ic">${s.ic}${n != null ? `<span class="tab-count">${esc(String(n))}</span>` : ""}</span>${esc(s.label)}`;
    b.onclick = () => go(s.id);
    return b;
  };
  MOBILE_TABS.forEach((id) => { const s = SECTIONS.find((x) => x.id === id); if (s) tabbar.appendChild(tabBtn(s)); });
  const more = document.createElement("button");
  const inMore = SECTIONS.some((s) => s.id === view.section && MOBILE_TABS.indexOf(s.id) === -1);
  more.className = "tab-more" + (inMore ? " active" : "");
  more.id = "tabBell";
  more.onclick = showMoreSheet;
  tabbar.appendChild(more);
  renderMoreBadge();
  applySidebarMode();
}
const MOBILE_TABS = ["atraiter", "missions", "rendezvous", "tasks"];   // même ordre alphabétique que le menu
function renderMoreBadge() {
  const more = document.getElementById("tabBell"); if (!more) return;
  const n = notifCount();
  // Pastille orange si Drive demande une reconnexion (la barre latérale est masquée sur mobile).
  const reauth = window.DriveSync && DriveSync.isConnected() && DriveSync.needsAuth();
  more.innerHTML = `<span class="ic">${icon("more")}${n ? `<span class="tab-count">${n}</span>` : reauth ? `<span class="tab-count warn" title="Reconnexion Drive nécessaire">!</span>` : ""}</span>Plus`;
}
// Feuille « Plus » : toutes les sections, plus les notifications.
function showMoreSheet() {
  const n = notifCount();
  const items = SECTIONS.map((s) => `<button class="sheet-item${s.id === view.section ? " active" : ""}" data-sheet-go="${s.id}">
      <span class="ic">${s.ic}</span><span class="grow">${esc(s.label)}</span>${navCount(s.id) != null ? `<span class="nav-count">${esc(String(navCount(s.id)))}</span>` : ""}</button>`).join("");
  showModal(`<div class="modal-head"><strong class="grow">Menu</strong><button class="btn ghost small" data-modal-close>${icon("x")}</button></div>
    <button class="sheet-item" data-sheet-notifs><span class="ic">${icon("bell")}</span><span class="grow">Notifications</span>${n ? `<span class="nav-count">${n}</span>` : ""}</button>
    <div class="sheet-grid">${items}</div>
    ${driveSheetRow()}
    <div class="sheet-foot"><span class="muted" style="font-size:13px">Version ${APP_VERSION}</span><button class="btn ghost small" data-sheet-backups>${icon("archive")} Sauvegardes</button><button class="btn ghost small" data-sheet-update>${icon("refresh")} Mettre à jour</button></div>
    ${erreursVersion().length ? `<div class="sheet-foot" style="border-top:0;padding-top:0"><button class="btn ghost small" data-sheet-errors style="color:#d9534f">${icon("alert")} Dernière erreur : ${esc(erreursVersion()[0].msg.slice(0, 60))}</button></div>` : ""}`);
  document.querySelectorAll("[data-modal-close]").forEach((b) => b.onclick = closeModal);
  const se = document.querySelector("[data-sheet-errors]"); if (se) se.onclick = () => { closeModal(); showErrorPanel(); };
  document.querySelectorAll("[data-sheet-go]").forEach((b) => b.onclick = () => { closeModal(); go(b.dataset.sheetGo); });
  const nb = document.querySelector("[data-sheet-notifs]"); if (nb) nb.onclick = () => { closeModal(); showNotifPanel(); };
  const bk = document.querySelector("[data-sheet-backups]"); if (bk) bk.onclick = () => { closeModal(); openBackups(); };
  const up = document.querySelector("[data-sheet-update]"); if (up) up.onclick = () => forceUpdate();
  // Drive : « Reconnecter » / « Se connecter », comme dans la barre latérale (masquée sur mobile).
  const rc = document.querySelector("[data-sheet-reconnect]"); if (rc) rc.onclick = () => { closeModal(); reconnectDrive(); };
  const cn = document.querySelector("[data-sheet-connect]"); if (cn) cn.onclick = () => { closeModal(); connectDrive(); };
}
// Ligne « Drive » de la feuille « Plus » : état + bouton de (re)connexion.
function driveSheetRow() {
  const cfgOk = window.OPERATIONS01_CONFIG && OPERATIONS01_CONFIG.googleClientId;
  if (!cfgOk) return "";
  const connected = window.DriveSync && DriveSync.isConnected();
  if (!connected) return `<div class="sheet-drive"><span class="ic">${icon("cloud")}</span><span class="grow"><strong>Drive</strong> <span class="muted">non connecté</span></span><button class="btn small" data-sheet-connect>Se connecter</button></div>`;
  const reauth = DriveSync.needsAuth();
  const src = document.getElementById("driveStatus");
  const status = reauth ? "reconnexion nécessaire" : (src ? src.textContent : "synchronisé");
  return `<div class="sheet-drive${reauth ? " warn" : ""}"><span class="ic">${icon("cloud")}</span><span class="grow"><strong>Drive</strong> <span class="muted">${esc(status)}</span></span><button class="btn ${reauth ? "" : "ghost"} small" data-sheet-reconnect>Reconnecter</button></div>`;
}
// Ordinateur : barre latérale repliable en rail d'icônes (préférence mémorisée).
const SIDEBAR_KEY = "op01_sidebar";
let sidebarMode = (() => { try { return localStorage.getItem(SIDEBAR_KEY) || "rail"; } catch (e) { return "rail"; } })();
function applySidebarMode() {
  const app = document.querySelector(".app"); if (!app) return;
  app.classList.toggle("rail", sidebarMode === "rail");
  const t = document.getElementById("sideToggle");
  if (t) { t.innerHTML = icon(sidebarMode === "rail" ? "panel-open" : "panel-close"); t.title = sidebarMode === "rail" ? "Déplier le menu" : "Replier le menu"; t.onclick = toggleSidebar; }
}
function toggleSidebar() {
  sidebarMode = sidebarMode === "rail" ? "full" : "rail";
  try { localStorage.setItem(SIDEBAR_KEY, sidebarMode); } catch (e) {}
  applySidebarMode();
}
// Menu « ⋯ » regroupant des actions secondaires (visible sur mobile, où la place manque).
function moreMenu(inner) {
  return `<details class="more mob-only"><summary class="btn secondary small" title="Plus d'actions">⋯</summary><div class="more-pop">${inner}</div></details>`;
}
function stub(name) {
  return `<div class="page-title">${esc(name)}</div><div class="center-empty">Cette section arrivera dans une prochaine version.</div>`;
}
function companySelect(bind, current) {
  const opts = ['<option value="">Aucune</option>'].concat(
    state.companies.map((c) => `<option value="${c.id}" ${c.id === current ? "selected" : ""}>${esc(c.name || "Sans nom")}</option>`)
  ).join("");
  return `<select data-bind="${bind}" data-rerender>${opts}</select>`;
}

// ----------------------------- Lecteur Markdown -----------------------------
// Conversion Markdown → HTML sans librairie externe.
// Le contenu du fichier est ÉCHAPPÉ avant tout traitement : aucun HTML ni script
// présent dans le document ne peut s'exécuter.
// Polices proposées au lecteur. Chaque pile prévoit des substituts : si la police
// n'est pas installée sur l'appareil, le navigateur retombe sur une équivalente.
const MD_FONTS = [
  // Serif — lecture longue
  { code: "newyork", group: "Serif", label: "New York", css: "ui-serif, 'New York', 'Times New Roman', serif" },
  { code: "charter", group: "Serif", label: "Charter", css: "Charter, 'Bitstream Charter', 'Charis SIL', Georgia, serif" },
  { code: "baskerville", group: "Serif", label: "Baskerville", css: "Baskerville, 'Baskerville Old Face', 'Libre Baskerville', Georgia, serif" },
  { code: "hoefler", group: "Serif", label: "Hoefler Text", css: "'Hoefler Text', 'Times New Roman', Times, serif" },
  { code: "times", group: "Serif", label: "Times New Roman", css: "'Times New Roman', Times, serif" },
  // Sans serif
  { code: "avenir", group: "Sans serif", label: "Avenir Next", css: "'Avenir Next', Avenir, 'Segoe UI', Roboto, sans-serif" },
  { code: "optima", group: "Sans serif", label: "Optima", css: "Optima, Candara, 'Segoe UI', sans-serif" },
  { code: "futura", group: "Sans serif", label: "Futura", css: "Futura, 'Century Gothic', 'Trebuchet MS', sans-serif" },
  { code: "gill", group: "Sans serif", label: "Gill Sans", css: "'Gill Sans', 'Gill Sans MT', Calibri, sans-serif" },
  { code: "verdana", group: "Sans serif", label: "Verdana", css: "Verdana, Geneva, sans-serif" },
  { code: "tahoma", group: "Sans serif", label: "Tahoma", css: "Tahoma, Geneva, Verdana, sans-serif" },
  // Monospace
  { code: "menlo", group: "Monospace", label: "Menlo", css: "Menlo, ui-monospace, SFMono-Regular, Consolas, monospace" },
  { code: "monaco", group: "Monospace", label: "Monaco", css: "Monaco, Menlo, ui-monospace, Consolas, monospace" },
  { code: "courier", group: "Monospace", label: "Courier New", css: "'Courier New', Courier, monospace" },
];
const MD_BGS = [
  { code: "blanc", label: "Blanc", bg: "#ffffff" },
  { code: "sepia", label: "Sépia", bg: "#f6ecd9" },
  { code: "gris", label: "Gris clair", bg: "#eef1f2" },
  { code: "vert", label: "Vert pâle", bg: "#e9f1e8" },
  { code: "nuit", label: "Nuit", bg: "#141a1e" },
];
const READER_KEY = "operations01_reader";   // préférences d'affichage (propres à l'appareil)
const READER_CACHE = "operations01_readercache"; // copie locale des documents (lecture hors ligne)
const READER_MAX = 4.5 * 1024 * 1024;
function readerDefaults() { return { kind: "md", font: "newyork", bg: "blanc", customBg: "", size: 17, pdfZoom: 1 }; }
let reader = loadReader();
let readerLib = loadCache();      // [{id, name, size}] connus
let readerBusy = false;           // chargement Drive en cours
let readerFetched = false;        // liste déjà demandée au Drive (évite de la redemander en boucle quand elle est vide)
function loadReader() {
  try {
    const r = JSON.parse(localStorage.getItem(READER_KEY) || "null");
    if (r) return Object.assign(readerDefaults(), { kind: r.kind, font: r.font, bg: r.bg, customBg: r.customBg, size: r.size, pdfZoom: r.pdfZoom });
  } catch (e) {}
  return readerDefaults();
}
function saveReader() { try { localStorage.setItem(READER_KEY, JSON.stringify(reader)); } catch (e) {} }
// Cache local : { docs:[{id,name,size}], texts:{id:contenu} }
function loadCache() {
  try { const c = JSON.parse(localStorage.getItem(READER_CACHE) || "null"); if (c && Array.isArray(c.docs)) return c; } catch (e) {}
  return { docs: [], texts: {} };
}
function saveCache() {
  try { localStorage.setItem(READER_CACHE, JSON.stringify(readerLib)); }
  catch (e) { readerLib.texts = {}; try { localStorage.setItem(READER_CACHE, JSON.stringify(readerLib)); } catch (e2) {} }
}
// L'ordre de lecture et le document courant sont dans l'état synchronisé (petits),
// les documents eux-mêmes sont des fichiers Drive séparés.
function readerOrder() { return Array.isArray(state.readerOrder) ? state.readerOrder : (state.readerOrder = []); }
function orderedDocs() {
  const ord = readerOrder();
  return [...readerLib.docs].sort((a, b) => {
    const ia = ord.indexOf(a.id), ib = ord.indexOf(b.id);
    if (ia > -1 && ib > -1) return ia - ib;
    if (ia > -1) return -1;
    if (ib > -1) return 1;
    return (a.name || "").localeCompare(b.name || "", "fr");
  });
}
const currentDoc = () => orderedDocs().find((d) => d.id === state.readerCurrent) || null;
function fmtSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1).replace(".", ",") + " Mo" : Math.max(1, Math.round(n / 1024)) + " ko"; }
// Récupère la liste depuis le Drive (les documents suivent d'un appareil à l'autre).
async function refreshDocs(force) {
  if (!(window.DriveSync && DriveSync.isConnected())) return;
  if (readerBusy) return;
  readerBusy = true; readerFetched = true; if (view.section === "reader") render();
  try {
    const docs = await DriveSync.listDocs();
    loadLivraisons(false);
    // Les journaux de bord des projets (fichiers au nom lisible, hors préfixe) sont ajoutés à la liste.
    state.missions.forEach((m) => { const j = m.journal; if (j && j.fileId && !docs.some((d) => d.id === j.fileId)) docs.push({ id: j.fileId, name: j.name || `Journal de bord – ${m.title || "Projet"}`, size: 0, journal: true }); });
    const texts = {};
    docs.forEach((d) => { if (readerLib.texts[d.id]) texts[d.id] = readerLib.texts[d.id]; });
    readerLib = { docs, texts };
    saveCache();
  } catch (e) {}
  readerBusy = false;
  if (view.section === "reader") render();
}
// Contenu d'un document : cache local, sinon téléchargement depuis le Drive.
async function ensureDocText(id) {
  if (readerLib.texts[id] != null) return readerLib.texts[id];
  if (!(window.DriveSync && DriveSync.isConnected())) return null;
  readerBusy = true; if (view.section === "reader") render();
  try {
    const txt = await DriveSync.readDoc(id);
    if (JSON.stringify(readerLib).length + txt.length < READER_MAX) readerLib.texts[id] = txt;
    else readerLib.texts[id] = txt;   // gardé en mémoire même si le cache déborde
    saveCache();
  } catch (e) {}
  readerBusy = false;
  if (view.section === "reader") render();
  return readerLib.texts[id] != null ? readerLib.texts[id] : null;
}
// Texte lisible (clair ou foncé) selon la luminance du fond.
function textOn(bg) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(bg).trim());
  if (!m) return "#14201f";
  const n = parseInt(m[1], 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? "#14201f" : "#e8efee";
}
// ----------------------------- Formules (LaTeX → MathML) -----------------------------
// MathML est le format mathématique natif des navigateurs : rendu typographique
// correct, aucune librairie externe, et impression/PDF propres.
const TEX_SYM = {
  alpha:"α",beta:"β",gamma:"γ",delta:"δ",epsilon:"ε",varepsilon:"ε",zeta:"ζ",eta:"η",theta:"θ",vartheta:"ϑ",
  iota:"ι",kappa:"κ",lambda:"λ",mu:"μ",nu:"ν",xi:"ξ",pi:"π",rho:"ρ",sigma:"σ",tau:"τ",upsilon:"υ",
  phi:"φ",varphi:"φ",chi:"χ",psi:"ψ",omega:"ω",
  Gamma:"Γ",Delta:"Δ",Theta:"Θ",Lambda:"Λ",Xi:"Ξ",Pi:"Π",Sigma:"Σ",Upsilon:"Υ",Phi:"Φ",Psi:"Ψ",Omega:"Ω",
  infty:"∞",partial:"∂",nabla:"∇",forall:"∀",exists:"∃",emptyset:"∅",varnothing:"∅",
  ell:"ℓ",hbar:"ℏ",Re:"ℜ",Im:"ℑ",aleph:"ℵ",degree:"°",prime:"′"
};
const TEX_OP = {
  cdot:"⋅",times:"×",div:"÷",pm:"±",mp:"∓",ast:"∗",star:"⋆",circ:"∘",bullet:"∙",
  leq:"≤",le:"≤",geq:"≥",ge:"≥",neq:"≠",ne:"≠",approx:"≈",equiv:"≡",sim:"∼",simeq:"≃",cong:"≅",
  propto:"∝",ll:"≪",gg:"≫",subset:"⊂",supset:"⊃",subseteq:"⊆",supseteq:"⊇",in:"∈",notin:"∉",ni:"∋",
  cup:"∪",cap:"∩",setminus:"∖",wedge:"∧",vee:"∨",neg:"¬",oplus:"⊕",otimes:"⊗",
  rightarrow:"→",to:"→",leftarrow:"←",leftrightarrow:"↔",Rightarrow:"⇒",Leftarrow:"⇐",Leftrightarrow:"⇔",
  mapsto:"↦",implies:"⟹",iff:"⟺",cdots:"⋯",ldots:"…",dots:"…",vdots:"⋮",ddots:"⋱",
  sum:"∑",prod:"∏",coprod:"∐",int:"∫",iint:"∬",iiint:"∭",oint:"∮",bigcup:"⋃",bigcap:"⋂",
  sqrt:"√",angle:"∠",perp:"⊥",parallel:"∥",therefore:"∴",because:"∵",pm2:"±"
};
const TEX_BIG = { sum:1, prod:1, coprod:1, int:1, iint:1, iiint:1, oint:1, bigcup:1, bigcap:1, lim:1 };
const TEX_FUN = ["arcsin","arccos","arctan","sinh","cosh","tanh","sin","cos","tan","cot","sec","csc",
  "log","ln","exp","lim","max","min","sup","inf","det","dim","gcd","arg","deg","ker","Pr"];
const TEX_ACCENT = { hat:"^", bar:"‾", vec:"→", tilde:"~", dot:"˙", ddot:"¨", widehat:"^", overline:"‾" };
const TEX_SPACE = { ",":"0.17em", ":":"0.22em", ";":"0.28em", quad:"1em", qquad:"2em", "!":"-0.17em" };
const mesc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function texTokenize(src) {
  const ts = []; let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "\\") {
      const m = /^\\([a-zA-Z]+|.)/.exec(src.slice(i));
      if (!m) { i++; continue; }
      ts.push({ t: "cmd", v: m[1] }); i += m[0].length; continue;
    }
    if (/[0-9]/.test(c)) { const m = /^[0-9]+(\.[0-9]+)?/.exec(src.slice(i)); ts.push({ t: "num", v: m[0] }); i += m[0].length; continue; }
    if (/[a-zA-Z]/.test(c)) { ts.push({ t: "id", v: c }); i++; continue; }
    if (c === "{" || c === "}" || c === "^" || c === "_") { ts.push({ t: c }); i++; continue; }
    ts.push({ t: "op", v: c }); i++;
  }
  return ts;
}
// Analyse une suite de jetons jusqu'à « } » (ou la fin) et renvoie du MathML.
function texParse(ts, pos, stopAtBrace) {
  const out = [];
  let i = pos;
  const readAtom = () => {
    const tk = ts[i];
    if (!tk) return "";
    if (tk.t === "{") { const r = texParse(ts, i + 1, true); i = r.i; return `<mrow>${r.html}</mrow>`; }
    return texOne();
  };
  const texOne = () => {
    const tk = ts[i];
    if (!tk) return "";
    if (tk.t === "num") { i++; return `<mn>${mesc(tk.v)}</mn>`; }
    if (tk.t === "id") { i++; return `<mi>${mesc(tk.v)}</mi>`; }
    if (tk.t === "op") {
      i++;
      if (tk.v === "(" || tk.v === ")" || tk.v === "[" || tk.v === "]" || tk.v === "|") return `<mo stretchy="false">${mesc(tk.v)}</mo>`;
      return `<mo>${mesc(tk.v)}</mo>`;
    }
    if (tk.t === "{") { const r = texParse(ts, i + 1, true); i = r.i; return `<mrow>${r.html}</mrow>`; }
    if (tk.t === "cmd") {
      const v = tk.v; i++;
      if (v === "frac" || v === "dfrac" || v === "tfrac") { const a = readAtom(), b = readAtom(); return `<mfrac>${a || "<mi></mi>"}${b || "<mi></mi>"}</mfrac>`; }
      if (v === "sqrt") {
        if (ts[i] && ts[i].t === "op" && ts[i].v === "[") {
          i++; const idx = [];
          while (ts[i] && !(ts[i].t === "op" && ts[i].v === "]")) { idx.push(texOne()); }
          if (ts[i]) i++;
          return `<mroot>${readAtom()}<mrow>${idx.join("")}</mrow></mroot>`;
        }
        return `<msqrt>${readAtom()}</msqrt>`;
      }
      if (v === "text" || v === "mathrm" || v === "textrm" || v === "mbox") {
        if (ts[i] && ts[i].t === "{") {
          i++; let txt = "";
          while (ts[i] && ts[i].t !== "}") { txt += (ts[i].v != null ? ts[i].v : ts[i].t); i++; }
          if (ts[i]) i++;
          return `<mtext>${mesc(txt)}</mtext>`;
        }
        return "";
      }
      if (v === "mathbf" || v === "bf") { return `<mstyle mathvariant="bold">${readAtom()}</mstyle>`; }
      if (v === "mathit") { return `<mstyle mathvariant="italic">${readAtom()}</mstyle>`; }
      if (TEX_ACCENT[v]) { return `<mover accent="true">${readAtom()}<mo>${mesc(TEX_ACCENT[v])}</mo></mover>`; }
      if (TEX_SPACE[v]) { return `<mspace width="${TEX_SPACE[v]}"/>`; }
      if (v === "left" || v === "right") {
        const d = ts[i] ? (ts[i].v || "") : "";
        i++;
        if (d === "." || d === "") return "";
        return `<mo stretchy="true">${mesc(d)}</mo>`;
      }
      if (v === "\\") return "";
      if (TEX_FUN.indexOf(v) > -1) return `<mi>${mesc(v)}</mi><mo>&#8289;</mo>`;
      if (TEX_OP[v]) return `<mo${TEX_BIG[v] ? ' largeop="true"' : ""}>${mesc(TEX_OP[v])}</mo>`;
      if (TEX_SYM[v]) return `<mi>${mesc(TEX_SYM[v])}</mi>`;
      return `<mi>${mesc(v)}</mi>`;
    }
    i++; return "";
  };
  while (i < ts.length) {
    if (stopAtBrace && ts[i].t === "}") { i++; break; }
    if (ts[i].t === "^" || ts[i].t === "_") {
      const kind = ts[i].t; i++;
      const arg = readAtom();
      const base = out.length ? out.pop() : "<mi></mi>";
      // un exposant qui suit un indice (ou l'inverse) donne msubsup
      const prev = /^<m(sub|sup)>([\s\S]*)<\/m(?:sub|sup)>$/.exec(base);
      if (prev && ((prev[1] === "sub" && kind === "^") || (prev[1] === "sup" && kind === "_"))) {
        const inner = prev[2];
        out.push(kind === "^" ? `<msubsup>${inner}${arg}</msubsup>` : `<msubsup>${inner}${arg}</msubsup>`);
      } else {
        out.push(kind === "^" ? `<msup>${base}${arg}</msup>` : `<msub>${base}${arg}</msub>`);
      }
      continue;
    }
    const before = i;
    out.push(texOne());
    if (i === before) i++;   // sécurité anti-boucle
  }
  return { html: out.join(""), i };
}
function texToMathML(tex, display) {
  try {
    const ts = texTokenize(String(tex));
    const r = texParse(ts, 0, false);
    if (!r.html) throw new Error("vide");
    return `<math xmlns="http://www.w3.org/1998/Math/MathML"${display ? ' display="block"' : ""}><mrow>${r.html}</mrow></math>`;
  } catch (e) {
    // en cas d'échec, on montre la formule source plutôt que de casser la page
    return `<code class="tex-raw">${esc(String(tex))}</code>`;
  }
}

const safeUrl = (u) => /^(https?:\/\/|mailto:|#|\/|\.\/)/i.test(String(u).trim());
function mdInline(t) {
  t = t.replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>");
  t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  t = t.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  t = t.replace(/(^|[^*\w])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  t = t.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  // l'URL peut contenir un niveau de parenthèses (liens Wikipédia, etc.)
  t = t.replace(/!\[([^\]]*)\]\(((?:[^()\s]|\([^()]*\))+)\)/g, (m, alt, url) => {
    const u = url.replace(/&amp;/g, "&");
    return safeUrl(u) ? `<img src="${u}" alt="${alt}"/>` : alt;
  });
  t = t.replace(/\[([^\]]+)\]\(((?:[^()\s]|\([^()]*\))+)\)/g, (m, txt, url) => {
    const u = url.replace(/&amp;/g, "&");
    return safeUrl(u) ? `<a href="${u}" target="_blank" rel="noopener">${txt}</a>` : txt;
  });
  return t;
}
function mdToHtml(src) {
  const blocks = [];      // blocs de code
  const inlines = [];     // code en ligne
  const maths = [];       // formules { tex, display }
  let s = String(src || "").replace(/\r\n?/g, "\n");
  // 1) blocs de code : mis de côté pour ne pas être reformatés
  s = s.replace(/```[\w+-]*\n([\s\S]*?)```/g, (m, code) => { blocks.push(code); return `\uE000C${blocks.length - 1}\uE000`; });
  // 2) code en ligne : protégé avant tout (ni Markdown ni formules à l'intérieur)
  s = s.replace(/`([^`\n]+)`/g, (m, code) => { inlines.push(code); return `\uE000I${inlines.length - 1}\uE000`; });
  // 3) formules : extraites AVANT le Markdown, sinon _ et ^ seraient mal interprétés
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (m, tex) => { maths.push({ tex, display: true }); return `\uE000D${maths.length - 1}\uE000`; });
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (m, tex) => { maths.push({ tex, display: true }); return `\uE000D${maths.length - 1}\uE000`; });
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (m, tex) => { maths.push({ tex, display: false }); return `\uE000M${maths.length - 1}\uE000`; });
  // $...$ : règle prudente — pas d'espace collé aux délimiteurs, pas de retour à la
  // ligne, et pas de chiffre juste avant (pour ne pas capturer un montant en dollars)
  s = s.replace(/(^|[^\w$])\$(?!\s)([^$\n]*[^\s$])\$(?!\w)/g, (m, pre, tex) => { maths.push({ tex, display: false }); return `${pre}\uE000M${maths.length - 1}\uE000`; });
  s = esc(s);
  const lines = s.split("\n");
  const out = [];
  let i = 0;
  const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
  const cells = (l) => l.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map((c) => mdInline(c.trim()));
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*$/.test(l)) { i++; continue; }
    if (/^\uE000[CD]\d+\uE000$/.test(l.trim())) { out.push(l.trim()); i++; continue; }
    let m;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) { out.push(`<h${m[1].length}>${mdInline(m[2].trim())}</h${m[1].length}>`); i++; continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { out.push("<hr/>"); i++; continue; }
    // tableau
    if (l.indexOf("|") > -1 && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(l); i += 2;
      const body = [];
      while (i < lines.length && lines[i].indexOf("|") > -1 && !/^\s*$/.test(lines[i])) { body.push(cells(lines[i])); i++; }
      out.push(`<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${
        body.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    // citation
    if (/^\s*&gt;\s?/.test(l)) {
      const buf = [];
      while (i < lines.length && /^\s*&gt;\s?/.test(lines[i])) { buf.push(lines[i].replace(/^\s*&gt;\s?/, "")); i++; }
      out.push(`<blockquote>${mdToHtml(buf.join("\n").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'"))}</blockquote>`);
      continue;
    }
    // listes
    if (/^\s*([-*+])\s+/.test(l) || /^\s*\d+[.)]\s+/.test(l)) {
      const ordered = /^\s*\d+[.)]\s+/.test(l);
      const items = [];
      while (i < lines.length && (ordered ? /^\s*\d+[.)]\s+/ : /^\s*([-*+])\s+/).test(lines[i])) {
        let txt = lines[i].replace(ordered ? /^\s*\d+[.)]\s+/ : /^\s*([-*+])\s+/, "");
        const task = /^\[( |x|X)\]\s+/.exec(txt);
        if (task) txt = (task[1].toLowerCase() === "x" ? "☑ " : "☐ ") + txt.replace(/^\[( |x|X)\]\s+/, "");
        i++;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) { txt += " " + lines[i].trim(); i++; }
        items.push(`<li>${mdInline(txt)}</li>`);
      }
      out.push(ordered ? `<ol>${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`);
      continue;
    }
    // paragraphe
    const buf = [];
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^(#{1,6})\s+/.test(lines[i])
      && !/^\s*([-*+])\s+/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i]) && !/^\s*&gt;\s?/.test(lines[i])
      && !/^\uE000[CD]\d+\uE000$/.test(lines[i].trim())) { buf.push(lines[i]); i++; }
    if (buf.length) out.push(`<p>${mdInline(buf.join("\n")).replace(/\n/g, "<br/>")}</p>`);
  }
  return out.join("\n").replace(/\uE000([CIDM])(\d+)\uE000/g, (m, kind, n) => {
    const k = Number(n);
    if (kind === "C") return `<pre><code>${esc(blocks[k])}</code></pre>`;
    if (kind === "I") return `<code>${esc(inlines[k])}</code>`;
    const f = maths[k] || { tex: "", display: false };
    return f.display ? `<div class="math-block">${texToMathML(f.tex, true)}</div>` : texToMathML(f.tex, false);
  });
}
// Impression / export PDF du document en cours de lecture.
// La police choisie est conservée ; le fond coloré est remplacé par du blanc
// (un fond sépia ou nuit n'a pas de sens sur papier ni dans un PDF).
function printCurrentDoc() {
  const d = currentDoc();
  if (!d) { toast("Aucun document ouvert."); return; }
  const txt = readerLib.texts[d.id];
  if (txt == null) { toast("Document pas encore chargé — ouvre-le d'abord."); return; }
  const fontCss = (MD_FONTS.find((f) => f.code === reader.font) || MD_FONTS[0]).css;
  const nom = String(d.name || "Document").replace(/\.(md|markdown|txt)$/i, "");
  printReport("choice - " + nom, nom,
    `<div class="md-doc md-print" style="font-family:${fontCss}">${mdToHtml(txt)}</div>`);
}
// ----------------------------- Lecteur PDF -----------------------------
// Même principe que le lecteur Markdown : les fichiers vivent sur le Drive,
// la liste de lecture et le document courant suivent d'un appareil à l'autre.
let pdfLib = { docs: [] };        // [{id, name, size}]
let pdfBusyR = false;             // chargement en cours
let pdfOpen = null;               // { id, doc } document pdf.js ouvert
let pdfPainted = "";              // clé de ce qui est déjà dessiné (id@zoom)
let pdfError = "";                // dernière erreur, affichée dans la vue
let pdfPageNow = 1;               // page actuellement visible
function pdfOrder() { return Array.isArray(state.pdfOrder) ? state.pdfOrder : (state.pdfOrder = []); }
function orderedPdfs() {
  const ord = pdfOrder();
  return [...pdfLib.docs].sort((a, b) => {
    const ia = ord.indexOf(a.id), ib = ord.indexOf(b.id);
    if (ia > -1 && ib > -1) return ia - ib;
    if (ia > -1) return -1;
    if (ib > -1) return 1;
    return (a.name || "").localeCompare(b.name || "", "fr");
  });
}
const currentPdf = () => orderedPdfs().find((d) => d.id === state.pdfCurrent) || null;
async function refreshPdfs() {
  if (!(window.DriveSync && DriveSync.isConnected()) || pdfBusyR) return;
  pdfBusyR = true; if (view.section === "reader") render();
  try { pdfLib.docs = await DriveSync.listPdfs(); } catch (e) {}
  pdfBusyR = false; if (view.section === "reader") render();
}
// Télécharge le PDF depuis le Drive et l'ouvre avec pdf.js.
async function openPdf(id) {
  if (pdfOpen && pdfOpen.id === id) return;
  pdfBusyR = true; pdfOpen = null; pdfPainted = ""; pdfError = ""; pdfPageNow = 1; render();
  try {
    const pdfjs = await needPdfJs();
    const bytes = await DriveSync.readBinary(id);
    const doc = await pdfjs.getDocument({ data: bytes, standardFontDataUrl: "vendor/standard_fonts/" }).promise;
    pdfOpen = { id, doc, bytes };
  } catch (e) { pdfOpen = null; pdfError = e && e.message ? e.message : String(e); }
  pdfBusyR = false; render();
}
// Dessine les pages dans le conteneur, après insertion dans le DOM.
async function paintPdfPages() {
  const host = document.getElementById("pdfPages");
  if (!host || !pdfOpen) return;
  const key = pdfOpen.id + "@" + reader.pdfZoom;
  if (pdfPainted === key) return;
  pdfPainted = key;
  host.innerHTML = "";
  const doc = pdfOpen.doc;
  for (let i = 1; i <= doc.numPages; i++) {
    if (pdfPainted !== key) return;          // un autre rendu a pris le relais
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: reader.pdfZoom * (window.devicePixelRatio || 1) });
    const cv = document.createElement("canvas");
    cv.className = "pdf-page";
    cv.id = "pdfpage-" + i;
    cv.dataset.page = String(i);
    cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
    cv.style.width = Math.floor(vp.width / (window.devicePixelRatio || 1)) + "px";
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
    host.appendChild(cv);
    try { await page.render({ canvasContext: ctx, viewport: vp }).promise; }
    catch (e) { pdfError = "Affichage de la page " + i + " : " + (e && e.message ? e.message : e); render(); return; }
  }
}
// Fait défiler jusqu'à une page précise.
function goToPdfPage(n) {
  if (!pdfOpen) return;
  const total = pdfOpen.doc.numPages;
  const page = Math.max(1, Math.min(total, parseInt(n, 10) || 1));
  const el = document.getElementById("pdfpage-" + page);
  if (!el) return;
  const host = document.getElementById("content");
  if (host) host.scrollTop += el.getBoundingClientRect().top - host.getBoundingClientRect().top - 8;
  else el.scrollIntoView({ block: "start" });
  pdfPageNow = page;
  const inp = document.getElementById("pdfPageNo"); if (inp) inp.value = String(page);
}
// Met à jour le numéro affiché selon la page réellement visible (sans tout redessiner).
function syncPdfPageNumber() {
  const host = document.getElementById("content");
  const pages = document.querySelectorAll("[id^='pdfpage-']");
  if (!host || !pages.length) return;
  const top = host.getBoundingClientRect().top;
  let cur = 1;
  pages.forEach((el) => { if (el.getBoundingClientRect().top - top <= 60) cur = Number(el.dataset.page) || cur; });
  if (cur !== pdfPageNow) {
    pdfPageNow = cur;
    const inp = document.getElementById("pdfPageNo"); if (inp) inp.value = String(cur);
  }
}
function renderPdfReader() {
  const docs = orderedPdfs();
  const cur = currentPdf();
  const idx = cur ? docs.findIndex((d) => d.id === cur.id) : -1;
  const connected = window.DriveSync && DriveSync.isConnected();
  const items = docs.map((d, i) => `<div class="md-item ${d.id === state.pdfCurrent ? "active" : ""}" data-pdfr-open="${d.id}">
      <span class="md-num">${i + 1}</span>
      <div class="grow" style="min-width:0">
        <div class="md-item-t">${esc(d.name || "Document")}</div>
        <div class="md-item-s">${esc(fmtSize(d.size || 0))}</div></div>
      <button class="btn ghost small" data-pdfr-move="-1" data-d="${d.id}" ${i === 0 ? "disabled" : ""} title="Monter">↑</button>
      <button class="btn ghost small" data-pdfr-move="1" data-d="${d.id}" ${i === docs.length - 1 ? "disabled" : ""} title="Descendre">↓</button>
      <button class="btn ghost small" data-pdfr-del="${d.id}" title="Retirer">✕</button>
    </div>`).join("");
  const nav = docs.length > 1 && idx > -1
    ? `<div class="md-nav">
        <button class="btn ghost small" data-pdfr-prev ${idx === 0 ? "disabled" : ""}>‹ Précédent</button>
        <span class="grow" style="text-align:center">${idx + 1} / ${docs.length}</span>
        <button class="btn ghost small" data-pdfr-next ${idx === docs.length - 1 ? "disabled" : ""}>Suivant ›</button></div>`
    : "";
  let body;
  if (!connected) body = `<div class="center-empty">Connecte-toi à Google Drive : tes PDF y sont enregistrés et suivent d'un appareil à l'autre.</div>`;
  else if (pdfBusyR) body = `<div class="center-empty">Chargement…</div>`;
  else if (cur && pdfOpen && pdfOpen.id === cur.id) body = `${nav}<div id="pdfPages" class="pdf-pages"></div>`;
  else if (cur && pdfError) body = `${nav}<div class="center-empty" style="color:#d23c3c">Impossible d'afficher ce PDF.<br><span style="font-size:13px">${esc(pdfError)}</span><br><br><button class="btn secondary small" data-pdfr-retry>Réessayer</button></div>`;
  else if (cur) body = `${nav}<div class="center-empty">Ouverture du document…</div>`;
  else body = `<div class="center-empty">${docs.length ? "Choisis un PDF dans la liste de lecture." : "Aucun PDF.<br>Clique sur « Importer des PDF » — tu peux en sélectionner plusieurs."}</div>`;

  return `<div class="toolbar"><div class="page-title grow" style="margin:0">Lecteur</div>
      <button class="btn ghost small" data-pdfr-refresh>${pdfBusyR ? "…" : "↻"}</button>
      ${pdfOpen ? '<button class="btn secondary small" data-pdfr-download>⤓ Télécharger</button>' : ""}
      <button class="btn" data-pdfr-import>📂 Importer des PDF</button></div>
    ${readerTabs()}
    <div class="md-bar">
      <label class="md-ctl"><span>Zoom</span>
        <select id="pdfZoom">${[0.75, 1, 1.25, 1.5, 2].map((z) => `<option value="${z}" ${Math.abs(reader.pdfZoom - z) < 0.01 ? "selected" : ""}>${Math.round(z * 100)} %</option>`).join("")}</select></label>
      ${pdfOpen ? `<div class="md-ctl"><span>Aller à la page</span>
        <div class="pdf-goto">
          <button class="btn ghost small" data-pdf-page="-1" title="Page précédente">‹</button>
          <input type="number" id="pdfPageNo" min="1" max="${pdfOpen.doc.numPages}" value="${Math.min(pdfPageNow, pdfOpen.doc.numPages)}"/>
          <span class="muted">/ ${pdfOpen.doc.numPages}</span>
          <button class="btn ghost small" data-pdf-page="1" title="Page suivante">›</button>
        </div></div>` : ""}
      ${ttsControls(!!(cur && pdfOpen && pdfOpen.id === cur.id))}
      <span class="grow"></span>
    </div>
    <div class="md-layout">
      <div class="md-side">
        <div class="section-h" style="margin-top:0">Liste de lecture <span class="muted">(${docs.length})</span></div>
        <div class="md-list">${items || '<div class="muted" style="font-size:13px">Vide.</div>'}</div>
        ${docs.length ? '<div class="muted" style="font-size:12px;margin-top:8px">Enregistrés sur ton Google Drive</div>' : ""}
      </div>
      <div class="md-main">${body}</div>
    </div>${ttsBarHtml()}`;
}
function readerTabs() {
  return `<div class="chip-row" style="margin-bottom:14px">${
    [["md", "Markdown"], ["pdf", "PDF"]].map(([id, lbl]) =>
      `<button class="chip ${reader.kind === id ? "active" : ""}" data-rkind="${id}">${lbl}</button>`).join("")
  }</div>`;
}
// « Documents » regroupe le lecteur (Markdown et PDF du Drive) et les outils PDF (fusion, PDF → Markdown).
let docTab = "lecteur";
function renderDocuments() {
  const chips = [["lecteur", "Lecteur"], ["outils", "Outils PDF"]].map(([id, lbl]) => `<button class="chip ${docTab === id ? "active" : ""}" data-doctab="${id}">${lbl}</button>`).join("");
  const bar = `<div class="chip-row doc-tabs">${chips}</div>`;
  return bar + (docTab === "outils" ? renderPdfTools() : renderReader());
}
function renderReader() {
  if (reader.kind === "pdf") return renderPdfReader();
  return renderMdReader();
}
function renderMdReader() {
  const fontCss = (MD_FONTS.find((f) => f.code === reader.font) || MD_FONTS[0]).css;
  const bg = reader.customBg || (MD_BGS.find((b) => b.code === reader.bg) || MD_BGS[0]).bg;
  const fg = textOn(bg);
  // menu groupé par famille ; chaque option s'affiche dans sa propre police
  const groups = [];
  MD_FONTS.forEach((f) => {
    let g = groups.find((x) => x.name === (f.group || ""));
    if (!g) { g = { name: f.group || "", items: [] }; groups.push(g); }
    g.items.push(f);
  });
  const fontOpts = groups.map((g) => `<optgroup label="${esc(g.name)}">${
    g.items.map((f) => `<option value="${f.code}" style="font-family:${f.css}" ${f.code === reader.font ? "selected" : ""}>${esc(f.label)}</option>`).join("")
  }</optgroup>`).join("");
  const bgChips = MD_BGS.map((b) => `<button class="md-swatch ${!reader.customBg && reader.bg === b.code ? "active" : ""}" data-md-bg="${b.code}" style="background:${b.bg}" title="${b.label}"></button>`).join("");

  const docs = orderedDocs();
  const cur = currentDoc();
  const idx = cur ? docs.findIndex((d) => d.id === cur.id) : -1;
  const connected = window.DriveSync && DriveSync.isConnected();
  const items = docs.map((d, i) => `<div class="md-item ${d.id === state.readerCurrent ? "active" : ""}" data-md-open="${d.id}">
      <span class="md-num">${i + 1}</span>
      <div class="grow" style="min-width:0">
        <div class="md-item-t">${esc(d.name || "Document")}</div>
        <div class="md-item-s">${esc(fmtSize(d.size || (readerLib.texts[d.id] || "").length))}${readerLib.texts[d.id] != null ? "" : " · sur le Drive"}</div></div>
      <button class="btn ghost small" data-md-move="-1" data-d="${d.id}" ${i === 0 ? "disabled" : ""} title="Monter">↑</button>
      <button class="btn ghost small" data-md-move="1" data-d="${d.id}" ${i === docs.length - 1 ? "disabled" : ""} title="Descendre">↓</button>
      ${d.journal ? '<span class="pm-tag" title="Journal de bord d\'un projet">📓</span>' : `<button class="btn ghost small" data-md-del="${d.id}" title="Retirer">✕</button>`}
    </div>`).join("");

  const nav = docs.length > 1 && idx > -1
    ? `<div class="md-nav">
        <button class="btn ghost small" data-md-prev ${idx === 0 ? "disabled" : ""}>‹ Précédent</button>
        <span class="grow" style="text-align:center">${idx + 1} / ${docs.length}</span>
        <button class="btn ghost small" data-md-next ${idx === docs.length - 1 ? "disabled" : ""}>Suivant ›</button></div>`
    : "";
  const curText = cur ? readerLib.texts[cur.id] : null;
  let body;
  if (!connected) body = `<div class="center-empty">Connecte-toi à Google Drive (menu de gauche) : tes documents y sont enregistrés et suivent d'un appareil à l'autre.</div>`;
  else if (cur && curText != null) body = `${nav}<div class="md-doc" style="font-family:${fontCss};background:${bg};color:${fg};font-size:${reader.size}px">${mdToHtml(curText)}</div>`;
  else if (cur) body = `${nav}<div class="center-empty">${readerBusy ? "Chargement du document…" : "Document non chargé — clique à nouveau dessus dans la liste."}</div>`;
  else body = `<div class="center-empty">${docs.length ? "Choisis un document dans la liste de lecture." : (readerBusy ? "Lecture du Drive…" : "Aucun document.<br>Clique sur « Importer des .md » — tu peux en sélectionner plusieurs d'un coup.")}</div>`;

  return `<div class="toolbar"><div class="page-title grow" style="margin:0">Lecteur</div>
      <button class="btn ghost small" data-md-refresh>${readerBusy ? "…" : "↻"}</button>
      ${cur && readerLib.texts[cur.id] != null ? '<button class="btn secondary small" data-md-print>📄 Imprimer / PDF</button>' : ""}
      ${docs.length ? '<button class="btn ghost small" data-md-clear>Tout retirer</button>' : ""}
      <button class="btn" data-md-import>📂 Importer des .md</button></div>
    ${readerTabs()}
    <div class="md-bar">
      <label class="md-ctl"><span>Police</span><select id="mdFont">${fontOpts}</select></label>
      <label class="md-ctl"><span>Taille</span><input type="number" id="mdSize" min="12" max="28" step="1" value="${reader.size}"/></label>
      <div class="md-ctl"><span>Fond</span><div class="md-swatches">${bgChips}
        <input type="color" id="mdCustom" value="${esc(reader.customBg || bg)}" title="Couleur personnalisée"/></div></div>
      ${ttsControls(!!(cur && curText != null))}
      <span class="grow"></span>
    </div>
    <div class="md-layout">
      <div class="md-side">
        <div class="section-h" style="margin-top:0">Liste de lecture <span class="muted">(${docs.length})</span></div>
        <div class="md-list">${items || '<div class="muted" style="font-size:13px">Vide.</div>'}</div>
        ${docs.length ? `<div class="muted" style="font-size:12px;margin-top:8px">Enregistrés sur ton Google Drive</div>` : ""}
      </div>
      <div class="md-main">${body}</div>
    </div>${ttsBarHtml()}`;
}

// ----------------------------- Lecture à voix haute (Documents) -----------------------------
// Synthèse vocale du navigateur (Safari, Chrome), en français. Le texte est découpé en phrases
// courtes : les navigateurs coupent les longues tirades, et cela permet pause / reprise précises.
// Markdown : le document est lu en entier. PDF : page par page, à partir de la page affichée, la
// vue suivant la lecture.
const TTS_KEY = "op01_tts";
let tts = { playing: false, paused: false, kind: null, docId: null, chunks: [], idx: 0, page: 0, pages: 0, rate: 1, voice: "", loading: false };
try { const p = JSON.parse(localStorage.getItem(TTS_KEY) || "null"); if (p) { tts.rate = Number(p.rate) || 1; tts.voice = p.voice || ""; } } catch (e) {}
const ttsSavePrefs = () => { try { localStorage.setItem(TTS_KEY, JSON.stringify({ rate: tts.rate, voice: tts.voice })); } catch (e) {} };
const ttsAvailable = () => typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";
// Sur iPhone / iPad / Mac, une même voix existe en plusieurs qualités sous le même nom (« Aurélie »
// compacte, améliorée, premium) : on distingue par l'identifiant, on affiche la qualité, et on
// préfère la meilleure.
const ttsVoiceId = (v) => v.voiceURI || v.name;
function ttsQuality(v) { const id = (v.voiceURI || "") + " " + (v.name || ""); return /premium/i.test(id) ? 2 : /enhanced|am[ée]lior|super-compact/i.test(id) && !/compact/i.test(v.voiceURI || "") ? 1 : /enhanced|am[ée]lior/i.test(id) ? 1 : 0; }
const ttsQualityLabel = (v) => ["", "Améliorée", "Premium"][ttsQuality(v)];
const TTS_REGIONS = { "fr-FR": "France", "fr-CA": "Canada", "fr-BE": "Belgique", "fr-CH": "Suisse" };
const TTS_SYSTEM = "__system__";
const ttsIsApple = () => typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.platform || "") || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) || /Macintosh/.test(navigator.userAgent || ""));
function ttsVoices() {
  if (!ttsAvailable() || !speechSynthesis.getVoices) return [];
  const all = speechSynthesis.getVoices() || [], seen = {};
  const uniq = all.filter((v) => { const k = ttsVoiceId(v) + "|" + v.lang; if (seen[k]) return false; seen[k] = 1; return true; });
  const fr = uniq.filter((v) => /^fr/i.test(v.lang));
  return (fr.length ? fr : uniq).sort((a, b) => (/^fr-FR/i.test(b.lang) ? 1 : 0) - (/^fr-FR/i.test(a.lang) ? 1 : 0) || ttsQuality(b) - ttsQuality(a) || (b.localService ? 1 : 0) - (a.localService ? 1 : 0) || a.name.localeCompare(b.name));
}
// Libellé d'une voix : nom, qualité, et la région quand plusieurs voix portent le même nom.
function ttsVoiceLabel(v, all) {
  const base = String(v.name || "").replace(/\s*\(.*\)$/, "");
  const dup = (all || []).filter((x) => String(x.name || "").replace(/\s*\(.*\)$/, "") === base);
  const parts = [base];
  const q = ttsQualityLabel(v); if (q) parts.push(q);
  if (dup.length > 1 || !/^fr/i.test(v.lang)) { const reg = TTS_REGIONS[v.lang] || (String(v.lang || "").replace("_", "-")); if (reg) parts.push(reg); }
  if (dup.length > 1 && !q && dup.some((x) => ttsQuality(x) > 0)) parts.push("compacte");
  if (!v.localService) parts.push("en ligne");
  return parts.join(" · ");
}
function ttsPreview() {
  if (!ttsAvailable()) return;
  ttsSeq++; try { speechSynthesis.cancel(); } catch (e) {}
  const u = ttsUtterance("Bonjour Grégory. Voici comment je lis vos documents, à la vitesse choisie.");
  try { speechSynthesis.speak(u); } catch (e) {}
}
if (typeof speechSynthesis !== "undefined" && "onvoiceschanged" in speechSynthesis) speechSynthesis.onvoiceschanged = () => { if (view.section === "reader" && docTab === "lecteur") render(); };
// Markdown → texte à lire : titres, listes, liens, code, tableaux ramenés à des phrases.
function mdToPlain(src) {
  return String(src || "").replace(/\r/g, "")
    .replace(/```[\s\S]*?```/g, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+(.*)$/gm, "$1.")
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, "").replace(/^\s*[-*+]\s+/gm, "").replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/^\s*>\s?/gm, "").replace(/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/gm, "")
    .replace(/\|/g, ", ").replace(/`([^`]*)`/g, "$1").replace(/[*_~]{1,3}([^*_~\n]+)[*_~]{1,3}/g, "$1")
    .replace(/^[-*_]{3,}\s*$/gm, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ");
}
// Découpe en morceaux prononçables : paragraphes puis phrases, regroupées jusqu'à ~160 caractères
// (assez court pour que pause et saut restent précis, assez long pour une diction fluide).
function ttsChunks(text, max) {
  max = max || 160;
  const out = [];
  String(text || "").split(/\n\s*\n|\n(?=\S)/).forEach((para) => {
    const p = para.replace(/\s+/g, " ").trim(); if (!p || !/[A-Za-zÀ-ÿ0-9]/.test(p)) return;
    const sentences = p.match(/[^.!?…]+[.!?…]+["»)]?\s*|[^.!?…]+$/g) || [p];
    let cur = "";
    sentences.forEach((s) => {
      s = s.trim(); if (!s) return;
      while (s.length > max) { let cut = s.lastIndexOf(", ", max); if (cut < max * 0.4) cut = s.lastIndexOf(" ", max); if (cut < 1) cut = max; if (cur) { out.push(cur); cur = ""; } out.push(s.slice(0, cut + 1).trim()); s = s.slice(cut + 1).trim(); }
      if ((cur + " " + s).trim().length > max) { if (cur) out.push(cur); cur = s; } else cur = (cur + " " + s).trim();
    });
    if (cur) out.push(cur);
  });
  return out;
}
// Texte d'une page PDF : fragments regroupés par ligne, lignes d'un même paragraphe jointes.
function pdfPageText(tc) {
  const rows = [];
  (tc.items || []).forEach((it) => {
    if (!it.str || !it.str.trim()) return;
    const y = Math.round(it.transform[5]), size = Math.abs(it.transform[0]) || 10;
    let row = rows.find((r) => Math.abs(r.y - y) <= Math.max(2, size * 0.4));
    if (!row) { row = { y, x: it.transform[4], size, parts: [] }; rows.push(row); }
    row.parts.push({ x: it.transform[4], s: it.str });
  });
  rows.sort((a, b) => b.y - a.y);
  const lines = rows.map((r) => ({ y: r.y, size: r.size, text: r.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(" ").replace(/\s+/g, " ").trim() }));
  let out = "";
  lines.forEach((l, i) => {
    const prev = lines[i - 1];
    const gap = prev ? prev.y - l.y : 0;
    const newPara = !prev || gap > l.size * 1.8 || /^[•\-–]\s/.test(l.text);
    out += (newPara ? "\n\n" : (prev && /-$/.test(prev.text) ? "" : " ")) + l.text;
  });
  return out.replace(/(\w)-\s+(\w)/g, "$1$2").trim();
}
// Markdown long : découpe avec repérage des chapitres (titres), pour reprendre ou sauter à un chapitre.
function ttsBuildMd(src) {
  const chunks = [], chapters = [];
  String(src || "").replace(/\r/g, "").split(/\n\s*\n/).forEach((block) => {
    const hm = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(block.trim());
    if (hm && hm[1].length <= 3) chapters.push({ title: hm[2].replace(/[*_`]/g, "").trim(), idx: chunks.length });
    ttsChunks(mdToPlain(block)).forEach((t) => chunks.push({ t }));
  });
  return { chunks, chapters };
}
// Position de lecture mémorisée par document (reprise là où on s'était arrêté).
const TTS_POS_KEY = "op01_ttsPos";
function ttsPositions() { try { return JSON.parse(localStorage.getItem(TTS_POS_KEY) || "{}") || {}; } catch (e) { return {}; } }
function ttsSavePos() {
  if (!tts.docId || tts.kind === "text") return;
  const all = ttsPositions();
  all[tts.docId] = { kind: tts.kind, idx: tts.idx, page: tts.page, total: tts.chunks.length, at: Date.now() };
  const keys = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0)).slice(0, 50);   // les 50 derniers documents
  const kept = {}; keys.forEach((k) => kept[k] = all[k]);
  try { localStorage.setItem(TTS_POS_KEY, JSON.stringify(kept)); } catch (e) {}
}
function ttsClearPos(id) { const all = ttsPositions(); delete all[id]; try { localStorage.setItem(TTS_POS_KEY, JSON.stringify(all)); } catch (e) {} }
const ttsPosOf = (id) => ttsPositions()[id] || null;
// Écran maintenu allumé pendant la lecture (Safari et Chrome récents) : sinon le verrouillage coupe la voix.
let ttsWake = null;
async function ttsWakeOn() { try { if (!ttsWake && navigator.wakeLock) { ttsWake = await navigator.wakeLock.request("screen"); ttsWake.addEventListener("release", () => { ttsWake = null; }); } } catch (e) { ttsWake = null; } }
function ttsWakeOff() { try { if (ttsWake) ttsWake.release(); } catch (e) {} ttsWake = null; }
async function ttsLoadPdfPage(p) {
  const page = await pdfOpen.doc.getPage(p);
  const tc = await page.getTextContent();
  return ttsChunks(pdfPageText(tc)).map((t) => ({ t, page: p }));
}
function ttsStop(silent) {
  const was = tts.playing || tts.paused;
  if (was) ttsSavePos();
  ttsWakeOff();
  tts.playing = false; tts.paused = false; tts.chunks = []; tts.idx = 0; tts.loading = false; tts.chapters = [];
  try { if (ttsAvailable()) speechSynthesis.cancel(); } catch (e) {}
  if (was && !silent) ttsBar();
}
async function ttsStart(opts) {
  opts = opts || {};
  if (!ttsAvailable()) { alert("La lecture à voix haute n'est pas disponible dans ce navigateur."); return; }
  ttsStop(true);
  let startIdx = 0;
  if (reader.kind === "pdf") {
    const d = currentPdf(); if (!d || !pdfOpen || pdfOpen.id !== d.id) { toast("Ouvre d'abord un PDF."); return; }
    const pos = opts.resume ? ttsPosOf(d.id) : null;
    tts.kind = "pdf"; tts.docId = d.id; tts.pages = pdfOpen.doc.numPages;
    tts.page = Math.max(1, Math.min(tts.pages, pos ? pos.page : (opts.page || pdfPageNow || 1)));
    if (pos) startIdx = pos.idx || 0;
    tts.playing = true; tts.loading = true; ttsBar();
    try { tts.chunks = await ttsLoadPdfPage(tts.page); } catch (e) { tts.loading = false; ttsStop(); alert("Lecture du texte du PDF impossible : " + (e.message || e)); return; }
    tts.loading = false;
    // pages sans texte (scan) : on avance jusqu'à la première page lisible
    while (!tts.chunks.length && tts.page < tts.pages) { tts.page++; try { tts.chunks = await ttsLoadPdfPage(tts.page); } catch (e) { break; } }
    if (!tts.chunks.length) { ttsStop(); toast("Ce PDF ne contient pas de texte lisible (document numérisé ?)"); return; }
  } else {
    const d = currentDoc(); const txt = d ? readerLib.texts[d.id] : null;
    if (!d || txt == null) { toast("Ouvre d'abord un document."); return; }
    tts.kind = "md"; tts.docId = d.id; tts.pages = 0; tts.page = 0;
    const built = ttsBuildMd(txt);
    tts.chunks = built.chunks; tts.chapters = built.chapters;
    if (!tts.chunks.length) { toast("Rien à lire dans ce document."); return; }
    const pos = opts.resume ? ttsPosOf(d.id) : null;
    startIdx = pos ? pos.idx : (opts.chunkIdx || 0);
    tts.playing = true;
  }
  tts.idx = Math.max(0, Math.min(tts.chunks.length - 1, startIdx)); tts.paused = false;
  ttsWakeOn();
  ttsBar(); ttsSpeakCurrent();
}
function ttsUtterance(text) {
  const u = new SpeechSynthesisUtterance(String(text).replace(/€/g, " euros").replace(/·/g, ","));
  u.lang = "fr-FR"; u.rate = tts.rate || 1;
  const voices = ttsVoices();   // déjà triées : premium, puis améliorée, puis compacte
  // « Voix par défaut de l'appareil » : aucune voix imposée → Safari utilise celle réglée dans
  // Réglages → Accessibilité → Contenu énoncé (c'est ainsi qu'une voix Premium téléchargée sur iPhone /
  // iPad est utilisée, Safari ne la listant pas toujours). Sur iOS c'est le choix automatique.
  const useSystem = tts.voice === TTS_SYSTEM || (!tts.voice && ttsIsApple() && !voices.some((v) => ttsQuality(v) > 0));
  if (useSystem) { u.lang = "fr-FR"; return u; }
  const pick = (tts.voice && (voices.find((v) => ttsVoiceId(v) === tts.voice) || voices.find((v) => v.name === tts.voice)))
    || voices.find((v) => /^fr/i.test(v.lang) && /am[ée]lie|audrey|aur[ée]lie|thomas|marie|daniel/i.test(v.name)) || voices[0];
  if (pick) { u.voice = pick; u.lang = pick.lang || "fr-FR"; }
  return u;
}
function ttsSpeakCurrent() {
  if (!tts.playing || tts.paused) return;
  const c = tts.chunks[tts.idx];
  if (!c) { ttsNextPage(); return; }
  if (tts.kind === "pdf" && c.page && c.page !== pdfPageNow && document.getElementById("pdfpage-" + c.page)) goToPdfPage(c.page);
  const u = ttsUtterance(c.t);
  const my = ++ttsSeq;
  u.onend = () => { if (my !== ttsSeq || !tts.playing || tts.paused) return; tts.idx++; if (tts.idx % 5 === 0) ttsSavePos(); ttsBar(); ttsSpeakCurrent(); };
  u.onerror = (e) => { if (my !== ttsSeq) return; if (e && (e.error === "interrupted" || e.error === "canceled")) return; tts.idx++; ttsSpeakCurrent(); };
  try { speechSynthesis.speak(u); } catch (e) { ttsStop(); }
}
let ttsSeq = 0;
async function ttsNextPage() {
  if (tts.kind !== "pdf" || !pdfOpen || tts.page >= tts.pages) { const id = tts.docId; ttsStop(); ttsClearPos(id); toast("Lecture terminée"); return; }
  tts.loading = true; ttsBar();
  try {
    let chunks = [];
    while (!chunks.length && tts.page < tts.pages) { tts.page++; chunks = await ttsLoadPdfPage(tts.page); }
    tts.loading = false;
    if (!chunks.length) { const id = tts.docId; ttsStop(); ttsClearPos(id); toast("Lecture terminée"); return; }
    tts.chunks = chunks; tts.idx = 0; ttsSavePos(); ttsBar(); ttsSpeakCurrent();
  } catch (e) { tts.loading = false; ttsStop(); }
}
function ttsPause() { if (!tts.playing || tts.paused) return; tts.paused = true; ttsSeq++; try { speechSynthesis.cancel(); } catch (e) {} ttsBar(); }
function ttsResume() { if (!tts.playing || !tts.paused) return; tts.paused = false; ttsBar(); ttsSpeakCurrent(); }
function ttsSkip(n) {
  if (!tts.playing) return;
  ttsSeq++; try { speechSynthesis.cancel(); } catch (e) {}
  tts.idx = Math.max(0, Math.min(tts.chunks.length, tts.idx + n));
  if (tts.paused) { ttsBar(); return; }
  ttsSpeakCurrent(); ttsBar();
}
function ttsSetRate(r) { tts.rate = Math.max(0.5, Math.min(2, Number(r) || 1)); ttsSavePrefs(); if (tts.playing && !tts.paused) { ttsSeq++; try { speechSynthesis.cancel(); } catch (e) {} ttsSpeakCurrent(); } if (!tts.playing) render(); else ttsBar(); }
function ttsSetVoice(name) { tts.voice = name || ""; ttsSavePrefs(); if (tts.playing && !tts.paused) { ttsSeq++; try { speechSynthesis.cancel(); } catch (e) {} ttsSpeakCurrent(); } }
// Nombre de mots et durée estimée (≈ 150 mots par minute à la vitesse ×1, en français).
const TTS_WPM = 150;
const countWords = (t) => (String(t || "").match(/[A-Za-zÀ-ÿ0-9]+(?:['’\-][A-Za-zÀ-ÿ0-9]+)*/g) || []).length;
function ttsDuration(words, rate) { const min = words / (TTS_WPM * (rate || tts.rate || 1)); return min < 1 ? "moins d'une minute" : min < 60 ? `${Math.round(min)} min` : `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, "0")}`; }
const ttsStats = {};   // id de PDF → { pages: [mots par page], done, total }
function ttsPdfStats(d) {
  if (!d || !pdfOpen || pdfOpen.id !== d.id) return null;
  let st = ttsStats[d.id];
  if (!st) {
    st = ttsStats[d.id] = { pages: [], done: false, total: 0 };
    (async () => {
      try {
        for (let p = 1; p <= pdfOpen.doc.numPages; p++) {
          if (!pdfOpen || pdfOpen.id !== d.id) return;
          const tc = await (await pdfOpen.doc.getPage(p)).getTextContent();
          st.pages[p] = countWords(pdfPageText(tc)); st.total += st.pages[p];
        }
        st.done = true;
      } catch (e) { st.done = true; }
      if (view.section === "reader" && docTab === "lecteur" && reader.kind === "pdf") render();
    })();
  }
  return st;
}
function ttsStatsLine() {
  if (reader.kind === "pdf") {
    const d = currentPdf(), st = ttsPdfStats(d);
    if (!st) return "";
    if (!st.done) return `<span class="muted" style="font-size:12px">Comptage des mots…</span>`;
    const from = Math.max(1, Math.min(pdfOpen.doc.numPages, pdfPageNow || 1));
    let rest = 0; for (let p = from; p <= pdfOpen.doc.numPages; p++) rest += st.pages[p] || 0;
    return `<span class="muted" style="font-size:12px">${rest.toLocaleString("fr-FR")} mots à lire depuis la page ${from} · ${ttsDuration(rest)} à ×${tts.rate}${from > 1 ? ` · document entier : ${st.total.toLocaleString("fr-FR")} mots, ${ttsDuration(st.total)}` : ""}</span>`;
  }
  const d = currentDoc(), txt = d ? readerLib.texts[d.id] : null;
  if (txt == null) return "";
  const w = countWords(mdToPlain(txt));
  return `<span class="muted" style="font-size:12px">${w.toLocaleString("fr-FR")} mots · ${ttsDuration(w)} à ×${tts.rate}</span>`;
}
// Lecture d'un texte quelconque (synthèse d'agenda, agenda du jour…), avec les mêmes réglages de
// voix et de vitesse que les documents. `key` identifie ce qui est lu, `section` l'écran qui l'accueille.
async function ttsStartText(text, key, section) {
  if (!ttsAvailable()) { alert("La lecture à voix haute n'est pas disponible dans ce navigateur."); return; }
  ttsStop(true);
  const chunks = ttsChunks(text).map((t) => ({ t }));
  if (!chunks.length) { toast("Rien à lire."); return; }
  tts.kind = "text"; tts.docId = key; tts.section = section || view.section; tts.pages = 0; tts.page = 0; tts.chapters = [];
  tts.chunks = chunks; tts.idx = 0; tts.paused = false; tts.playing = true;
  ttsWakeOn(); render(); ttsSpeakCurrent();   // render() : le bouton devient « Arrêter » et la barre de lecture apparaît
}
// Bloc « Lire à voix haute » pour un texte : bouton, mots et durée, vitesse, voix, essai.
function ttsTextControls(text, key, label) {
  if (!ttsAvailable()) return "";
  const w = countWords(text);
  const rOpts = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map((r) => `<option value="${r}" ${Math.abs(tts.rate - r) < 0.01 ? "selected" : ""}>×${r}</option>`).join("");
  const voices = ttsVoices(), autoSystem = !tts.voice && ttsIsApple() && !voices.some((v) => ttsQuality(v) > 0);
  const vOpts = `<select data-tts-voice style="width:auto;max-width:230px"><option value="">Voix automatique (${autoSystem ? "celle de l'appareil" : voices.length ? esc(ttsVoiceLabel(voices[0], voices)) : "—"})</option><option value="${TTS_SYSTEM}" ${tts.voice === TTS_SYSTEM ? "selected" : ""}>Voix de l'appareil (Réglages → Accessibilité)</option>${voices.map((v) => `<option value="${esc(ttsVoiceId(v))}" ${ttsVoiceId(v) === tts.voice || v.name === tts.voice ? "selected" : ""}>${esc(ttsVoiceLabel(v, voices))}</option>`).join("")}</select>`;
  const playing = tts.playing && tts.kind === "text" && tts.docId === key;
  return `<div class="card tts-inline"><div class="inline" style="gap:8px;flex-wrap:wrap">
      ${playing ? `<button class="btn small" data-tts-stop>■ Arrêter</button>` : `<button class="btn small" data-tts-text="${esc(key)}" ${w ? "" : "disabled"}>🔊 ${esc(label || "Lire à voix haute")}</button>`}
      <span class="muted" style="font-size:12px">${w.toLocaleString("fr-FR")} mots · ${ttsDuration(w)} à ×${tts.rate}</span><span class="grow"></span>
      <select data-tts-rate style="width:auto" title="Vitesse">${rOpts}</select>${vOpts}<button class="btn ghost small" data-tts-preview title="Écouter un extrait avec cette voix">▶ Essayer</button></div></div>`;
}
const ttsTexts = {};   // clé → texte à lire, fourni par l'écran qui l'affiche
// Commandes dans la barre du lecteur (avant lecture) et barre flottante pendant la lecture.
function ttsControls(canRead) {
  if (!ttsAvailable()) return "";
  const voices = ttsVoices();
  const autoSystem = !tts.voice && ttsIsApple() && !voices.some((v) => ttsQuality(v) > 0);
  const vOpts = `<select data-tts-voice style="width:auto;max-width:230px"><option value="">Voix automatique (${autoSystem ? "celle de l'appareil" : voices.length ? esc(ttsVoiceLabel(voices[0], voices)) : "—"})</option><option value="${TTS_SYSTEM}" ${tts.voice === TTS_SYSTEM ? "selected" : ""}>Voix de l'appareil (Réglages → Accessibilité)</option>${voices.map((v) => `<option value="${esc(ttsVoiceId(v))}" ${ttsVoiceId(v) === tts.voice || v.name === tts.voice ? "selected" : ""}>${esc(ttsVoiceLabel(v, voices))}</option>`).join("")}</select><button class="btn ghost small" data-tts-preview title="Écouter un extrait avec cette voix">▶ Essayer</button>
      <span class="muted" style="font-size:11px">${voices.length} voix française(s) proposée(s) par le navigateur${ttsIsApple() ? " · les voix Premium téléchargées se choisissent dans Réglages → Accessibilité → Contenu énoncé → Voix, puis « Voix de l'appareil » ici" : ""}</span>`;
  const rOpts = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map((r) => `<option value="${r}" ${Math.abs(tts.rate - r) < 0.01 ? "selected" : ""}>×${r}</option>`).join("");
  return `<div class="md-ctl"><span>Lecture à voix haute</span><div class="inline" style="gap:6px;flex-wrap:wrap">
      ${tts.playing ? `<button class="btn small" data-tts-stop>■ Arrêter</button>` : ttsStartButtons(canRead)}
      <select data-tts-rate style="width:auto" title="Vitesse">${rOpts}</select>${vOpts}</div>${canRead ? `<div style="margin-top:4px">${ttsStatsLine()}</div>` : ""}</div>`;
}
// Boutons de départ : reprendre là où on s'était arrêté, lire depuis le début / la page affichée, ou depuis un chapitre.
function ttsStartButtons(canRead) {
  const d = reader.kind === "pdf" ? currentPdf() : currentDoc();
  const pos = d && canRead ? ttsPosOf(d.id) : null;
  let html = "";
  if (pos && pos.kind === reader.kind && (pos.idx > 0 || pos.page > 1)) {
    const pct = pos.kind === "pdf" ? `page ${pos.page}${tts.pages || (pdfOpen && pdfOpen.doc) ? " / " + (pdfOpen ? pdfOpen.doc.numPages : "") : ""}` : `${Math.round(100 * pos.idx / Math.max(1, pos.total))} %`;
    html += `<button class="btn small" data-tts-resume-doc title="Reprendre là où tu t'étais arrêté">▶ Reprendre (${esc(pct)})</button>`;
  }
  html += `<button class="btn ${pos ? "secondary" : ""} small" data-tts-play ${canRead ? "" : "disabled"}>🔊 ${pos ? "Depuis le début" : "Lire"}${reader.kind === "pdf" && pdfOpen ? ` (page ${Math.min(pdfPageNow || 1, pdfOpen.doc.numPages)})` : ""}</button>`;
  if (reader.kind === "md" && canRead && d) {
    const built = ttsBuildMd(readerLib.texts[d.id] || "");
    if (built.chapters.length > 1) html += `<select data-tts-chapter style="width:auto;max-width:220px"><option value="">Lire à partir du chapitre…</option>${built.chapters.map((c) => `<option value="${c.idx}">${esc(c.title.slice(0, 60))}</option>`).join("")}</select>`;
  }
  return html;
}
function ttsBarHtml() {
  if (!tts.playing) return "";
  const c = tts.chunks[tts.idx];
  let restWords = tts.chunks.slice(tts.idx).reduce((t, x) => t + countWords(x.t), 0);
  if (tts.kind === "pdf" && ttsStats[tts.docId] && ttsStats[tts.docId].done) for (let p = tts.page + 1; p <= tts.pages; p++) restWords += ttsStats[tts.docId].pages[p] || 0;
  const chap = tts.kind === "md" && tts.chapters && tts.chapters.length ? (tts.chapters.filter((c) => c.idx <= tts.idx).slice(-1)[0] || null) : null;
  const where = (tts.kind === "pdf" ? `page ${tts.page} / ${tts.pages}` : `${Math.round(100 * tts.idx / Math.max(1, tts.chunks.length))} %${chap ? " · " + chap.title.slice(0, 40) : ""}`) + ` · reste ${ttsDuration(restWords)}${ttsWake && tts.kind !== "text" ? " · écran maintenu allumé" : ""}`;
  return `<div class="tts-bar" id="ttsBar">
      <button class="btn ghost small" data-tts-skip="-1" title="Phrase précédente">⏮</button>
      ${tts.paused ? `<button class="btn small" data-tts-resume>▶ Reprendre</button>` : `<button class="btn small" data-tts-pause>⏸ Pause</button>`}
      <button class="btn ghost small" data-tts-skip="1" title="Phrase suivante">⏭</button>
      <button class="btn ghost small" data-tts-stop title="Arrêter">■</button>
      <div class="grow" style="min-width:0"><div class="muted" style="font-size:11px">${tts.loading ? "Lecture du texte…" : esc(where)}</div><div class="tts-now">${c ? esc(c.t.slice(0, 140)) : ""}</div></div></div>`;
}
function ttsBar() {
  const host = document.getElementById("content"); if (!host) return;
  let el = document.getElementById("ttsBar");
  const html = ttsBarHtml();
  if (!html) { if (el) el.remove(); const b = host.querySelector("[data-tts-play],[data-tts-stop]"); if (b && !tts.playing) render(); return; }
  try {
    if (!el) { const tmp = document.createElement("div"); tmp.innerHTML = html; host.appendChild(tmp.firstElementChild || tmp); el = document.getElementById("ttsBar"); }
    else el.outerHTML = html;
    wireTts(host);
  } catch (e) { render(); }
}
function wireTts(c) {
  const q = (sel) => c.querySelectorAll(sel);
  q("[data-tts-play]").forEach((b) => b.onclick = () => ttsStart());
  q("[data-tts-text]").forEach((b) => b.onclick = () => { const k = b.dataset.ttsText; if (ttsTexts[k]) ttsStartText(ttsTexts[k], k, view.section); });
  q("[data-tts-resume-doc]").forEach((b) => b.onclick = () => ttsStart({ resume: true }));
  q("[data-tts-chapter]").forEach((s) => s.onchange = () => { if (s.value !== "") ttsStart({ chunkIdx: Number(s.value) }); });
  q("[data-tts-stop]").forEach((b) => b.onclick = () => { ttsStop(true); render(); });
  q("[data-tts-pause]").forEach((b) => b.onclick = ttsPause);
  q("[data-tts-resume]").forEach((b) => b.onclick = ttsResume);
  q("[data-tts-skip]").forEach((b) => b.onclick = () => ttsSkip(Number(b.dataset.ttsSkip)));
  q("[data-tts-rate]").forEach((s) => s.onchange = () => ttsSetRate(s.value));
  q("[data-tts-voice]").forEach((s) => s.onchange = () => ttsSetVoice(s.value));
  q("[data-tts-preview]").forEach((b) => b.onclick = ttsPreview);
}

// ----------------------------- Outils PDF -----------------------------
// Tout se fait dans le navigateur : aucun fichier n'est envoyé sur un serveur.
// Les bibliothèques (pdf-lib, pdf.js) sont embarquées dans le site et chargées
// seulement quand cette section est utilisée, pour ne pas alourdir l'app.
let pdfTool = "fusion";
let pdfFiles = [];            // [{name, size, bytes}]
let pdfBusy = "", pdfLog = "";

function pdfSay(msg) { pdfLog = msg; if (view.section === "reader" && docTab === "outils") render(); }
function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-src="${src}"]`)) return resolve();
    const el = document.createElement("script");
    el.src = src; el.async = true; el.setAttribute("data-src", src);
    el.onload = () => resolve(); el.onerror = () => reject(new Error("Chargement impossible : " + src));
    document.head.appendChild(el);
  });
}
async function needPdfLib() {
  if (!window.PDFLib) { pdfSay("Chargement de l'outil…"); await loadScript("vendor/pdf-lib.min.js"); }
  if (!window.PDFLib) throw new Error("Bibliothèque PDF indisponible.");
  return window.PDFLib;
}
async function needPdfJs() {
  if (!window.pdfjsLib) {
    await loadScript("vendor/pdf.min.js");
    if (!window.pdfjsLib) throw new Error("Moteur PDF indisponible (fichier vendor/pdf.min.js non chargé).");
  }
  // toujours vérifié : sans worker, pdf.js ne peut rien afficher
  const opts = window.pdfjsLib.GlobalWorkerOptions;
  if (opts && !opts.workerSrc) opts.workerSrc = "vendor/pdf.worker.min.js";
  return window.pdfjsLib;
}
function downloadBytes(name, bytes, type) {
  const blob = new Blob([bytes], { type: type || "application/pdf" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// --- 1. Fusionner plusieurs PDF ---
async function pdfMerge() {
  if (pdfFiles.length < 2) { alert("Ajoute au moins deux fichiers PDF."); return; }
  pdfBusy = "fusion"; render();
  try {
    const { PDFDocument } = await needPdfLib();
    const out = await PDFDocument.create();
    let pages = 0;
    for (const f of pdfFiles) {
      pdfSay(`Lecture de ${f.name}…`);
      const src = await PDFDocument.load(f.bytes, { ignoreEncryption: true });
      const copied = await out.copyPages(src, src.getPageIndices());
      copied.forEach((pg) => { out.addPage(pg); pages++; });
    }
    pdfSay("Assemblage…");
    const bytes = await out.save({ useObjectStreams: true });
    downloadBytes("operations01-fusion.pdf", bytes);
    pdfSay(`Fusion terminée : ${pages} page(s), ${fmtSize(bytes.length)}.`);
  } catch (e) { pdfSay("Échec : " + e.message); }
  pdfBusy = ""; render();
}

// --- 2. Convertir un PDF en Markdown ---
// Le texte est extrait avec ses positions et sa taille de police, ce qui permet de
// reconstituer titres, paragraphes et listes. Un PDF scanné (image pure) n'a pas de
// texte à extraire : on le signale au lieu de produire un fichier vide.
// Reconstitue un Markdown à partir des lignes extraites (texte, taille, ordonnée).
// La taille de police dominante sert de référence : au-dessus, c'est un titre.
function linesToMarkdown(lines, title) {
  const sizes = lines.filter((l) => l.text).map((l) => Math.round(l.size));
  const freq = {}; sizes.forEach((v) => { freq[v] = (freq[v] || 0) + 1; });
  const body = Number(Object.keys(freq).sort((a, b) => freq[b] - freq[a])[0]) || 10;
  const isList = (t) => /^([-*+]|\d+[.)])\s+/.test(t);
  const isHead = (t) => /^#{1,6}\s/.test(t);
  const blocks = [];            // un bloc = un paragraphe, un titre ou une liste
  let prev = null;
  lines.forEach((l) => {
    if (l.brk) { blocks.push("---"); prev = null; return; }
    if (!l.text) return;
    const t = l.text, ratio = l.size / body;
    let out;
    if (ratio >= 1.6) out = "# " + t;
    else if (ratio >= 1.3) out = "## " + t;
    else if (ratio >= 1.15) out = "### " + t;
    else if (/^([-•·▪–]|\d+[.)])\s+/.test(t)) out = t.replace(/^[•·▪–]\s+/, "- ");
    else out = t;
    // éléments de liste consécutifs : même bloc, une ligne chacun
    if (prev && isList(out) && isList(prev.last)) {
      blocks[blocks.length - 1] += "\n" + out;
      prev = { last: out, ratio, y: l.y };
      return;
    }
    // lignes d'un même paragraphe : on recolle (corps de texte, sans ponctuation finale)
    if (prev && ratio < 1.15 && prev.ratio < 1.15 && !isList(out) && !isList(prev.last) && !isHead(prev.last)
        && Math.abs(prev.y - l.y) < body * 2.2 && !/[.!?:;»)]$/.test(prev.last)) {
      blocks[blocks.length - 1] += " " + out;
      prev = { last: blocks[blocks.length - 1], ratio, y: l.y };
      return;
    }
    blocks.push(out);
    prev = { last: out, ratio, y: l.y };
  });
  return `# ${title}\n\n` + blocks.join("\n\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
async function pdfToMarkdown() {
  if (pdfFiles.length !== 1) { alert("Choisis un seul fichier PDF à convertir."); return; }
  pdfBusy = "markdown"; render();
  const f = pdfFiles[0];
  try {
    const pdfjs = await needPdfJs();
    const src = await pdfjs.getDocument({ data: f.bytes.slice(0), standardFontDataUrl: "vendor/standard_fonts/" }).promise;
    const lines = [];
    for (let i = 1; i <= src.numPages; i++) {
      pdfSay(`Page ${i} / ${src.numPages}…`);
      const page = await src.getPage(i);
      const tc = await page.getTextContent();
      // regroupement des fragments par ligne (même ordonnée, à la tolérance près)
      const rows = [];
      tc.items.forEach((it) => {
        if (!it.str) return;
        const y = Math.round(it.transform[5]);
        const size = Math.abs(it.transform[0]) || 10;
        let row = rows.find((r) => Math.abs(r.y - y) <= Math.max(2, size * 0.4));
        if (!row) { row = { y, size, parts: [] }; rows.push(row); }
        row.size = Math.max(row.size, size);
        row.parts.push({ x: it.transform[4], s: it.str });
      });
      rows.sort((a, b) => b.y - a.y);
      rows.forEach((r) => {
        r.parts.sort((a, b) => a.x - b.x);
        const text = r.parts.map((p) => p.s).join("").replace(/\s+/g, " ").trim();
        if (text) lines.push({ text, size: r.size, y: r.y, page: i });
      });
      if (i < src.numPages) lines.push({ text: "", size: 0, y: 0, page: i, brk: true });
    }
    if (!lines.some((l) => l.text)) throw new Error("Aucun texte trouvé : ce PDF est probablement un scan (image). Une reconnaissance de caractères serait nécessaire.");
    const text = linesToMarkdown(lines, f.name.replace(/\.pdf$/i, ""));
    downloadBytes(f.name.replace(/\.pdf$/i, "") + ".md", text, "text/markdown;charset=utf-8");
    pdfSay(`Conversion terminée : ${src.numPages} page(s), ${fmtSize(text.length)} de Markdown.`);
  } catch (e) { pdfSay("Échec : " + e.message); }
  pdfBusy = ""; render();
}

function renderPdfTools() {
  const tabs = [["fusion", "Fusionner"], ["markdown", "PDF → Markdown"]]
    .map(([id, lbl]) => `<button class="chip ${pdfTool === id ? "active" : ""}" data-pdftab="${id}">${lbl}</button>`).join("");
  const multi = pdfTool === "fusion";
  const files = pdfFiles.map((f, i) => `<div class="md-item" style="cursor:default">
      <span class="md-num">${i + 1}</span>
      <div class="grow" style="min-width:0"><div class="md-item-t">${esc(f.name)}</div>
        <div class="md-item-s">${esc(fmtSize(f.size))}</div></div>
      ${multi ? `<button class="btn ghost small" data-pdf-move="-1" data-i="${i}" ${i === 0 ? "disabled" : ""} title="Monter">↑</button>
      <button class="btn ghost small" data-pdf-move="1" data-i="${i}" ${i === pdfFiles.length - 1 ? "disabled" : ""} title="Descendre">↓</button>` : ""}
      <button class="btn ghost small" data-pdf-del="${i}" title="Retirer">✕</button>
    </div>`).join("");

  let panel = "";
  if (pdfTool === "fusion") {
    panel = `<div class="muted" style="font-size:13px;margin-bottom:10px">Les PDF sont assemblés dans l'ordre de la liste — utilise ↑ ↓ pour le modifier.</div>
      <button class="btn" data-pdf-run ${pdfFiles.length < 2 || pdfBusy ? "disabled" : ""}>${pdfBusy === "fusion" ? "Fusion en cours…" : "Fusionner en un seul PDF"}</button>`;
  } else {
    panel = `<div class="muted" style="font-size:13px;margin-bottom:10px">Le texte est extrait avec sa mise en forme approximative : les titres sont déduits de la taille de police, et les paragraphes reconstitués. Un PDF scanné (image pure) ne contient pas de texte à extraire.</div>
      <button class="btn" data-pdf-run ${pdfFiles.length !== 1 || pdfBusy ? "disabled" : ""}>${pdfBusy === "markdown" ? "Conversion en cours…" : "Convertir en Markdown"}</button>`;
  }

  return `<div class="toolbar"><div class="page-title grow" style="margin:0">Outils PDF</div>
      ${pdfFiles.length ? '<button class="btn ghost small" data-pdf-clear>Vider</button>' : ""}
      <button class="btn secondary" data-pdf-add>📂 Choisir des PDF</button></div>
    <div class="chip-row" style="margin-bottom:14px">${tabs}</div>
    <div class="md-layout">
      <div class="md-side">
        <div class="section-h" style="margin-top:0">Fichiers <span class="muted">(${pdfFiles.length})</span></div>
        <div class="md-list">${files || '<div class="muted" style="font-size:13px">Aucun fichier sélectionné.</div>'}</div>
      </div>
      <div class="md-main">
        <div class="card">${panel}
          ${pdfLog ? `<div class="muted" style="font-size:13px;margin-top:10px">${esc(pdfLog)}</div>` : ""}</div>
        <div class="muted" style="font-size:12px;margin-top:12px;line-height:1.5">🔒 Le traitement a lieu entièrement dans ton navigateur : aucun fichier n'est envoyé sur Internet.</div>
      </div>
    </div>`;
}

// ----------------------------- Recherche globale -----------------------------
let searchQ = "";
function renderSearch() {
  const q = searchQ.trim().toLowerCase();
  const results = [];
  if (q) {
    const has = (s) => String(s || "").toLowerCase().includes(q);
    state.missions.forEach((m) => { if (has(m.title) || has(companyName(m.companyId))) results.push({ sec: "missions", id: m.id, ic: "📁", title: m.title || "Projet", sub: companyName(m.companyId) }); });
    state.contacts.forEach((c) => { if (has(contactName(c)) || has(c.organization) || has(c.email) || has(c.jobTitle)) results.push({ sec: "contacts", id: c.id, ic: "👥", title: contactName(c), sub: [c.jobTitle, c.organization].filter(Boolean).join(" · ") }); });
    state.companies.forEach((c) => { if (has(c.name)) results.push({ sec: "groupe", id: c.id, ic: "🏢", title: c.name || "Société", sub: "" }); });
    state.invoices.forEach((v) => { if (has(v.title) || has(v.categoryName) || has(companyName(v.companyId))) results.push({ sec: "finances", id: v.id, ic: "€", title: v.title || "Facture", sub: `${euros(v.amount)} · ${companyName(v.companyId)}` }); });
    state.tasks.forEach((t) => { if (has(t.title)) results.push({ sec: "tasks", id: null, ic: "✅", title: t.title || "Tâche", sub: taskStatusLabel(t.status) }); });
    state.actions.forEach((a) => { if (has(a.title) || has(a.recipientName)) results.push({ sec: "actions", id: a.id, ic: "🎫", title: a.title || "Action", sub: a.recipientName || "" }); });
    state.rendezvous.forEach((r) => { if (has(r.title) || has(r.withName)) results.push({ sec: "rendezvous", id: r.id, ic: "📅", title: r.title || "Rendez-vous", sub: rdvWhen(r) }); });
    state.deals.forEach((d) => { if (has(d.title) || has(d.notes)) { const p = pipelineOf(d.pipelineId); results.push({ sec: "pipelines", id: d.id, ic: "🧭", title: d.title || "Fiche", sub: p ? `${p.name} · ${stageOf(p, d.stageId).name}` : "" }); } });
  }
  const rows = results.map((r) => `<div class="row" data-search-open="${r.sec}" data-search-id="${r.id || ""}" style="border-left-color:var(--primary)">
    <span class="ic">${r.ic}</span><div class="grow"><div class="r-title">${esc(r.title)}</div><div class="r-sub">${esc(r.sub)}</div></div></div>`).join("");
  return `<div class="page-title">Recherche</div>
    <input id="globalSearch" placeholder="Rechercher un projet, un contact, une facture…" value="${esc(searchQ)}" style="margin-bottom:14px"/>
    ${q ? `<div class="muted" style="font-size:13px;margin-bottom:8px">${results.length} résultat(s)</div><div class="list">${rows || '<div class="center-empty">Aucun résultat.</div>'}</div>` : '<div class="center-empty">Tape un mot-clé pour chercher dans toutes les sections.</div>'}`;
}

// ----------------------------- Relances (analyse des mails) -----------------------------
// Une entrée par boîte mail : « main » pour le compte relié, puis les boîtes
// secondaires déclarées dans state.mailboxes (chacune a son fichier d'analyse).
let mailStore = {};
let mailData = null, mailLoading = false, mailLoadedAt = 0;
const MAIL_RETRY = 5 * 60000;    // après un échec ou un fichier absent
const MAIL_FRESH = 15 * 60000;   // relecture automatique quand les analyses datent (script toutes les 15 min)
// Écrans qui montrent les analyses de mails : Relances, la page d'un projet, et (lien « Correspondance »)
// la page d'un message ou d'un contact.
const mailVisible = () => view.section === "relances" || (["missions", "atraiter", "contacts"].indexOf(view.section) > -1 && !!view.detailId);
async function loadMails() {
  if (!(window.DriveSync && DriveSync.isConnected())) return;
  if (mailLoading) return;
  mailLoadedAt = Date.now();
  mailLoading = true; if (mailVisible()) render();
  try { mailStore.main = await DriveSync.readMails(); } catch (e) { mailStore.main = null; }
  mailData = mailStore.main;
  for (const b of (state.mailboxes || [])) {
    try { mailStore[b.id] = await DriveSync.readMailbox(b.fileName); } catch (e) { mailStore[b.id] = null; }
  }
  mailLoading = false; if (mailVisible()) render();
  refreshNotifications();
  try { pruneClassements(); } catch (e) {}
}
// Ajoute une boîte secondaire : crée son fichier d'analyse, le partage avec ce
// compte (écriture) ainsi que le fichier de données (lecture, pour les contacts).
async function addMailbox(label, email) {
  email = String(email || "").trim().toLowerCase();
  if (!email || email.indexOf("@") === -1) { alert("Adresse e-mail invalide."); return; }
  if ((state.mailboxes || []).some((b) => b.email === email)) { alert("Cette boîte est déjà déclarée."); return; }
  const slug = email.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const fileName = `operations01-mails-${slug}.json`;
  mailLoading = true; render();
  try {
    const fileId = await DriveSync.ensureMailbox(fileName);
    let shared = true, dataShared = true;
    try { await DriveSync.shareFile(fileId, email, "writer"); } catch (e) { shared = false; }
    try { const did = await DriveSync.dataFileId(); if (did) await DriveSync.shareFile(did, email, "reader"); else dataShared = false; } catch (e) { dataShared = false; }
    state.mailboxes = state.mailboxes || [];
    state.mailboxes.push({ id: uid(), label: label || email, email, fileName, fileId, shared, dataShared, createdAt: Date.now() });
    save();
    mailLoading = false; render();
    mailboxHelp(state.mailboxes[state.mailboxes.length - 1]);
  } catch (e) {
    mailLoading = false; render();
    alert("Impossible de préparer cette boîte : " + e.message);
  }
}
function mailboxHelp(b) {
  showModal(`<div class="modal-head"><strong class="grow">Relier la boîte ${esc(b.email)}</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <ol class="mb-steps">
      <li>Connecte-toi à Google avec <strong>${esc(b.email)}</strong>, puis ouvre <a href="https://script.google.com" target="_blank" rel="noopener">script.google.com</a> → <strong>Nouveau projet</strong>.</li>
      <li>Colle le contenu du fichier <code>appsscript-mails.gs</code> (le même script que pour la boîte principale).</li>
      <li>En haut du script, renseigne :<br><code>var FICHIER_MAILS_ID = "${esc(b.fileId)}";</code>
        <button class="btn ghost small" data-copy="${esc(b.fileId)}">Copier l'identifiant</button></li>
      <li>Exécute <strong>installerAnalyseMails</strong> et autorise l'accès (Gmail + Drive). Pour tester tout de suite : exécute <strong>analyserMails</strong>.</li>
    </ol>
    <div class="muted" style="font-size:13px">${b.shared ? "Le fichier d'analyse a été partagé avec cette adresse (écriture)." : "⚠️ Le partage automatique a échoué : partage à la main le fichier « " + esc(b.fileName) + " » (Drive) avec cette adresse, en écriture."}
      ${b.dataShared ? " Le fichier de données lui est partagé en lecture (contacts)." : " Le fichier de données n'a pas pu être partagé : les relances de contacts ne seront pas calculées pour cette boîte, mais la correspondance le sera."}</div>
    <div style="margin-top:12px"><button class="btn" data-modal-close>Fermer</button></div>`);
  document.querySelectorAll("[data-modal-close]").forEach((b) => b.onclick = closeModal);
  const cp = document.querySelector("[data-copy]");
  if (cp) cp.onclick = () => { try { navigator.clipboard.writeText(cp.dataset.copy); toast("Identifiant copié"); } catch (e) {} };
}
function renderMailboxes() {
  const main = mailStore.main;
  const line = (label, email, sub, btns) => `<div class="row" style="cursor:default;border-left-color:var(--activity)">
    <span class="ic">📮</span><div class="grow"><div class="r-title">${esc(label)}</div><div class="r-sub">${esc(email)}${sub ? ` · ${sub}` : ""}</div></div>${btns || ""}</div>`;
  const when = (d) => d && d.generatedAt ? `dernière analyse ${new Date(d.generatedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · ${(d.threads || []).length} fils` : "script pas encore exécuté";
  const rows = [line("Boîte principale", (main && main.mailbox) || "compte relié à l'app", when(main))]
    .concat((state.mailboxes || []).map((b) => line(b.label || b.email, b.email, when(mailStore[b.id]),
      `<button class="btn ghost small" data-mailbox-help="${b.id}">Marche à suivre</button><button class="btn ghost small" data-del-mailbox="${b.id}" title="Retirer">✕</button>`)));
  return `<div class="section-h">📮 Boîtes mail <span class="muted">(${(state.mailboxes || []).length + 1})</span></div>
    <div class="list">${rows.join("")}</div>
    <div class="card" style="margin-top:10px"><div class="inline" style="flex-wrap:wrap">
      <input id="mbLabel" class="grow" placeholder="Nom (ex. Boîte perso)" style="min-width:140px"/>
      <input id="mbEmail" class="grow" type="email" placeholder="adresse@gmail.com" inputmode="email" style="min-width:200px"/>
      <button class="btn small" data-add-mailbox>+ Ajouter une boîte</button></div>
      <div class="muted" style="font-size:13px;margin-top:6px">Chaque boîte est lue par le script Google installé dans son compte. Une boîte qui n'est pas chez Google (Outlook, OVH…) peut être rapatriée dans l'une de tes boîtes Gmail (Gmail → Paramètres → Comptes → « Consulter d'autres comptes de messagerie »), puis lue par ce script.</div></div>`;
}
function mailRow(it, extra) {
  const link = it.link ? `<a class="btn ghost small" href="${esc(it.link)}" target="_blank" rel="noopener">Ouvrir</a>` : "";
  const info = [extra ? extra(it) : null, it.date ? fmtDate((it.date || "").slice(0, 10)) : null].filter(Boolean).join(" · ");
  return `<div class="row" style="cursor:default;border-left-color:var(--activity)">
    <div class="grow"><div class="r-title">${esc(it.subject || "(sans objet)")}</div>
      <div class="r-sub">${esc(it.name || it.from || "")}${info ? ` · ${esc(info)}` : ""}</div></div>${link}</div>`;
}
// Bloc « Justificatifs manquants » (données locales, toujours à jour).
function receiptsBlock() {
  const miss = missingReceipts();
  if (!miss.length) return `<div class="section-h">🧾 Justificatifs manquants <span class="muted">(0)</span></div>
    <div class="muted" style="padding:4px 2px;font-size:14px">Toutes les écritures ont un justificatif. 👌</div>`;
  const rows = miss.slice(0, 60).map((v) => `<div class="row" data-open-invoice="${v.id}" style="border-left-color:#d23c3c">
    <div class="grow"><div class="r-title">${esc(v.title || "Écriture sans intitulé")}</div>
      <div class="r-sub">${[fmtDate(v.startDate), euros(v.amount), esc(companyName(v.companyId)), v.direction === "recette" ? "Recette" : "Dépense"].filter(Boolean).join(" · ")}</div></div>
    <span class="muted">›</span></div>`).join("");
  return `<div class="section-h">🧾 Justificatifs manquants <span class="muted">(${miss.length})</span></div>
    <div class="muted" style="font-size:13px;margin-bottom:6px">Ouvre l'écriture pour coller le lien du justificatif, ou coche « Aucun justificatif nécessaire ».</div>
    <div class="list">${rows}</div>
    ${miss.length > 60 ? `<div class="muted" style="font-size:13px;margin-top:6px">… et ${miss.length - 60} autre(s).</div>` : ""}`;
}
function renderRelances() {
  const head = `<div class="toolbar"><div class="page-title grow" style="margin:0">Relances</div>
      <button class="btn secondary small" data-mail-refresh>${mailLoading ? "…" : icon("refresh") + " Rafraîchir"}</button></div>`;
  const receipts = receiptsBlock();
  if (!(window.DriveSync && DriveSync.isConnected()))
    return head + receipts + `<div class="section-h">${icon("mail")} Suivi des mails</div><div class="center-empty">Connecte-toi à Google Drive (menu de gauche) pour activer le suivi des mails.</div>`;
  const m = mailData;
  const boxes = renderMailboxes();
  if (!m && !Object.keys(mailStore).some((k) => mailStore[k])) return head + receipts + boxes + `<div class="section-h">${icon("mail")} Suivi des mails</div>` + (mailLoading
    ? '<div class="center-empty">Chargement…</div>'
    : `<div class="center-empty">Aucune analyse disponible.<br>Installe le script « Mails » (voir la marche à suivre) : il analysera ta boîte Gmail chaque heure et remplira cet onglet.</div>`);
  // Toutes les boîtes sont fusionnées ; l'étiquette de la boîte est ajoutée
  // quand il y en a plusieurs.
  const multi = Object.keys(mailStore).filter((k) => mailStore[k]).length > 1;
  const merged = (field) => {
    const out = [];
    Object.keys(mailStore).forEach((k) => { const d = mailStore[k]; if (d) (d[field] || []).forEach((x) => out.push(Object.assign({ box: mailboxLabel(k) }, x, { link: gmailLink(x.link, d.mailbox) }))); });
    return out.sort((x, y) => (y.date || "").localeCompare(x.date || ""));
  };
  const grp = (title, ic, arr, extra) => `<div class="section-h">${ic} ${title} <span class="muted">(${(arr || []).length})</span></div>
    <div class="list">${(arr || []).length ? arr.map((x) => mailRow(x, (it) => [extra ? extra(it) : null, multi ? it.box : null].filter(Boolean).join(" · "))).join("") : '<div class="muted" style="padding:4px 2px">—</div>'}</div>`;
  const when = m && m.generatedAt ? `Dernière analyse : ${new Date(m.generatedAt).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}` : "";
  return head + receipts + boxes + `<div class="muted" style="font-size:13px;margin:14px 0 8px">${esc(when)}</div>`
    + grp("Non lus de contacts", "📩", merged("unread"))
    + grp("À relancer", "⏰", merged("relance"), (it) => `sans réponse depuis ${it.jours != null ? it.jours : "?"} j`)
    + grp("Nouveaux expéditeurs", "🆕", merged("nouveau"))
    + grp("Rendez-vous à préparer", "📅", merged("rdvPrep"));
}

// ----------------------------- Missions -----------------------------
function missionTotal(m) { return (m.entries || []).reduce((t, e) => t + entryElapsed(e), 0); }
function entryElapsed(e) { const run = e.timerStartedAt ? (Date.now() - e.timerStartedAt) / 1000 : 0; return (e.accumulatedSeconds || 0) + run; }
// Fixe le temps d'un élément (saisie ou correction manuelle).
// Si un chrono tourne, il repart de la valeur corrigée au lieu de s'y ajouter.
function setEntryDuration(e, seconds) {
  e.accumulatedSeconds = Math.max(0, seconds || 0);
  if (e.timerStartedAt) e.timerStartedAt = Date.now();
}
// Dates repères d'une mission.
// Démarrage : date saisie si renseignée, sinon 1er événement, sinon création.
function missionStart(m) {
  if (m.startDate) return m.startDate;
  const d = (m.entries || []).map((e) => e.date).filter(Boolean).sort();
  if (d.length) return d[0];
  return m.createdAt ? new Date(m.createdAt).toISOString().slice(0, 10) : "";
}
// Dernier événement : date la plus récente de l'historique.
function missionLast(m) {
  const d = (m.entries || []).map((e) => e.date).filter(Boolean).sort();
  return d.length ? d[d.length - 1] : "";
}
const missionCreated = (m) => m.createdAt || (m.startDate ? new Date(m.startDate + "T12:00:00").getTime() : 0);
// Classement par ordre alphabétique par défaut. Les autres tris sont stables :
// à date identique (données importées en bloc), l'ordre d'origine est conservé.
let missionView = "liste", missionSort = "nom";
const MISSION_SORTS = [["nom", "Nom (A→Z)"], ["creation", "Création"], ["recent", "Dernier événement"]];
function sortMissions(arr) {
  const a = [...arr];
  if (missionSort === "nom") a.sort((x, y) => (x.title || "").localeCompare(y.title || "", "fr", { sensitivity: "base" }));
  else if (missionSort === "recent") a.sort((x, y) => (missionLast(y) || "").localeCompare(missionLast(x) || "") || missionCreated(y) - missionCreated(x));
  else a.sort((x, y) => missionCreated(x) - missionCreated(y));   // ordre chronologique de création
  return a;
}
function sortedMissions() { return sortMissions(state.missions); }
const missionRunning = (m) => (m.entries || []).some((e) => e.timerStartedAt);
const anyTimerRunning = () => state.missions.some(missionRunning);
function renderMissions() {
  if (view.detailId) return renderMissionDetail(view.detailId);
  const all = sortedMissions();
  const nbRunning = all.filter(missionRunning).length;
  const banner = nbRunning
    ? `<div class="run-banner"><span class="run-dot"></span>
        <span class="grow">${nbRunning} chronomètre(s) en cours</span>
        <button class="btn danger small" data-stop-all>■ Tout arrêter</button></div>`
    : "";
  const viewChips = [["liste", "Liste"], ["kanban", "Kanban"]]
    .map(([id, lbl]) => `<button class="chip ${missionView === id ? "active" : ""}" data-mview="${id}">${lbl}</button>`).join("");
  const sortOpts = MISSION_SORTS.map(([id, lbl]) => `<option value="${id}" ${missionSort === id ? "selected" : ""}>${lbl}</option>`).join("");
  // Sur mobile, les actions secondaires passent dans un menu « ⋯ » et le bouton
  // « + Nouveau projet » est remplacé par le bouton flottant.
  const actions = `<button class="btn secondary small" data-import>Importer</button>
      <button class="btn secondary small" data-export>Exporter</button>
      <button class="btn danger small" data-reset>Réinitialiser</button>`;
  const head = `<div class="toolbar nowrap"><div class="page-title grow" style="margin:0">Projets</div>
      <span class="tb-actions desk-only">${actions}<button class="btn" data-add-mission>+ Nouveau projet</button></span>
      ${moreMenu(actions)}</div>
    <div class="toolbar nowrap" style="margin-bottom:12px">
      <div class="chip-row">${viewChips}</div>
      <span class="grow"></span>
      <label class="md-ctl sort-ctl"><span>Trier par</span>
        <select id="missionSort" style="width:auto">${sortOpts}</select></label></div>`;

  const meta = (m) => {
    const n = (m.entries || []).length;
    const parts = [`${n} élément${n > 1 ? "s" : ""}`,
      `⏱ <span class="timer${missionRunning(m) ? " running" : ""}" data-total="${m.id}">${fmtDuration(missionTotal(m))}</span>`];
    if (m.companyId) parts.push(esc(companyName(m.companyId)));
    return parts.join(" · ");
  };
  const dates = (m) => {
    const st = missionStart(m), la = missionLast(m);
    return `Début ${st ? esc(fmtDate(st)) : "—"} · Dernier ${la ? esc(fmtDate(la)) : "—"}`;
  };

  if (missionView === "kanban") {
    const cols = STATUSES.map((st, idx) => {
      const items = sortMissions(state.missions.filter((m) => (m.statusCode || "aDemarrer") === st.code));
      const cards = items.map((m) => {
        const run = missionRunning(m);
        return `<div class="kb-card mission-card" data-mission-card="${m.id}" style="border-left-color:${run ? "#d23c3c" : "var(--primary)"}">
          <div class="kb-title-row"><span class="grow">${esc(m.title || "Nouveau projet")}</span>${run ? '<span class="run-dot" title="Chronomètre en cours"></span>' : ""}</div>
          <div class="kb-meta">${meta(m)}</div>
          <div class="kb-meta">${dates(m)}</div>
          <div class="kb-actions">
            <button class="btn ghost small" data-open-mission="${m.id}">Ouvrir</button>
            <span class="grow"></span>
            <button class="btn ghost small" data-mission-move="-1" data-m="${m.id}" ${idx === 0 ? "disabled" : ""} title="Colonne précédente">‹</button>
            <button class="btn ghost small" data-mission-move="1" data-m="${m.id}" ${idx === STATUSES.length - 1 ? "disabled" : ""} title="Colonne suivante">›</button>
          </div></div>`;
      }).join("");
      return `<div class="kb-col" data-mission-col="${st.code}">
        <div class="kb-head"><span class="grow">${st.label}</span><span class="kb-count">${items.length}</span></div>
        <div class="kb-body">${cards || '<div class="kb-empty">Aucun projet</div>'}</div></div>`;
    }).join("");
    return head + banner
      + `<div class="muted" style="font-size:12px;margin-bottom:10px">Glisse un projet vers une autre colonne pour changer son statut, ou utilise ‹ ›.</div>
         <div class="kb-board cols4">${cols}</div>
         <button class="btn fab" data-add-mission>+</button>`;
  }

  const row = (m) => {
    const run = missionRunning(m);
    return `<div class="row" data-open-mission="${m.id}" style="border-left-color:${run ? "#d23c3c" : "var(--primary)"}">
      <div class="grow"><div class="r-head"><span class="r-title">${esc(m.title || "Nouveau projet")}</span>
          ${run ? '<span class="run-dot" title="Chronomètre en cours"></span>' : ""}
          <span class="badge ${m.statusCode}">${statusLabel(m.statusCode)}</span></div>
        <div class="r-sub">${meta(m)}</div>
        <div class="r-sub">${dates(m)}</div></div></div>`;
  };
  // Les projets terminés sont mis à part, dans un volet replié en bas de la liste ; chaque
  // groupe garde le tri choisi.
  const done = all.filter(missionDone), active = all.filter((m) => !missionDone(m));
  const doneHtml = done.length
    ? `<details class="done-box" ${doneOpen ? "open" : ""} data-done-box><summary><span class="grow">Projets terminés</span><span class="muted">${done.length}</span></summary>
         <div class="list">${done.map(row).join("")}</div></details>`
    : "";
  return head + renderTodo() + renderBrief() + banner
    + `<div class="list">${active.length ? active.map(row).join("") : `<div class="center-empty">${all.length ? "Aucun projet en cours." : "Aucun projet."}</div>`}</div>
       ${doneHtml}
       <button class="btn fab" data-add-mission>+</button>`;
}
const missionDone = (m) => (m.statusCode || "aDemarrer") === "terminee";
let doneOpen = false;
try { doneOpen = localStorage.getItem("op01_doneOpen") === "1"; } catch (e) {}

// ----------------------------- Projet : fiche à trois vues -----------------------------
// Résumé · Gestion de projet (tâches par section) · Correspondance (mails liés).
let projectTab = "resume", projectTabFor = null;
const PROJECT_TABS = [["resume", "Résumé"], ["gestion", "Gestion de projet"], ["chrono", "Chronologie"], ["courrier", "Correspondance"], ["journal", "Journal de bord"]];

function projectTasks(m) { return state.tasks.filter((t) => t.missionId === m.id); }
// ---- Administration des tâches façon Jira : clé, priorité, type, sous-tâches, dépendances, étiquettes,
//      commentaires datés, historique des changements. ----
const taskPriority = (t) => TASK_PRIORITIES.find((p) => p[0] === t.priority) || TASK_PRIORITIES[1];
const subtasksOf = (t) => state.tasks.filter((x) => x.parentId === t.id);
const taskBlockers = (t) => (t.blockedBy || []).map((id) => state.tasks.find((x) => x.id === id)).filter((x) => x && !taskDone(x));
const taskLabels = (t) => Array.isArray(t.labels) ? t.labels : [];
// Préfixe de projet pour les clés (« MSVL-12 ») : initiales du titre, unique parmi les projets.
function missionPrefix(m) {
  if (m.prefix) return m.prefix;
  const words = noAccents(m.title || "").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => /^[a-z]/.test(w));
  let p = (words.length >= 2 ? words.slice(0, 4).map((w) => w[0]).join("") : (words[0] || "proj").slice(0, 4)).toUpperCase();
  const used = state.missions.filter((x) => x.id !== m.id && x.prefix === p).length;
  if (used) p += String(used + 1);
  m.prefix = p; return p;
}
function ensureTaskKeys() {
  let changed = false;
  state.tasks.forEach((t) => {
    if (t.key) return;
    const m = t.missionId ? findMission(t.missionId) : null;
    if (m) { m.seq = Math.max(Number(m.seq) || 0, ...state.tasks.filter((x) => x.key && x.key.indexOf(missionPrefix(m) + "-") === 0).map((x) => Number(x.key.split("-").pop()) || 0)) + 1; t.key = missionPrefix(m) + "-" + m.seq; }
    else { const n = Math.max(0, ...state.tasks.filter((x) => x.key && /^T-\d+$/.test(x.key)).map((x) => Number(x.key.slice(2)))) + 1; t.key = "T-" + n; }
    changed = true;
  });
  if (changed) save();
}
const TASK_LOGGED = ["status", "dueDate", "priority", "assignee", "missionId", "parentId", "estimationMin", "title", "type", "section", "startDate", "durationDays"];
function logTask(t, field, from, to) {
  if (String(from == null ? "" : from) === String(to == null ? "" : to)) return;
  t.history = (t.history || []).slice(-80);
  t.history.push({ at: new Date().toISOString(), field, from: from == null ? "" : from, to: to == null ? "" : to });
}
// Toute modification d'un champ passe ici : historique + automatismes (déblocage, sous-tâches finies).
function setTaskField(t, field, value) {
  const old = t[field];
  if (old === value || (old == null && (value === "" || value == null))) return false;
  t[field] = value;
  if (TASK_LOGGED.indexOf(field) > -1) logTask(t, field, old, value);
  if (t.missionId && field === "status") journalLog(t.missionId, "tache", `${t.key ? t.key + " " : ""}« ${t.title || "Sans titre"} » → ${taskStatusLabel(value)}`, { kind: "task", id: t.id });
  if (t.missionId && field === "title" && !old && value) journalLog(t.missionId, "tache", `Tâche créée : « ${value} »`, { kind: "task", id: t.id });
  if (field === "status" && value === "termine") afterTaskDone(t);
  return true;
}
function afterTaskDone(t) {
  const unblocked = state.tasks.filter((x) => !taskDone(x) && (x.blockedBy || []).indexOf(t.id) > -1 && !taskBlockers(x).length);
  if (unblocked.length) toast(`Débloqué : ${unblocked.map((x) => (x.key ? x.key + " " : "") + (x.title || "tâche")).join(", ")}`);
  const parent = t.parentId ? state.tasks.find((x) => x.id === t.parentId) : null;
  if (parent && !taskDone(parent) && subtasksOf(parent).length && subtasksOf(parent).every(taskDone)) toast(`Toutes les sous-tâches de « ${parent.title || parent.key} » sont terminées`);
}
function taskFieldLabel(f) { return ({ status: "statut", dueDate: "échéance", priority: "priorité", assignee: "en charge", missionId: "projet", parentId: "tâche parente", estimationMin: "estimation", title: "intitulé", type: "type", section: "section", startDate: "début", durationDays: "durée (jours)" })[f] || f; }
function taskHistoryValue(field, v) {
  if (v === "" || v == null) return "—";
  if (field === "status") return taskStatusLabel(v);
  if (field === "priority") return (TASK_PRIORITIES.find((p) => p[0] === v) || [v, v])[1];
  if (field === "type") return (TASK_TYPES.find((p) => p[0] === v) || [v, v])[1];
  if (field === "missionId") return missionTitle(v) || "—";
  if (field === "parentId") { const p = state.tasks.find((x) => x.id === v); return p ? (p.key || p.title) : "—"; }
  if (field === "dueDate" || field === "startDate") return fmtDate(v);
  if (field === "estimationMin") return fmtEstim(v);
  return String(v);
}
function newTaskLike(t, overrides) {
  const n = Object.assign({ id: uid(), title: "", status: "aFaire", missionId: t ? t.missionId : null, section: t ? (t.section || "") : "", assignee: "", progress: 0, origin: "manuel", dueDate: "", createdAt: Date.now(), priority: "moyenne", labels: [] }, overrides || {});
  state.tasks.push(n); ensureTaskKeys(); return n;
}
// Étendue d'une tâche dans le temps : début explicite, ou déduit de l'échéance et de la durée ; fin = échéance,
// ou début + durée. Sans aucune date : null.
const gtAddDays = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return localISO(d); };
const gtDaysBetween = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5);
function taskSpan(t) {
  const dur = Math.max(0, Math.round(Number(t.durationDays) || 0));
  let start = t.startDate || "", end = t.dueDate || "";
  if (!start && end) start = dur > 1 ? gtAddDays(end, -(dur - 1)) : end;
  if (start && !end) end = dur > 1 ? gtAddDays(start, dur - 1) : start;
  if (!start) return null;
  if (end < start) end = start;
  return { start, end, days: gtDaysBetween(start, end) + 1 };
}
// Charge de travail répartie : l'estimation d'une tâche étalée sur plusieurs jours se distribue à parts
// égales sur chacun des jours de son étendue (une tâche de 6 jours à 120 min commençant le lundi : 20 min par jour).
function taskLoadDays(t) {
  const sp = taskSpan(t); if (!sp) return [];
  const days = []; for (let i = 0; i < sp.days; i++) days.push(gtAddDays(sp.start, i));
  return days;
}
const taskIsMultiDay = (t) => taskLoadDays(t).length > 1;
function taskDailyLoad(t) { const est = Number(t.estimationMin) || 0; if (!est) return 0; return Math.round(est / (taskLoadDays(t).length || 1)); }
function taskLoadOn(t, iso) { if (taskDone(t) || !(Number(t.estimationMin) || 0)) return 0; const days = taskLoadDays(t); return days.indexOf(iso) > -1 ? taskDailyLoad(t) : 0; }
// Charge estimée d'une journée, toutes tâches ouvertes confondues (part du jour des tâches étalées, total des tâches d'un jour).
function dayLoad(iso) { return state.tasks.reduce((a, t) => a + taskLoadOn(t, iso), 0); }
const GANTT_COLORS = { termine: "#16a34a", enCours: "#2563eb", enAttente: "#d98c2b", aFaire: "#9ca3af" };
// Chronologie (Gantt) : une ligne par tâche datée, barres par statut, jalons en losange, dépendances fléchées, trait « aujourd'hui ».
// Échelle de la chronologie, mémorisée par appareil : Jour (28 px/jour), Semaine (12 px/jour), Mois (3 px/jour).
const GT_SCALE_KEY = "op01_gt_scale";
const GT_SCALES = [["jour", "Jour"], ["semaine", "Semaine"], ["mois", "Mois"]];
let gtScale = (() => { try { const v = localStorage.getItem(GT_SCALE_KEY); return GT_SCALES.some((x) => x[0] === v) ? v : "semaine"; } catch (e) { return "semaine"; } })();
function renderGantt(tasks, opts) {
  opts = opts || {};
  const today = todayISO();
  const dated = tasks.filter((t) => taskSpan(t));
  const undated = tasks.filter((t) => !taskSpan(t) && !taskDone(t));
  if (!dated.length) return `<div class="center-empty">Aucune tâche datée${undated.length ? ` · ${undated.length} sans date` : ""}.<br><span class="muted" style="font-size:13px">Donne une échéance, ou un début et une durée, pour la voir ici.</span></div>`;
  const byStart = (a, b) => taskSpan(a).start.localeCompare(taskSpan(b).start) || (a.key || "").localeCompare(b.key || "", "fr", { numeric: true });
  const rows = [];
  const groups = opts.byProject ? sortedMissions().map((m) => ({ m, items: dated.filter((t) => t.missionId === m.id) })).filter((g) => g.items.length).concat(dated.some((t) => !t.missionId) ? [{ m: null, items: dated.filter((t) => !t.missionId) }] : []) : [{ m: null, items: dated, noHead: true }];
  groups.forEach((g) => {
    if (!g.noHead) rows.push({ head: g.m ? (g.m.title || "Projet") : "Sans projet", color: g.m ? projectColor(g.m.id) : "#8e8e93" });
    const ids = {}; g.items.forEach((t) => { ids[t.id] = 1; });
    g.items.filter((t) => !t.parentId || !ids[t.parentId]).sort(byStart).forEach((t) => { rows.push({ t }); g.items.filter((x) => x.parentId === t.id).sort(byStart).forEach((x) => rows.push({ t: x, sub: true })); });
  });
  let min = dated.reduce((a, t) => (taskSpan(t).start < a ? taskSpan(t).start : a), today), max = dated.reduce((a, t) => (taskSpan(t).end > a ? taskSpan(t).end : a), today);
  // Fenêtre minimale autour d'aujourd'hui selon l'échelle, puis marge de part et d'autre.
  const pad = gtScale === "jour" ? [7, 21, 3] : gtScale === "semaine" ? [14, 56, 7] : [31, 300, 15];
  min = gtAddDays(min < gtAddDays(today, -pad[0]) ? min : gtAddDays(today, -pad[0]), -pad[2]); max = gtAddDays(max > gtAddDays(today, pad[1]) ? max : gtAddDays(today, pad[1]), pad[2]);
  const nDays = gtDaysBetween(min, max) + 1;
  const dw = gtScale === "jour" ? 28 : gtScale === "semaine" ? 12 : 3;
  const x = (iso) => gtDaysBetween(min, iso) * dw;
  const RH = 30, LW = 220, W = nDays * dw;
  let months = "", days = "";
  for (let i = 0; i < nDays; i++) {
    const iso = gtAddDays(min, i), d = new Date(iso + "T12:00:00");
    if (d.getDate() === 1 || i === 0) { const end = new Date(d.getFullYear(), d.getMonth() + 1, 0); const span = Math.min(nDays - i, end.getDate() - d.getDate() + 1); months += `<div class="gt-month" style="left:${i * dw}px;width:${span * dw}px">${d.toLocaleDateString("fr-FR", span * dw > 110 ? { month: "long", year: "numeric" } : { month: span * dw > 70 ? "long" : "short" })}</div>`; }
    if (dw >= 12) days += `<div class="gt-day ${d.getDay() === 0 || d.getDay() === 6 ? "we" : ""} ${iso === today ? "today" : ""}" style="left:${i * dw}px;width:${dw}px">${dw >= 20 ? d.getDate() : (d.getDay() === 1 ? d.getDate() : "")}</div>`;
    else if (d.getDate() === 1 || d.getDate() === 15) days += `<div class="gt-day" style="left:${i * dw}px;width:${14 * dw}px">${d.getDate()}</div>`;
  }
  const pos = {}; rows.forEach((r, i) => { if (r.t) pos[r.t.id] = i; });
  const labels = rows.map((r) => r.head ? `<div class="gt-label gt-head" style="height:${RH}px"><span class="bl-dot" style="background:${r.color}"></span>${esc(r.head)}</div>`
    : `<div class="gt-label ${r.sub ? "sub" : ""} ${taskDone(r.t) ? "done" : ""}" style="height:${RH}px" data-open-task="${r.t.id}" title="${esc(r.t.title || "")}"><span class="tk-key">${esc(r.t.key || "")}</span><span class="gt-lt">${r.t.type === "jalon" ? "◆ " : ""}${esc(r.t.title || "Sans titre")}</span></div>`).join("");
  const bars = rows.map((r, i) => {
    if (!r.t) return `<div class="gt-row gt-rowhead" style="top:${i * RH}px;height:${RH}px"></div>`;
    const t = r.t, sp = taskSpan(t), done = taskDone(t), late = !done && sp.end < today, col = GANTT_COLORS[t.status || "aFaire"] || GANTT_COLORS.aFaire;
    const left = x(sp.start), width = Math.max(dw, 6, sp.days * dw), p = taskProgress(t);
    const bar = t.type === "jalon"
      ? `<div class="gt-ms" data-open-task="${t.id}" style="left:${x(sp.end) + dw / 2 - 8}px;background:${late ? "#d23c3c" : col}" title="${esc(t.title)} · ${esc(fmtDate(sp.end))}"></div>`
      : `<div class="gt-bar ${late ? "late" : ""}" data-open-task="${t.id}" style="left:${left}px;width:${width}px;background:${col}" title="${esc(t.title)} · ${esc(fmtDate(sp.start))}${sp.days > 1 ? " → " + esc(fmtDate(sp.end)) : ""}${p ? " · " + p + " %" : ""}${t.estimationMin ? " · " + esc(fmtEstim(t.estimationMin)) + (taskIsMultiDay(t) ? " soit " + esc(fmtEstim(taskDailyLoad(t))) + " par jour" : "") : ""}"><div class="gt-fill" style="width:${p}%"></div>${width > 60 ? `<span class="gt-bt">${esc(t.title || "")}${t.estimationMin && taskIsMultiDay(t) && width > 160 ? ` <span style="opacity:.85">· ${esc(fmtEstim(taskDailyLoad(t)))}/j</span>` : ""}</span>` : ""}</div>`;
    // Estimation lisible même quand la barre est étroite : total, et part par jour pour une tâche étalée, à droite de la barre.
    const estTxt = t.type !== "jalon" && !done && t.estimationMin ? (taskIsMultiDay(t) ? `${fmtEstim(t.estimationMin)} · ${fmtEstim(taskDailyLoad(t))}/j` : fmtEstim(t.estimationMin)) : "";
    const after = estTxt && !(width > 160 && taskIsMultiDay(t)) ? `<span class="gt-after" style="left:${left + width + 6}px">${esc(estTxt)}</span>` : "";
    return `<div class="gt-row" style="top:${i * RH}px;height:${RH}px">${bar}${after}</div>`;
  }).join("");
  // Ligne « Charge par jour » : total des estimations des tâches affichées encore ouvertes, part du jour pour les tâches étalées.
  const LH = 36, loads = Array.from({ length: nDays }, (_, i) => tasks.reduce((a, t) => a + taskLoadOn(t, gtAddDays(min, i)), 0)), maxLoad = Math.max(1, ...loads);
  const compact = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}` : `${m}m`);
  let loadHtml = "";
  for (let i = 0; i < nDays; i++) {
    const iso = gtAddDays(min, i), d = new Date(iso + "T12:00:00");
    if (loads[i]) loadHtml += `<div class="gt-ld ${iso === today ? "today" : ""} ${dw < 6 ? "thin" : ""}" style="left:${i * dw}px;width:${dw}px" title="${esc(fmtDate(iso))} : ${esc(fmtEstim(loads[i]))}"><div class="gt-ldb" style="height:${Math.max(3, Math.round(14 * loads[i] / maxLoad))}px"></div>${dw >= 24 ? `<span>${compact(loads[i])}</span>` : ""}</div>`;
    if (dw < 24) {
      // Échelle resserrée : total de la période au-dessus des jours (semaine lundi → dimanche à l'échelle Semaine, mois à l'échelle Mois).
      const monthly = 7 * dw < 40;
      if (i === 0 || (monthly ? d.getDate() === 1 : d.getDay() === 1)) {
        const span = Math.min(nDays - i, monthly ? new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate() + 1 : (d.getDay() === 1 ? 7 : (8 - d.getDay()) % 7 || 7));
        const sum = loads.slice(i, i + span).reduce((a, b) => a + b, 0);
        if (sum) loadHtml += `<div class="gt-lw" style="left:${i * dw}px;width:${span * dw}px" title="${monthly ? esc(d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })) : "Semaine du " + esc(fmtDate(iso))} : ${esc(fmtEstim(sum))}">${compact(sum)}</div>`;
      }
    }
  }
  const totalLoad = loads.reduce((a, b) => a + b, 0);
  let paths = "";
  rows.forEach((r) => {
    if (!r.t) return;
    (r.t.blockedBy || []).forEach((bid) => {
      if (pos[bid] == null) return;
      const b = state.tasks.find((q) => q.id === bid), sb = taskSpan(b), st = taskSpan(r.t);
      const x1 = x(sb.end) + dw, y1 = pos[bid] * RH + RH / 2, x2 = x(st.start), y2 = pos[r.t.id] * RH + RH / 2;
      const mid = Math.max(x1 + 8, x2 - 8);
      paths += `<path d="M${x1},${y1} H${mid} V${y2} H${x2 - 2}" fill="none" stroke="${taskDone(b) ? "#9ca3af" : "#d23c3c"}" stroke-width="1.5" marker-end="url(#gtArrow)"/>`;
    });
  });
  const H = rows.length * RH;
  const weekends = dw >= 6 ? Array.from({ length: nDays }, (_, i) => { const d = new Date(gtAddDays(min, i) + "T12:00:00").getDay(); return d === 0 || d === 6 ? `<div class="gt-we" style="left:${i * dw}px;width:${dw}px;height:${H}px"></div>` : ""; }).join("") : "";
  const scaleChips = `<div class="inline" style="margin-bottom:8px;gap:6px;flex-wrap:wrap"><span class="muted" style="font-size:12px">Échelle</span>${GT_SCALES.map(([id, lbl]) => `<button class="chip small ${gtScale === id ? "active" : ""}" data-gt-scale="${id}">${lbl}</button>`).join("")}<span class="grow"></span><span class="muted" style="font-size:12px">${esc(fmtDate(min))} → ${esc(fmtDate(max))}</span></div>`;
  return `${scaleChips}<div class="gt-wrap" data-gt-today="${x(today)}"><div class="gt-left" style="width:${LW}px"><div class="gt-corner" style="height:${44 + LH}px"><span class="gt-ldlab" title="Total des estimations des tâches ouvertes affichées, part du jour pour les tâches étalées${totalLoad ? " · total " + esc(fmtEstim(totalLoad)) : ""}">${icon("clock")} Charge par jour${totalLoad ? ` <span class="muted">· ${esc(fmtEstim(totalLoad))}</span>` : ""}</span></div>${labels}</div>
    <div class="gt-scroll"><div class="gt-canvas" style="width:${W}px;height:${H + 44 + LH}px">
      <div class="gt-months" style="width:${W}px">${months}</div><div class="gt-days" style="width:${W}px">${days}</div><div class="gt-load" style="width:${W}px;height:${LH}px">${loadHtml}</div>
      <div class="gt-body" style="height:${H}px">${weekends}<div class="gt-today" style="left:${x(today)}px;height:${H}px"></div>${bars}
        <svg class="gt-svg" width="${W}" height="${H}"><defs><marker id="gtArrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#d23c3c"/></marker></defs>${paths}</svg></div>
    </div></div></div>
    <div class="muted" style="font-size:12px;margin-top:8px">${dated.length} tâche${dated.length > 1 ? "s" : ""} datée${dated.length > 1 ? "s" : ""}${undated.length ? ` · ${undated.length} sans date (donne un début et une durée, ou une échéance)` : ""} · barres : gris à faire, bleu en cours, orange en attente, vert terminée, liseré rouge en retard · ◆ jalon · flèches : dépendances · ligne Charge par jour : estimations des tâches ouvertes affichées, part du jour pour les tâches étalées.</div>`;
}
function renderProjectChrono(m) {
  ensureTaskKeys();
  const ts = projectTasks(m);
  return `<div class="inline" style="margin-bottom:10px;flex-wrap:wrap"><span class="muted" style="font-size:13px">Chaque tâche datée sur une frise, avec ses dépendances. Clique une barre pour ouvrir la fiche.</span><span class="grow"></span><button class="btn ghost small" data-share-project="${m.id}">${icon("external")} Partager le planning</button><button class="btn small" data-add-ptask="${m.id}" data-section="">+ Tâche</button></div>
    ${taskFiltersHtml({ scope: ts, noMission: true })}${renderGantt(ts.filter(taskMatchesFilterNoMission), {})}`;
}
// ---- Partage : texte d'une tâche ou d'un planning de projet, à copier ou envoyer par mail ----
function taskShareText(t) {
  const m = t.missionId ? findMission(t.missionId) : null, sp = taskSpan(t), subs = subtasksOf(t), blk = (t.blockedBy || []).map((id) => state.tasks.find((x) => x.id === id)).filter(Boolean);
  const l = [];
  l.push(`${t.key ? t.key + " · " : ""}${t.title || "Sans titre"}`);
  l.push([m ? "Projet : " + (m.title || "") : "", "Statut : " + taskStatusLabel(t.status || "aFaire"), "Priorité : " + taskPriority(t)[1], t.type && t.type !== "tache" ? "Type : " + (TASK_TYPES.find((x) => x[0] === t.type) || ["", t.type])[1] : ""].filter(Boolean).join(" · "));
  l.push([t.dueDate ? "Échéance : " + fmtDate(t.dueDate) : "", sp && sp.start !== t.dueDate ? "Début : " + fmtDate(sp.start) : "", t.durationDays ? "Durée : " + t.durationDays + " j" : "", t.estimationMin ? "Estimation : " + fmtEstim(t.estimationMin) : "", "En charge : " + (t.assignee || "Moi")].filter(Boolean).join(" · "));
  if (t.notes) l.push("", t.notes.trim());
  if (subs.length) { l.push("", "Sous-tâches :"); subs.forEach((x) => l.push(`- [${taskDone(x) ? "x" : " "}] ${x.title || "Sans titre"}${x.dueDate ? " (" + fmtDate(x.dueDate) + ")" : ""}`)); }
  if (blk.length) l.push("", "Bloquée par : " + blk.map((b) => (b.key ? b.key + " " : "") + (b.title || "")).join(", "));
  if (taskLabels(t).length) l.push("", "Étiquettes : " + taskLabels(t).join(", "));
  return l.join("\n");
}
function projectShareText(m) {
  const ts = sortTasks(projectTasks(m).filter((t) => !taskDone(t)));
  const l = [`${m.title || "Projet"} — planning au ${fmtDate(todayISO())}`];
  if (m.summary) l.push(m.summary.trim());
  const p = projectProgress(m); if (p != null) l.push(`Avancement : ${p} % · ${projectTasks(m).filter(taskDone).length}/${projectTasks(m).length} tâches terminées`);
  l.push("");
  backlogGroups(ts).forEach((g) => { l.push(`${g.label}${g.sub ? " (" + g.sub + ")" : ""} :`); g.items.forEach((t) => l.push(`- [ ] ${t.key ? t.key + " " : ""}${t.title || "Sans titre"}${t.dueDate ? " — " + fmtDate(t.dueDate) : ""}${t.assignee ? " (" + t.assignee + ")" : ""}${taskBlockers(t).length ? " · bloquée" : ""}`)); l.push(""); });
  return l.join("\n").trim();
}
function openShareDialog(title, text, subject) {
  showModal(`<div class="modal-head"><strong class="grow">${esc(title)}</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <textarea class="tk-notes" data-share-text rows="12" readonly>${esc(text)}</textarea>
    <div class="inline" style="margin-top:10px;gap:8px;flex-wrap:wrap"><button class="btn small" data-share-copy>Copier</button><a class="btn secondary small" href="mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}">${icon("mail")} Envoyer par mail</a>${navigator.share ? `<button class="btn ghost small" data-share-native>Partager…</button>` : ""}<span class="muted" style="font-size:12px">Texte brut : Messages, WhatsApp, Slack ou un document.</span></div>`);
  document.querySelector("[data-modal-close]").onclick = closeModal;
  document.querySelector("[data-share-copy]").onclick = () => { try { navigator.clipboard.writeText(text); toast("Copié"); } catch (e) { alert("Copie impossible sur cet appareil."); } };
  const nat = document.querySelector("[data-share-native]"); if (nat) nat.onclick = () => { try { navigator.share({ title: subject, text }); } catch (e) {} };
}
// Pastilles communes (clé, priorité, verrou, sous-tâches, étiquettes) pour les listes et le kanban.
function taskBadges(t, compact) {
  const pr = taskPriority(t), blk = taskBlockers(t), subs = subtasksOf(t), done = subs.filter(taskDone).length;
  return `<span class="tk-key" title="Clé">${esc(t.key || "")}</span>${t.priority && t.priority !== "moyenne" ? `<span class="tk-pr" style="color:${pr[2]}" title="Priorité ${pr[1]}">${pr[0] === "haute" ? "▲" : "▽"}${compact ? "" : " " + pr[1]}</span>` : ""}${t.type === "jalon" ? `<span class="pm-tag">◆ Jalon</span>` : t.type === "bug" ? `<span class="pm-tag">✖ Anomalie</span>` : ""}${blk.length ? `<span class="pm-tag tk-blocked" title="Bloquée par ${esc(blk.map((b) => b.key || b.title).join(", "))}">🔒 ${compact ? blk.length : "Bloquée par " + esc(blk.map((b) => b.key || b.title).join(", "))}</span>` : ""}${subs.length ? `<span class="pm-tag" title="Sous-tâches">☰ ${done}/${subs.length}</span>` : ""}${taskLabels(t).map((l) => `<span class="tk-label">${esc(l)}</span>`).join("")}`;
}
const taskDone = (t) => (t.status || "aFaire") === "termine";
// Avancement d'une tâche : une tâche terminée vaut 100 ; une tâche non terminée
// ne peut pas afficher 100, même si le champ le dit.
function taskProgress(t) {
  if (taskDone(t)) return 100;
  const p = Number(t.progress);
  return isFinite(p) ? Math.max(0, Math.min(99, Math.round(p))) : 0;
}
function setTaskProgress(t, p) {
  p = Math.max(0, Math.min(100, Math.round(Number(p) || 0)));
  t.progress = p;
  if (p >= 100) setTaskField(t, "status", "termine");
  else if (p > 0 && ["enCours", "enAttente"].indexOf(t.status || "aFaire") === -1) setTaskField(t, "status", "enCours");
  else if (p === 0 && t.status === "termine") setTaskField(t, "status", "aFaire");
}
// Avancement du projet : moyenne des avancements de ses tâches (null sans tâche).
function projectProgress(m) {
  const ts = projectTasks(m);
  if (!ts.length) return null;
  return Math.round(ts.reduce((a, t) => a + taskProgress(t), 0) / ts.length);
}
function taskSlots(t) { return state.slots.filter((s) => s.taskId === t.id).sort((a, b) => (a.date || "").localeCompare(b.date || "")); }
// Provenance d'une tâche : issue d'un mail, planifiée dans l'emploi du temps, ou saisie.
function taskOrigin(t) {
  const out = [];
  if (t.origin === "mail") out.push({ ic: icon("mail"), label: "Issue d'un mail", link: t.mailLink || "" });
  const slots = taskSlots(t);
  const slot = slots.find((s) => s.date >= todayISO()) || slots[slots.length - 1];
  if (slot) out.push({ ic: icon("calendar"), label: `Planifiée le ${fmtDate(slot.date)} à ${fmtMin(slot.start)}` });
  if (t.origin === "import") out.push({ ic: icon("download"), label: "Importée d'un tableau" });
  if (!out.length) out.push({ ic: icon("edit"), label: "Saisie à la main" });
  return out;
}
const taskSeconds = (m, t) => (m.entries || []).filter((e) => e.taskId === t.id).reduce((a, e) => a + entryElapsed(e), 0);
const projectRunning = (m) => (m.entries || []).filter((e) => e.timerStartedAt);
function stopEntry(e, m) {
  if (!e.timerStartedAt) return;
  const session = (Date.now() - e.timerStartedAt) / 1000;
  e.accumulatedSeconds = (e.accumulatedSeconds || 0) + session;
  e.timerStartedAt = null;
  // Journal de bord : une séance d'au moins 30 s est consignée avec sa durée et le total de l'élément.
  if (m && session >= 30) journalLog(m.id, "temps", `${e.title || "Suivi du projet"} · ${fmtDuration(session)} (total ${fmtDuration(e.accumulatedSeconds)})`, { kind: e.taskId ? "task" : "entry", id: e.taskId || e.id });
}
// Lance un chrono sur le projet (« suivi ») ou sur une tâche. On réutilise
// l'élément du jour s'il existe, pour ne pas multiplier les lignes d'historique.
function startProjectTimer(m, taskId) {
  const today = todayISO();
  m.entries = m.entries || [];
  let e = m.entries.find((x) => x.date === today && (taskId ? x.taskId === taskId : (x.kind === "suivi" && !x.taskId)));
  if (!e) {
    const t = taskId ? state.tasks.find((x) => x.id === taskId) : null;
    e = { id: uid(), kind: taskId ? "action" : "suivi", title: t ? (t.title || "Tâche") : "Suivi du projet", content: "", date: today, url: "",
      accumulatedSeconds: 0, timerStartedAt: null, createdAt: Date.now(), taskId: taskId || null };
    m.entries.push(e);
  }
  if (!e.timerStartedAt) e.timerStartedAt = Date.now();
  if (taskId) { const t = state.tasks.find((x) => x.id === taskId); if (t && (t.status || "aFaire") === "aFaire") t.status = "enCours"; }
  return e;
}
function projectWeekSeconds(m) {
  const { start, end } = weekInterval(new Date());
  return (m.entries || []).reduce((a, e) => {
    const d = e.date ? new Date(e.date + "T12:00:00") : null;
    return a + ((d && d >= start && d < end) ? entryElapsed(e) : 0);
  }, 0);
}
// Sections d'un projet : celles déclarées et celles rencontrées dans les tâches, par ordre alphabétique.
function projectSections(m) {
  const out = [...(m.sections || [])];
  projectTasks(m).forEach((t) => { const s = t.section || ""; if (s && out.indexOf(s) === -1) out.push(s); });
  return out.sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base", numeric: true }));
}
const sortTasks = (ts) => [...ts].sort((a, b) => (taskDone(a) - taskDone(b))
  || (a.dueDate || "9999-12-31").localeCompare(b.dueDate || "9999-12-31") || (a.createdAt || 0) - (b.createdAt || 0));

// ============================ Journal de bord d'un projet ============================
// Chaque projet tient un journal : un fichier .md lisible dans Documents (et sur le Drive), nourri de deux
// façons. 1) Operations01 y consigne automatiquement le suivi de temps, les tâches, les actions, les
// messages classés ou répondus, les changements de statut. 2) Grégory y écrit ses propres notes.
// Les entrées vivent dans l'état synchronisé (collection journalEntries, fusionnée entre appareils) ; le
// fichier .md en est la mise en forme, réécrite au plus tard 15 s après un ajout. Le fichier est créé à la
// racine du Drive (seul endroit accessible avec la portée drive.file), puis rangé dans le dossier choisi
// par le script des mails (rangerJournaux), qui publie aussi la liste des dossiers du Drive.
const JOURNAL_TYPES = [["note", "📝", "Notes"], ["temps", "⏱️", "Temps"], ["tache", "✅", "Tâches"], ["action", "📌", "Actions"], ["message", "✉️", "Messages"], ["rdv", "📅", "Rendez-vous"], ["projet", "📁", "Projet"], ["document", "📄", "Documents"], ["reunion", "🎙️", "Réunions"]];
const journalIcon = (type) => (JOURNAL_TYPES.find((x) => x[0] === type) || ["", "•"])[1];
let journalFilter = "tous";
// Brouillon de note en cours de saisie, par projet : enregistré sur l'appareil à chaque frappe, remis en
// place après un redessin de l'écran, un rechargement de la page ou un retour depuis une autre app. Une
// note de réunion ne se perd donc jamais avant « Consigner ».
const JN_DRAFT_KEY = "op01_jn_drafts";
function journalDrafts() { try { return JSON.parse(localStorage.getItem(JN_DRAFT_KEY) || "{}") || {}; } catch (e) { return {}; } }
function journalDraft(mid) { return journalDrafts()[mid] || null; }
function saveJournalDraft(mid, text, at) {
  const all = journalDrafts();
  if (String(text || "").trim()) all[mid] = { text, at: at || "", savedAt: Date.now() }; else delete all[mid];
  try { localStorage.setItem(JN_DRAFT_KEY, JSON.stringify(all)); } catch (e) {}
}
const journalStatus = {};   // par projet : dernier résultat d'écriture du fichier et vérification du rangement
const journalTimers = {};
function journalEntries(mid) { return (state.journalEntries || []).filter((e) => e && e.missionId === mid).sort((a, b) => String(a.at).localeCompare(String(b.at)) || (a.createdAt || 0) - (b.createdAt || 0)); }
function journalLog(mid, type, text, ref, opts) {
  if (!mid || !text || !findMission(mid)) return null;
  state.journalEntries = state.journalEntries || [];
  const e = { id: uid(), missionId: mid, at: (opts && opts.at) || new Date().toISOString(), type: type || "note", text: String(text).trim(), auto: !(opts && opts.manual), ref: ref || null, createdAt: Date.now() };
  state.journalEntries.push(e);
  scheduleJournalWrite(mid);
  return e;
}
// Jour et heure locaux d'une entrée (l'horodatage est en UTC).
function journalDay(at) { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function journalTime(at) { const d = new Date(at); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }
function journalLongDay(iso) { const s = new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); return s.charAt(0).toUpperCase() + s.slice(1); }
function journalMarkdown(m) {
  const es = journalEntries(m.id);
  const comp = m.companyId ? (state.companies || []).find((c) => c.id === m.companyId) : null;
  const lines = [`# Journal de bord — ${m.title || "Projet"}`, ""];
  lines.push([comp ? `Société : ${comp.name || ""}` : "", `Statut : ${statusLabel(m.statusCode)}`, m.startDate ? `Début : ${fmtDate(m.startDate)}` : ""].filter(Boolean).join(" · "), "");
  lines.push(`_Tenu par Operations01 (temps, tâches, actions, messages, statut) et à la main (notes). Mis à jour le ${fmtDateTimeISO(new Date().toISOString())} · ${es.length} entrée${es.length > 1 ? "s" : ""}._`, "");
  let day = null;
  es.forEach((e) => {
    const d = journalDay(e.at);
    if (d !== day) { day = d; lines.push(`## ${journalLongDay(d)}`, ""); }
    const txt = String(e.text || "").split("\n");
    lines.push(`- **${journalTime(e.at)}** ${journalIcon(e.type)} ${txt[0]}${e.ref && e.ref.url ? ` — [ouvrir](${e.ref.url})` : ""}${e.auto || (e.ref && e.ref.kind === "doc") ? "" : " _(note)_"}`);
    txt.slice(1).forEach((l) => lines.push(`  ${l}`));
  });
  if (!es.length) lines.push("_Aucune entrée pour l'instant._");
  return lines.join("\n") + "\n";
}
function scheduleJournalWrite(mid) {
  const m = findMission(mid); if (!m || !m.journal || !m.journal.fileId) return;
  clearTimeout(journalTimers[mid]);
  journalTimers[mid] = setTimeout(() => { writeJournal(mid); }, 15000);
}
async function writeJournal(mid) {
  const m = findMission(mid); if (!m || !m.journal || !m.journal.fileId) return false;
  const st = journalStatus[mid] || (journalStatus[mid] = {});
  if (!(window.DriveSync && DriveSync.isConnected())) { st.ok = false; st.err = "hors connexion Drive"; return false; }
  clearTimeout(journalTimers[mid]);
  const md = journalMarkdown(m);
  try {
    await DriveSync.updateTextFile(m.journal.fileId, md);
    readerLib.texts[m.journal.fileId] = md; saveCache();
    st.ok = true; st.at = Date.now(); st.err = "";
  } catch (e) { st.ok = false; st.err = (e && e.message) || String(e); }
  if (view.section === "missions" && view.detailId === mid && projectTab === "journal") render();
  return true;
}
// Rangement : le script des mails déplace le fichier dans le dossier demandé ; on le constate au parent.
async function checkJournalPlace(m) {
  const j = m.journal, st = journalStatus[m.id] || (journalStatus[m.id] = {});
  if (!j || !j.fileId || st.checking || (st.placeAt && Date.now() - st.placeAt < 120000)) return;
  if (!(window.DriveSync && DriveSync.isConnected())) return;
  st.checking = true;
  try { const meta = await DriveSync.fileParents(j.fileId); const p = (meta.parents || [])[0] || ""; st.parent = p; st.placed = !!(p && j.parentInitial && p !== j.parentInitial); st.trashed = !!meta.trashed; }
  catch (e) { st.placed = null; }
  st.placeAt = Date.now(); st.checking = false;
  if (view.section === "missions" && view.detailId === m.id && projectTab === "journal") render();
}
function journalFolders() { const d = mailStore.main; return d && Array.isArray(d.dossiers) ? d.dossiers.map((x) => (typeof x === "string" ? x : x.chemin)).filter(Boolean) : []; }
// Le dossier peut être un chemin (« 5_Clients/MSVL »), un lien de dossier Drive ou son identifiant.
function journalFolderId(v) { const m = /folders\/([A-Za-z0-9_-]{15,})/.exec(String(v || "")) || /^([A-Za-z0-9_-]{25,})$/.exec(String(v || "").trim()); return m ? m[1] : ""; }
function journalFolderLabel(v) {
  const id = journalFolderId(v); if (!id) return String(v || "");
  const d = mailStore.main, hit = d && Array.isArray(d.dossiers) ? d.dossiers.find((x) => x && typeof x === "object" && x.id === id) : null;
  return hit ? hit.chemin : `dossier Drive …${id.slice(-6)}`;
}
// Dossier suggéré : celui dont le chemin contient le nom de la société ou un mot du titre du projet.
function journalSuggestFolder(m) {
  const folders = journalFolders(); if (!folders.length) return "";
  const comp = m.companyId ? (state.companies || []).find((c) => c.id === m.companyId) : null;
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const keys = [comp && comp.name].concat(String(m.title || "").split(/[\s\-–—:·]+/)).filter((k) => k && k.length >= 4).map(norm);
  let best = "", bestScore = 0;
  folders.forEach((f) => { const nf = norm(f); const score = keys.reduce((a, k) => a + (nf.indexOf(k) > -1 ? k.length : 0), 0); if (score > bestScore || (score === bestScore && score && f.length < best.length)) { best = f; bestScore = score; } });
  return bestScore ? best : "";
}
function openJournalDialog(m, mode) {
  const j = m.journal || {};
  const folders = journalFolders();
  const defName = j.name || `Journal de bord – ${m.title || "Projet"}.md`;
  const folder = j.dossier || journalSuggestFolder(m);
  showModal(`<div class="modal-head"><strong class="grow">${mode === "move" ? "Classer le journal" : "Créer le journal de bord"}</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    ${mode === "move" ? "" : `<label class="field"><span>Nom du fichier</span><input data-jn-name value="${esc(defName)}"/></label>`}
    <label class="field"><span>Dossier du Drive où le classer</span><input data-jn-folder list="jnFolders" value="${esc(folder)}" placeholder="ex. 5_Clients/MSVL/3-pilotage, ou un lien de dossier Drive" autocomplete="off"/></label>
    <datalist id="jnFolders">${folders.map((f) => `<option value="${esc(f)}">`).join("")}</datalist>
    <div class="muted" style="font-size:12px;line-height:1.4">${folders.length ? `${folders.length} dossiers de ton Drive sont proposés (liste tenue à jour par le script des mails) : tape quelques lettres pour filtrer. Un chemin inconnu sera créé. Tu peux aussi coller le lien d'un dossier Drive.` : "La liste des dossiers du Drive n'est pas encore disponible : tape le chemin depuis la racine (il sera créé s'il n'existe pas) ou colle le lien d'un dossier Drive."}
      ${mode === "move" ? "Le déplacement est fait par le script des mails à son prochain passage (15 min au plus)." : "Le fichier est créé tout de suite à la racine du Drive, puis rangé dans ce dossier par le script des mails à son prochain passage (15 min au plus). Les entrées déjà consignées y figureront."}</div>
    <div class="inline" style="justify-content:flex-end;margin-top:12px;gap:8px"><button class="btn secondary" data-jn-cancel>Annuler</button><button class="btn" data-jn-ok>${mode === "move" ? "Enregistrer" : "Créer le journal"}</button></div>`);
  document.querySelector("[data-modal-close]").onclick = closeModal;
  document.querySelector("[data-jn-cancel]").onclick = closeModal;
  const fi = document.querySelector("[data-jn-folder]"); fi.focus();
  document.querySelector("[data-jn-ok]").onclick = () => {
    const dossier = fi.value.trim().replace(/^\/+|\/+$/g, "");
    if (mode === "move") {
      if (m.journal) { const old = m.journal.dossier || ""; m.journal.dossier = dossier; if (old !== dossier) journalLog(m.id, "projet", `Journal à classer dans « ${journalFolderLabel(dossier) || "racine du Drive"} »`); const st = journalStatus[m.id]; if (st) st.placeAt = 0; save(); }
      closeModal(); render(); return;
    }
    const nameEl = document.querySelector("[data-jn-name]"); let name = ((nameEl && nameEl.value) || defName).trim() || defName; if (!/\.md$/i.test(name)) name += ".md";
    closeModal(); createJournal(m, name, dossier);
  };
}
async function createJournal(m, name, dossier) {
  if (!(window.DriveSync && DriveSync.isConnected())) { toast("Connecte-toi à Google Drive pour créer le journal"); return; }
  journalStatus[m.id] = { creating: true }; render();
  try {
    const id = await DriveSync.createTextFile(name, journalMarkdown(m));
    let parentInitial = ""; try { parentInitial = ((await DriveSync.fileParents(id)).parents || [])[0] || ""; } catch (e) {}
    m.journal = { fileId: id, name, dossier: dossier || "", parentInitial, createdAt: Date.now() };
    journalLog(m.id, "projet", `Journal de bord créé${dossier ? ` · à classer dans « ${journalFolderLabel(dossier)} »` : ""}`);
    journalStatus[m.id] = { ok: true, at: Date.now() };
    save();
    readerLib.texts[id] = journalMarkdown(m); if (!readerLib.docs.some((d) => d.id === id)) readerLib.docs.push({ id, name, size: 0, journal: true }); saveCache();
    toast("Journal de bord créé ✓");
    writeJournal(m.id);
  } catch (e) { journalStatus[m.id] = { ok: false, err: (e && e.message) || String(e) }; toast("Création impossible : " + ((e && e.message) || e)); }
  render();
}
// Une entrée longue (compte rendu de réunion) : première ligne visible, le reste déplié à la demande.
function journalTextHtml(e) {
  const txt = String(e.text || ""), nl = txt.indexOf("\n");
  if (nl < 0 || txt.length < 240) return `<div class="grow jn-text">${esc(txt)}</div>`;
  return `<div class="grow jn-text"><details class="jn-more"><summary>${esc(txt.slice(0, nl))}</summary><div class="md-doc jn-md">${mdToHtml(txt.slice(nl + 1))}</div></details></div>`;
}
function renderProjectJournal(m) {
  const j = m.journal, st = journalStatus[m.id] || {};
  const all = journalEntries(m.id);
  if (j && j.fileId) checkJournalPlace(m);
  const present = JOURNAL_TYPES.filter((t) => all.some((e) => e.type === t[0]));
  const chips = [`<button class="chip ${journalFilter === "tous" ? "active" : ""}" data-jn-filter="tous">Tout <span class="pm-tag">${all.length}</span></button>`]
    .concat(present.map((t) => `<button class="chip ${journalFilter === t[0] ? "active" : ""}" data-jn-filter="${t[0]}">${t[1]} ${t[2]} <span class="pm-tag">${all.filter((e) => e.type === t[0]).length}</span></button>`)).join("");
  const list = (journalFilter === "tous" ? all : all.filter((e) => e.type === journalFilter)).slice().reverse();
  let html = "", day = null;
  list.forEach((e) => {
    const d = journalDay(e.at);
    if (d !== day) { day = d; html += `<div class="jn-day">${esc(journalLongDay(d))}</div>`; }
    const ref = e.ref && e.ref.kind ? ` data-jn-open="${esc(e.ref.kind)}" data-jn-id="${esc(e.ref.id || "")}"` : "";
    html += `<div class="jn-row ${e.auto ? "auto" : "manual"}"${ref}>
      <span class="jn-time">${journalTime(e.at)}</span><span class="jn-ic">${journalIcon(e.type)}</span>
      ${journalTextHtml(e)}
      ${e.ref && e.ref.kind === "doc" && e.ref.url ? `<a class="btn ghost small" href="${esc(e.ref.url)}" target="_blank" rel="noopener" title="Ouvrir dans Drive">↗</a>` : ""}<span class="pm-tag jn-tag">${e.auto ? "auto" : e.ref && e.ref.kind === "doc" ? "document" : "note"}</span>
      ${e.auto ? "" : `<button class="btn ghost small" data-jn-edit="${e.id}" title="Modifier">✎</button>`}
      <button class="btn ghost small" data-jn-del="${e.id}" title="Retirer du journal">✕</button></div>`;
  });
  const placeTxt = !j ? "" : st.trashed ? `<span style="color:#d23c3c">Le fichier est à la corbeille du Drive.</span>`
    : !j.dossier ? "À la racine du Drive (aucun dossier demandé)."
    : st.placed === true ? `Rangé dans « ${esc(journalFolderLabel(j.dossier))} ».`
    : st.placed === false ? `À classer dans « ${esc(journalFolderLabel(j.dossier))} » · déplacement par le script des mails à son prochain passage (15 min au plus).`
    : `Dossier demandé : « ${esc(journalFolderLabel(j.dossier))} ».`;
  const head = j && j.fileId
    ? `<div class="card jn-head"><div class="inline" style="flex-wrap:wrap;gap:8px"><span style="font-size:22px">📓</span><div class="grow" style="min-width:200px"><div style="font-weight:700">${esc(j.name || "Journal de bord")}</div><div class="muted" style="font-size:12px">${placeTxt} ${st.ok === false && st.err ? `<span style="color:#d23c3c">Dernière écriture impossible : ${esc(st.err)}</span>` : st.at ? `Fichier mis à jour à ${journalTime(new Date(st.at).toISOString())}.` : ""}</div></div>
        <button class="btn ghost small" data-jn-read="${j.fileId}">📖 Lire</button>
        <a class="btn ghost small" href="https://drive.google.com/file/d/${esc(j.fileId)}/view" target="_blank" rel="noopener">↗ Drive</a>
        <button class="btn ghost small" data-jn-regen="${m.id}" title="Réécrire le fichier .md à partir des entrées">↻ Régénérer</button>
        <button class="btn ghost small" data-jn-move="${m.id}" title="Changer le dossier de classement">📁 Classer…</button></div></div>`
    : `<div class="card jn-head"><div class="inline" style="flex-wrap:wrap;gap:10px"><span style="font-size:22px">📓</span><div class="grow" style="min-width:200px"><div style="font-weight:700">Pas encore de fichier journal</div><div class="muted" style="font-size:13px">${all.length ? `${all.length} entrée${all.length > 1 ? "s" : ""} déjà consignée${all.length > 1 ? "s" : ""} ci-dessous : elles iront dans le fichier dès sa création.` : "Les entrées automatiques (temps, tâches, actions, messages) et tes notes s'accumuleront ici."} Le fichier .md se lit dans Documents et sur le Drive, dans le dossier de ton choix.</div></div>
        <button class="btn" data-jn-create="${m.id}" ${st.creating ? "disabled" : ""}>${st.creating ? "Création…" : "Créer le journal de bord"}</button></div></div>`;
  const now = new Date(); const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const draft = journalDraft(m.id);
  const form = `<div class="card jn-form"><div class="section-h" style="margin-top:0">Nouvelle entrée${draft ? ` <span class="muted" style="font-weight:400;font-size:12px">· brouillon conservé (${esc(journalTime(new Date(draft.savedAt).toISOString()))})</span>` : ""}</div>
      <textarea data-jn-text data-autogrow data-m="${m.id}" rows="5" placeholder="Ce que je veux consigner : décision, appel, point d'étape, idée…">${draft ? esc(draft.text) : ""}</textarea>
      <div class="inline" style="flex-wrap:wrap;gap:8px;margin-top:8px"><input type="datetime-local" data-jn-at value="${esc((draft && draft.at) || local)}" style="width:auto"/><span class="muted" style="font-size:12px">Le texte est gardé sur cet appareil jusqu'à « Consigner », même si l'écran se redessine.</span><span class="grow"></span>${draft ? `<button class="btn ghost small" data-jn-discard="${m.id}">Effacer le brouillon</button>` : ""}<label class="btn secondary small" style="cursor:pointer" title="Joindre un document .md ou .txt : il devient un document de l'app et le journal en garde la trace">📎 Joindre un document<input type="file" accept=".md,.txt,.markdown,text/markdown,text/plain" data-jn-attach="${m.id}" style="display:none"/></label><button class="btn" data-jn-add="${m.id}">📝 Consigner</button></div></div>`;
  return `${head}${form}
    <div class="chip-row" style="margin:12px 0">${chips}</div>
    <div class="jn-list">${html || `<div class="center-empty">Aucune entrée${journalFilter !== "tous" ? " de ce type" : ""}.</div>`}</div>`;
}

function renderMissionDetail(id) {
  const m = state.missions.find((x) => x.id === id);
  if (!m) return renderMissions();
  if (projectTabFor !== m.id) { projectTab = "resume"; projectTabFor = m.id; }
  const statusOpts = STATUSES.map((s) => `<option value="${s.code}" ${s.code === m.statusCode ? "selected" : ""}>${s.label}</option>`).join("");
  const running = projectRunning(m);
  const timerBar = running.length
    ? running.map((e) => `<div class="run-banner"><span class="run-dot"></span>
        <span class="grow">⏱ ${esc(e.title || "Suivi du projet")} · <span class="timer running" data-entry-time="${e.id}">${fmtDuration(entryElapsed(e))}</span></span>
        <button class="btn danger small" data-stop-entry="${e.id}" data-m="${m.id}">■ Arrêter</button></div>`).join("")
    : `<div class="inline" style="margin-bottom:12px;flex-wrap:wrap">
        <button class="btn" data-project-timer="${m.id}">▶ Suivi du projet</button>
        <span class="muted" style="font-size:13px">Temps total : <span class="timer" data-total="${m.id}">${fmtDuration(missionTotal(m))}</span> · cette semaine : ${fmtDuration(projectWeekSeconds(m))}</span></div>`;
  const tabs = PROJECT_TABS.map(([tid, lbl]) => `<button class="chip ${projectTab === tid ? "active" : ""}" data-projtab="${tid}">${lbl}</button>`).join("");
  const body = projectTab === "gestion" ? renderProjectGestion(m) : projectTab === "chrono" ? renderProjectChrono(m) : projectTab === "courrier" ? renderProjectCourrier(m) : projectTab === "journal" ? renderProjectJournal(m) : renderProjectResume(m);
  return `<button class="back" data-back>‹ Projets</button>
    <div class="toolbar">
      <input class="grow" data-bind="missions|${m.id}|title" value="${esc(m.title)}" placeholder="Intitulé du projet" style="font-size:21px;font-weight:700"/>
      <select data-bind="missions|${m.id}|statusCode" style="width:auto">${statusOpts}</select>
    </div>
    ${timerBar}
    <div class="chip-row" style="margin-bottom:14px">${tabs}</div>
    ${body}`;
}

// ---- Résumé ----
// Vue d'ensemble façon « Résumé » Jira : répartition, flux sur 30 jours, charge, échéances, activité récente.
function renderProjectOverview(m, ts) {
  if (!ts.length) return "";
  ensureTaskKeys();
  const since = Date.now() - 30 * 864e5, sinceISO = new Date(since).toISOString();
  const open = ts.filter((t) => !taskDone(t));
  const byStatus = TASK_STATUSES.map((st) => ({ st, n: ts.filter((t) => (t.status || "aFaire") === st.code).length })).filter((x) => x.n);
  const byPr = TASK_PRIORITIES.map((p) => ({ p, n: open.filter((t) => (t.priority || "moyenne") === p[0]).length })).filter((x) => x.n);
  const created30 = ts.filter((t) => (t.createdAt || 0) >= since).length;
  const done30 = ts.filter((t) => taskDone(t) && (t.history || []).some((h) => h.field === "status" && h.to === "termine" && h.at >= sinceISO)).length;
  const restMin = open.reduce((a, t) => a + (Number(t.estimationMin) || 0), 0), estAll = ts.reduce((a, t) => a + (Number(t.estimationMin) || 0), 0);
  const spent = missionTotal(m);
  const who = {}; open.forEach((t) => { const k = t.assignee || "Moi"; who[k] = (who[k] || 0) + 1; });
  const soon = sortTasks(open.filter((t) => t.dueDate && daysUntil(t.dueDate) >= 0 && daysUntil(t.dueDate) <= 7));
  const acts = [];
  ts.forEach((t) => { (t.history || []).forEach((h) => acts.push({ at: h.at, t, txt: `${taskFieldLabel(h.field)} : ${taskHistoryValue(h.field, h.from)} → ${taskHistoryValue(h.field, h.to)}` })); (t.comments || []).forEach((c) => acts.push({ at: c.at, t, txt: "💬 " + c.text })); });
  acts.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const bar = (parts, total) => `<div class="ov-bar">${parts.map((x) => `<div style="width:${Math.max(2, 100 * x.n / total)}%;background:${x.c}" title="${esc(x.l)} : ${x.n}"></div>`).join("")}</div><div class="ov-legend">${parts.map((x) => `<span><i style="background:${x.c}"></i>${esc(x.l)} ${x.n}</span>`).join("")}</div>`;
  const kpi = (v, l) => `<div class="kpi" style="cursor:default"><span class="kpi-val">${v}</span><span class="kpi-label">${l}</span></div>`;
  return `<div class="section-h">Vue d'ensemble</div>
    <div class="kpi-grid">
      ${kpi(open.length, "tâches ouvertes")}${kpi(created30, "créées sur 30 jours")}${kpi(done30, "terminées sur 30 jours")}
      ${kpi(restMin ? fmtEstim(restMin) : "—", "charge restante estimée")}${kpi(`${fmtDurationShort(spent) || "0"}${estAll ? ` <span class="muted" style="font-size:13px">/ ${esc(fmtEstim(estAll))} estimé</span>` : ""}`, "temps passé")}
      ${kpi(Object.keys(who).map((k) => `${esc(k)} ${who[k]}`).join(" · ") || "—", "ouvertes par personne")}
    </div>
    <div class="dash-cols"><div class="card"><div class="muted" style="font-size:12px;margin-bottom:6px">Par statut</div>${bar(byStatus.map((x) => ({ l: x.st.label, n: x.n, c: GANTT_COLORS[x.st.code] })), ts.length)}</div>
      <div class="card"><div class="muted" style="font-size:12px;margin-bottom:6px">Ouvertes par priorité</div>${byPr.length ? bar(byPr.map((x) => ({ l: x.p[1], n: x.n, c: x.p[2] })), open.length) : '<div class="muted" style="font-size:13px">Rien d\'ouvert.</div>'}</div></div>
    <div class="dash-cols"><div class="card"><div class="muted" style="font-size:12px;margin-bottom:6px">Échéances sous 7 jours</div>${soon.length ? soon.map((t) => `<div class="brief-row" data-open-task="${t.id}"><span class="tk-key">${esc(t.key || "")}</span><span class="brief-main">${esc(t.title || "")}</span><span class="muted" style="font-size:12px">${esc(fmtDate(t.dueDate))}</span></div>`).join("") : '<div class="muted" style="font-size:13px">Aucune.</div>'}</div>
      <div class="card"><div class="muted" style="font-size:12px;margin-bottom:6px">Activité récente</div>${acts.slice(0, 8).map((a) => `<div class="ov-act" data-open-task="${a.t.id}"><span class="muted">${esc(fmtDateTimeISO(a.at))}</span> <span class="tk-key">${esc(a.t.key || "")}</span> ${esc(a.txt)}</div>`).join("") || '<div class="muted" style="font-size:13px">Rien encore.</div>'}</div></div>`;
}
function renderProjectResume(m) {
  const ts = projectTasks(m);
  const done = ts.filter(taskDone).length;
  const enCours = ts.filter((t) => t.status === "enCours").length;
  const late = ts.filter((t) => !taskDone(t) && t.dueDate && daysUntil(t.dueDate) < 0);
  const next = sortTasks(ts.filter((t) => !taskDone(t) && t.dueDate && daysUntil(t.dueDate) >= 0))[0];
  const prog = projectProgress(m);
  const mails = projectThreads(m).length;
  const stat = (n, lbl, color) => `<div class="cal-stat"${color ? ` style="border-left:4px solid ${color}"` : ""}><div class="cal-stat-n">${n}</div><div class="cal-stat-l">${lbl}</div></div>`;
  const entries = [...(m.entries || [])].sort((a, b) => (!!b.timerStartedAt - !!a.timerStartedAt) || (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0));
  const entriesHtml = entries.length ? entries.map((e) => renderEntry(m.id, e)).join("") : '<div class="muted" style="padding:8px 2px">Aucun élément.</div>';
  const kindButtons = KINDS.map((k) => `<button class="chip" data-add-entry="${k.code}" data-m="${m.id}">${k.ic} ${k.label}</button>`).join("");
  return `<div class="cal-stats">
      ${stat(prog == null ? "—" : prog + " %", "avancement", prog == null ? "" : "var(--primary)")}
      ${stat(`${done}/${ts.length}`, `tâches terminées${enCours ? ` · ${enCours} en cours` : ""}`)}
      ${stat(late.length, "en retard", late.length ? "#d23c3c" : "")}
      ${stat(next ? fmtDate(next.dueDate) : "—", next ? `prochaine échéance · ${esc(next.title || "tâche")}` : "prochaine échéance")}
      ${stat(`<span class="timer" data-total="${m.id}">${fmtDuration(missionTotal(m))}</span>`, `temps passé depuis le début${missionStart(m) ? ` · ${esc(fmtDate(missionStart(m)))}` : ""}`)}
      ${stat(`<span class="timer" data-week="${m.id}">${fmtDuration(projectWeekSeconds(m))}</span>`, "cette semaine · depuis lundi")}
      ${stat(mails, "fils de correspondance")}
    </div>
    ${prog != null ? `<div class="pm-bar" style="margin:8px 0 14px"><div class="pm-bar-fill" style="width:${prog}%"></div></div>` : ""}
    ${renderProjectOverview(m, ts)}
    <div class="card">
      <label class="field"><span>Société</span>${companySelect(`missions|${m.id}|companyId`, m.companyId)}</label>
      <label class="field"><span>Date de démarrage</span><input type="date" data-bind="missions|${m.id}|startDate" data-rerender value="${esc(missionStart(m))}"/></label>
      <label class="field"><span>Objectif / description</span><textarea data-bind="missions|${m.id}|summary" placeholder="En deux lignes : de quoi il s'agit, ce qu'on attend.">${esc(m.summary || "")}</textarea></label>
      <div class="field-b"><span>${icon("bell")} Notifications de ce projet</span>
        <label class="inline-check"><input type="checkbox" data-notify="mails" data-m="${m.id}" ${projectNotify(m).mails ? "checked" : ""}/> <span>Nouveaux mails dans la correspondance</span></label>
        <label class="inline-check"><input type="checkbox" data-notify="deadlines" data-m="${m.id}" ${projectNotify(m).deadlines ? "checked" : ""}/> <span>Échéances des tâches, chaque jour à partir de J-7 (retards compris)</span></label>
        <div class="muted" style="font-size:13px">Elles arrivent dans la cloche 🔔 ; un clic sur une notification l'ouvre et l'efface.</div>
      </div>
      <div class="muted" style="font-size:13px">Dernier événement : ${missionLast(m) ? esc(fmtDate(missionLast(m))) : "—"}</div>
    </div>
    ${late.length ? `<div class="section-h" style="color:#d23c3c">⚠️ En retard <span class="muted">(${late.length})</span></div>
      <div class="list">${late.map((t) => `<div class="row" data-goto-gestion style="border-left-color:#d23c3c"><div class="grow"><div class="r-title">${esc(t.title || "Tâche")}</div><div class="r-sub">${esc(deadlineInfo(t.dueDate, false).label)}${t.assignee ? ` · ${esc(t.assignee)}` : ""}</div></div><span class="muted">›</span></div>`).join("")}</div>` : ""}
    <div class="section-h">Historique du projet</div>
    <div class="list">${entriesHtml}</div>
    <div class="chip-row" style="margin-top:12px">${kindButtons}</div>
    <div style="margin-top:22px"><button class="btn danger small" data-del-mission="${m.id}">Supprimer le projet</button></div>`;
}

// ---- Gestion de projet ----
const PG_VIEW_KEY = "op01_pg_view";
let pgView = (() => { try { return localStorage.getItem(PG_VIEW_KEY) || "backlog"; } catch (e) { return "backlog"; } })();
function renderProjectGestion(m) {
  ensureTaskKeys();
  const ts = projectTasks(m);
  const modes = `<div class="chip-row" style="margin:0 0 10px">${[["backlog", "Backlog"], ["kanban", "Kanban"], ["sections", "Par section"]].map(([k, l]) => `<button class="chip ${pgView === k ? "active" : ""}" data-pg-view="${k}">${l}</button>`).join("")}</div>`;
  if (pgView !== "sections") {
    const open = ts.filter((t) => !taskDone(t));
    const late = open.filter((t) => t.dueDate && daysUntil(t.dueDate) < 0), soon = open.filter((t) => t.dueDate && daysUntil(t.dueDate) >= 0 && daysUntil(t.dueDate) <= 7), noDue = open.filter((t) => !t.dueDate);
    const alerts = [late.length ? `<span class="pm-alert late">⚠️ ${late.length} en retard</span>` : "", soon.length ? `<span class="pm-alert soon">⏳ ${soon.length} sous 7 jours</span>` : "", noDue.length ? `<span class="pm-alert none">📭 ${noDue.length} sans date limite</span>` : "", !late.length && !soon.length && !noDue.length && open.length ? '<span class="pm-alert ok">✓ Aucune alerte</span>' : ""].filter(Boolean).join(" ");
    const list = ts.filter(taskMatchesFilterNoMission);
    const body = pgView === "kanban" ? kanbanBoardHtml(list, { mission: m }) : renderTaskBacklog(list, { noPanel: true });
    return `${modes}<div class="inline" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">${alerts || '<span class="muted" style="font-size:13px">Aucune tâche pour l\'instant.</span>'}
      <span class="grow"></span>
      <button class="btn ghost small" data-share-project="${m.id}">${icon("external")} Partager</button>
      <button class="btn ghost small" data-import-tasks="${m.id}" title="Importer des tâches depuis un fichier CSV (tableau de suivi) ou JSON">${icon("download")} Importer</button>
      <button class="btn small" data-add-ptask="${m.id}" data-section="">+ Tâche</button></div>
      ${taskFiltersHtml({ scope: ts, noMission: true })}
      ${body}`;
  }
  const open = ts.filter((t) => !taskDone(t));
  const late = open.filter((t) => t.dueDate && daysUntil(t.dueDate) < 0);
  const soon = open.filter((t) => t.dueDate && daysUntil(t.dueDate) >= 0 && daysUntil(t.dueDate) <= 7);
  const noDue = open.filter((t) => !t.dueDate);
  const alerts = [
    late.length ? `<span class="pm-alert late">⚠️ ${late.length} en retard</span>` : "",
    soon.length ? `<span class="pm-alert soon">⏳ ${soon.length} sous 7 jours</span>` : "",
    noDue.length ? `<span class="pm-alert none">📭 ${noDue.length} sans date limite</span>` : "",
    !late.length && !soon.length && !noDue.length && open.length ? '<span class="pm-alert ok">✓ Aucune alerte</span>' : ""
  ].filter(Boolean).join(" ");
  const names = {};
  state.contacts.forEach((c) => { const n = contactName(c); if (n) names[n] = 1; });
  state.tasks.forEach((t) => { if (t.assignee) names[t.assignee] = 1; });
  const datalist = `<datalist id="assigneeList"><option value="Moi"></option>${Object.keys(names).sort((a, b) => a.localeCompare(b, "fr")).map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>`;
  const progOpts = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  const row = (t) => {
    const done = taskDone(t);
    const di = deadlineInfo(t.dueDate, done);
    const p = taskProgress(t);
    const running = (m.entries || []).some((e) => e.taskId === t.id && e.timerStartedAt);
    const secs = taskSeconds(m, t);
    const origin = taskOrigin(t).map((o) => o.link
      ? `<a class="pm-tag" href="${esc(o.link)}" target="_blank" rel="noopener">${o.ic} ${esc(o.label)}</a>`
      : `<span class="pm-tag">${o.ic} ${esc(o.label)}</span>`).join(" ");
    return `<tr class="${done ? "done" : ""}${t.parentId ? " pm-sub" : ""}" style="border-left:4px solid ${di.color}">
      <td class="pm-title"><div class="tk-badges">${taskBadges(t, true)}<span class="grow"></span><button class="btn ghost small" data-open-task="${t.id}" title="Ouvrir la fiche">↗</button></div>
        <input class="flat-input" data-taskfield="title" data-t="${t.id}" value="${esc(t.title)}" placeholder="Intitulé de la tâche"/>
        ${t.notes ? `<div class="pm-note">${esc(t.notes)}</div>` : ""}
        <div class="pm-origin">${origin}${t.durationDays ? `<span class="pm-tag">⏳ ${esc(String(t.durationDays).replace(".", ","))} j</span>` : ""}</div></td>
      <td><input class="flat-input" list="assigneeList" data-taskfield="assignee" data-t="${t.id}" value="${esc(t.assignee || "")}" placeholder="—"/></td>
      <td class="pm-due"><input type="date" data-taskdue="${t.id}" value="${esc(t.dueDate || "")}"/>
        <div class="pm-dl" style="color:${di.muted ? "var(--muted)" : di.color}">${di.muted ? esc(di.label) : "⬤ " + esc(di.label)}</div></td>
      <td class="pm-prog"><select data-taskprog="${t.id}">${progOpts.map((v) => `<option value="${v}" ${v === p || (p > 0 && v === Math.round(p / 10) * 10 && v !== 100 && !done) ? "selected" : ""}>${v} %</option>`).join("")}</select>
        <div class="pm-bar"><div class="pm-bar-fill" style="width:${p}%"></div></div></td>
      ${taskEstimCell(t, secs)}
      <td class="pm-time"><span class="timer ${running ? "running" : ""}">${secs ? fmtDurationShort(secs) : "—"}</span>
        <button class="btn ${running ? "danger" : "ghost"} small" data-task-timer="${t.id}" data-m="${m.id}" title="${running ? "Arrêter le chrono" : "Lancer le chrono sur cette tâche"}">${running ? "■" : "▶"}</button></td>
      <td class="pm-x"><button class="btn ghost small" data-del-task="${t.id}" title="Supprimer">✕</button></td>
    </tr>`;
  };
  const sections = projectSections(m);
  // Dans une section : les tâches, chacune suivie de ses sous-tâches (indentées).
  const bySection = (name) => { const inSec = ts.filter((t) => (t.section || "") === name); const ids = {}; inSec.forEach((t) => { ids[t.id] = 1; }); const out = []; sortTasks(inSec.filter((t) => !t.parentId || !ids[t.parentId])).forEach((t) => { out.push(t); sortTasks(inSec.filter((x) => x.parentId === t.id)).forEach((x) => out.push(x)); }); return out; };
  const block = (name) => {
    const items = bySection(name);
    const head = name
      ? `<tr class="pm-section"><td colspan="7"><div class="inline"><input class="flat-input grow" data-section-name="${esc(name)}" data-m="${m.id}" value="${esc(name)}"/>
          <span class="muted" style="font-size:13px">${items.filter(taskDone).length}/${items.length}</span>
          <button class="btn ghost small" data-add-ptask="${m.id}" data-section="${esc(name)}">+ Tâche</button>
          <button class="btn ghost small" data-del-section="${esc(name)}" data-m="${m.id}" title="Retirer la section (les tâches restent)">✕</button></div></td></tr>`
      : `<tr class="pm-section"><td colspan="7"><div class="inline"><span class="grow muted">Sans section</span>
          <button class="btn ghost small" data-add-ptask="${m.id}" data-section="">+ Tâche</button></div></td></tr>`;
    if (!name && !items.length && sections.length) return "";
    return head + (items.map(row).join("") || `<tr><td colspan="7" class="muted" style="padding:8px 12px;font-size:13px">Aucune tâche.</td></tr>`);
  };
  const body = sections.map(block).join("") + block("");
  return `${modes}<div class="inline" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">${alerts || '<span class="muted" style="font-size:13px">Aucune tâche pour l\'instant.</span>'}
      <span class="grow"></span>
      <button class="btn ghost small" data-import-tasks="${m.id}" title="Importer des tâches depuis un fichier CSV (tableau de suivi) ou JSON">${icon("download")} Importer</button>
      <button class="btn secondary small" data-add-section="${m.id}">+ Section</button>
      <button class="btn small" data-add-ptask="${m.id}" data-section="">+ Tâche</button></div>
    ${datalist}
    <div class="table-wrap"><table class="pm-table">
      <thead><tr><th>Tâche</th><th>Personne en charge</th><th>Date limite</th><th>Avancement</th><th>Estimation</th><th>Temps</th><th></th></tr></thead>
      <tbody>${body}</tbody></table></div>
    <div class="muted" style="font-size:12px;margin-top:8px">Une tâche à 100 % passe « Terminée » ; une tâche avec un avancement passe « En cours ». Les tâches se retrouvent aussi dans l'onglet Tâches et, si elles ont une date limite ou un créneau, dans Planning.</div>`;
}

// ---- Notifications par projet ----
// Deux déclencheurs, activables projet par projet : nouveaux mails dans la
// correspondance, et échéances de tâches chaque jour à partir de J-7 (retards
// compris). Les notifications vivent dans l'app (cloche) et sont synchronisées ;
// sur ordinateur, le navigateur peut en plus les afficher quand l'app est ouverte.
const NOTIF_DL_DAYS = 7;
const NOTIF_SEEN_TTL = 60 * 86400000;
const projectNotify = (m) => Object.assign({ mails: false, deadlines: false }, m.notify || {});
function setProjectNotify(m, field, on) {
  m.notify = projectNotify(m);
  m.notify[field] = !!on;
  // Activer les mails ne doit pas déclencher une rafale sur tout l'historique.
  if (field === "mails" && on) m.notifyMailsSince = Date.now();
  const kind = field === "mails" ? "mail" : "deadline";
  if (!on) state.notifs = (state.notifs || []).filter((n) => !(n.missionId === m.id && n.kind === kind));
}
function pushNotif(n) {
  state.notifs = state.notifs || []; state.notifSeen = state.notifSeen || {};
  if (state.notifSeen[n.key] || state.notifs.some((x) => x.key === n.key)) return false;
  n.id = uid(); n.at = Date.now();
  state.notifs.push(n);
  return true;
}
// Crée les notifications manquantes ; renvoie celles créées (pour l'affichage système).
function computeNotifications() {
  const created = [];
  const today = todayISO();
  state.missions.forEach((m) => {
    const nf = projectNotify(m);
    if (nf.mails) {
      const since = m.notifyMailsSince || 0;
      projectThreads(m).forEach((th) => {
        const t = th.date ? new Date(th.date).getTime() : 0;
        if (t <= since) return;
        const n = { kind: "mail", missionId: m.id, key: `mail:${m.id}:${th.id}`, title: `✉️ ${m.title || "Projet"}`,
          body: `${th.subject || "(sans objet)"}${th.fromName ? ` · ${th.fromName}` : ""}`, section: "missions", detailId: m.id, tab: "courrier" };
        if (pushNotif(n)) created.push(n);
      });
    }
    if (nf.deadlines) {
      projectTasks(m).forEach((t) => {
        if (taskDone(t) || !t.dueDate) return;
        const d = daysUntil(t.dueDate);
        if (d > NOTIF_DL_DAYS) return;
        const label = d < 0 ? `en retard de ${-d} j` : d === 0 ? "aujourd'hui" : d === 1 ? "demain" : `J-${d}`;
        const n = { kind: "deadline", missionId: m.id, key: `dl:${t.id}:${today}`, title: `⏰ ${m.title || "Projet"}`,
          body: `${t.title || "Tâche"} · ${label} (${fmtDate(t.dueDate)})`, section: "missions", detailId: m.id, tab: "gestion" };
        if (pushNotif(n)) created.push(n);
      });
    }
  });
  // Les marques « déjà vue » anciennes sont oubliées, pour ne pas grossir sans fin.
  const seen = state.notifSeen || {}; const lim = Date.now() - NOTIF_SEEN_TTL;
  Object.keys(seen).forEach((k) => { if (seen[k] < lim) delete seen[k]; });
  return created;
}
function dismissNotif(id) {
  state.notifSeen = state.notifSeen || {};
  const n = (state.notifs || []).find((x) => x.id === id);
  if (n) state.notifSeen[n.key] = Date.now();
  state.notifs = (state.notifs || []).filter((x) => x.id !== id);
}
function dismissAllNotifs() {
  state.notifSeen = state.notifSeen || {};
  (state.notifs || []).forEach((n) => { state.notifSeen[n.key] = Date.now(); });
  state.notifs = [];
}
// Clic sur une notification : elle disparaît et l'élément visé s'ouvre.
function openNotif(id) {
  const n = (state.notifs || []).find((x) => x.id === id); if (!n) return;
  dismissNotif(id); save(); closeModal();
  if (n.section === "missions" && n.detailId && findMission(n.detailId)) { projectTab = n.tab || "resume"; projectTabFor = n.detailId; openDetail("missions", n.detailId); }
  else if (n.section === "reader" && n.docId) { state.readerCurrent = n.docId; reader.kind = "md"; saveReader(); go("reader"); ensureDocText(n.docId); }
  else go(n.section || "missions");
  renderNotifBell();
}
const notifCount = () => (state.notifs || []).length;
// La cloche : dans le menu (ordinateur) et dans la barre d'onglets (mobile).
function renderNotifBell() {
  const n = notifCount();
  const el = document.getElementById("notifBell");
  if (el) {
    el.innerHTML = `${icon("bell")}${n ? `<span class="notif-badge">${n}</span>` : ""}`;
    el.classList.toggle("has", n > 0);
    el.onclick = showNotifPanel;
  }
  // Sur mobile, la cloche vit dans la feuille « Plus » ; son bouton porte le badge.
  const more = document.getElementById("tabBell");
  if (more) { renderMoreBadge(); more.onclick = showMoreSheet; }
}
function showNotifPanel() {
  const list = [...(state.notifs || [])].sort((a, b) => (b.at || 0) - (a.at || 0));
  const rows = list.map((n) => `<div class="row" data-notif-open="${n.id}" style="border-left-color:${n.kind === "mail" ? "var(--positive)" : "#d23c3c"}">
      <div class="grow"><div class="r-title">${esc(n.title)}</div><div class="r-sub">${esc(n.body)}</div></div><span class="muted">›</span></div>`).join("");
  let sys;
  if (!("Notification" in window)) sys = '<span class="muted" style="font-size:13px">Notifications système indisponibles sur cet appareil : elles restent dans l\'app.</span>';
  else if (Notification.permission === "granted") sys = '<span class="muted" style="font-size:13px">Notifications système activées sur cet appareil (quand l\'app est ouverte).</span>';
  else if (Notification.permission === "denied") sys = '<span class="muted" style="font-size:13px">Notifications système refusées dans le navigateur (réglages du site pour les réactiver).</span>';
  else sys = '<button class="btn secondary small" data-notif-sys>Activer les notifications système sur cet appareil</button>';
  showModal(`<div class="modal-head"><strong class="grow">${icon("bell")} Notifications${list.length ? ` (${list.length})` : ""}</strong>
      ${list.length ? '<button class="btn ghost small" data-notif-clear>Tout effacer</button>' : ""}<button class="btn ghost small" data-modal-close>✕</button></div>
    ${list.length ? `<div class="list">${rows}</div>` : '<div class="center-empty">Aucune notification.<br><span style="font-size:13px">Active-les projet par projet, dans le résumé du projet.</span></div>'}
    <div style="margin-top:12px">${sys}</div><div style="margin-top:12px">${pushPanelHtml()}</div>`);
  document.querySelectorAll("[data-modal-close]").forEach((b) => b.onclick = closeModal);
  wirePushPanel();
  document.querySelectorAll("[data-notif-open]").forEach((r) => r.onclick = () => openNotif(r.dataset.notifOpen));
  const clr = document.querySelector("[data-notif-clear]");
  if (clr) clr.onclick = () => { dismissAllNotifs(); save(); closeModal(); renderNotifBell(); toast("Notifications effacées"); };
  const sysBtn = document.querySelector("[data-notif-sys]");
  if (sysBtn) sysBtn.onclick = () => { try { Notification.requestPermission().then(() => showNotifPanel()); } catch (e) {} };
}
// Notification système (ordinateur), en plus de la cloche ; cliquer l'ouvre dans l'app.
function notifySystem(list) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  list.slice(0, 5).forEach((n) => {
    try {
      const o = new Notification(n.title, { body: n.body, tag: n.key });
      o.onclick = () => { try { window.focus(); } catch (e) {} openNotif(n.id); };
    } catch (e) {}
  });
}
// Point d'entrée : au lancement, après lecture des mails, et périodiquement.
function refreshNotifications() {
  const created = computeNotifications();
  if (created.length) { save({ silent: true }); notifySystem(created); }
  renderNotifBell();
  return created;
}

// ----------------------------- À traiter (événements du Mac mini) -----------------------------
// Le pipeline « assistants » (Mac mini) lit mails et messages, les classe
// (urgence 1–4, action proposée, résumé d'une phrase) et les envoie au script
// relais Apps Script, qui les fusionne dans operations01-evenements.json.
// L'app lit ce fichier et reste maître du statut : nouveau → traite | ignore.
let eventStore = null, eventLoading = false, eventLoadedAt = 0, eventError = "";
const EVENT_FRESH = 5 * 60000;   // le Mac mini pousse toutes les 5 minutes
const EVENT_RETRY = 5 * 60000;
const EV_CANAL_KEY = "op01_ev_canal";
let eventFilter = { statut: "nouveau", source: "", compte: "", expediteur: "", canal: (() => { try { return localStorage.getItem(EV_CANAL_KEY) || ""; } catch (e) { return ""; } })() };
// Vue par type de canal (pastilles) : chaque groupe réunit une ou plusieurs pastilles de channelOf().
const CHANNEL_GROUPS = [
  { key: "choice", label: "Mail Choice", cls: ["ch-choice"] }, { key: "icarus", label: "Mail Icarus", cls: ["ch-icarus"] }, { key: "majandco", label: "Mail Majandco", cls: ["ch-majandco"] },
  { key: "mail", label: "Autres mails", cls: ["ch-mail"] }, { key: "sms", label: "SMS · iMessage", cls: ["ch-sms", "ch-imessage"] }, { key: "whatsapp", label: "WhatsApp", cls: ["ch-whatsapp"] }, { key: "autre", label: "Autres", cls: ["ch-autre"] }];
const channelGroupOf = (ev) => { const cls = channelOf(ev).cls; return (CHANNEL_GROUPS.find((g) => g.cls.indexOf(cls) > -1) || CHANNEL_GROUPS[CHANNEL_GROUPS.length - 1]).key; };
const EVENT_SOURCES = { mail: "Mail", sms: "SMS", imessage: "iMessage", whatsapp: "WhatsApp", googlechat: "Google Chat", bluesky: "Bluesky", linkedin: "LinkedIn", x: "X" };
const CTX_SOURCES = { correspondance: "Correspondance", projet: "Projet", evenement: "Message", tache: "Tâche", document: "Document", agenda: "Agenda", contact: "Contact" };
const EVENT_SOURCE_ICONS = { mail: "mail", sms: "smartphone", imessage: "message", whatsapp: "message", googlechat: "message-square", bluesky: "feather", linkedin: "briefcase", x: "message-square" };
const EVENT_COMPTES = { choicefinance: "Choice Finance", majandco: "Majandco", icarus: "Icarus Swarms", gmail: "Gmail", outlook: "Outlook", "messages-mac-mini": "Messages", "whatsapp-mac-mini": "WhatsApp" };
const EVENT_ACTIONS = { repondre: "Répondre", deleguer: "Déléguer", planifier: "Planifier", lire: "Lire", archiver: "Archiver" };
const EVENT_URGENCES = { 1: "Immédiat", 2: "Aujourd'hui", 3: "Cette semaine", 4: "Quand possible" };
const EVENT_STATUTS = { nouveau: "Nouveaux", traite: "Traités", ignore: "Ignorés" };
const eventsAll = () => (eventStore && Array.isArray(eventStore.evenements)) ? eventStore.evenements.filter((e) => e && e.id) : [];
const eventStatut = (e) => EVENT_STATUTS[e.statut] ? e.statut : "nouveau";
const eventsNew = () => eventsAll().filter((e) => eventStatut(e) === "nouveau");
// Expéditeurs prioritaires : leurs messages passent en « Immédiat », quel que soit
// le classement du Mac mini. Libellé = nom (tous ses mots doivent figurer dans le
// nom de l'expéditeur, dans n'importe quel ordre, sans accents) ou adresse exacte.
const DEFAULT_VIP = [["vip-helene-jullien", "Hélène Jullien"], ["vip-anicette-arbia", "Anicette Arbia"], ["vip-alix-arbia-jullien", "Alix Arbia Jullien"]];
const vipNorm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9@.]+/g, " ").replace(/\s+/g, " ").trim();
const vipList = () => (Array.isArray(state.vipSenders) ? state.vipSenders : (state.vipSenders = []));
function vipMatches(label, ev) {
  const l = vipNorm(label); if (!l) return false;
  const f = eventFrom(ev);
  if (l.indexOf("@") > -1) return l === String(f.adresse || "").toLowerCase().trim();
  const words = l.split(" "), nomWords = vipNorm(f.nom || "").split(" ");
  return words.every((w) => nomWords.indexOf(w) > -1);
}
const isVip = (ev) => vipList().some((v) => vipMatches(v.label, ev));
const vipEntryFor = (ev) => vipList().find((v) => vipMatches(v.label, ev)) || null;
const eventUrgence = (e) => isVip(e) ? 1 : Math.min(4, Math.max(1, Number(e.urgence) || 4));
// Premier lancement sur un appareil : la liste de départ, avec des identifiants fixes
// (la fusion entre appareils ne crée donc pas de doublons).
function seedVip() {
  let seeded = false;
  try { seeded = localStorage.getItem("op01_vipSeeded") === "1"; } catch (e) {}
  if (seeded) return;
  let added = 0;
  DEFAULT_VIP.forEach(([id, label]) => { if (!vipList().some((v) => v.id === id)) { vipList().push({ id, label }); added++; } });
  try { localStorage.setItem("op01_vipSeeded", "1"); } catch (e) {}
  // Enregistré localement seulement : la prochaine synchronisation l'emporte sur le Drive.
  if (added) storeState();
}
// Les virements entre mes sociétés étaient comptés en charges / produits : ils passent hors
// résultat, et la catégorie « Remboursement de créances » est proposée. Une fois par appareil.
function seedBilan() {
  let done = false;
  try { done = localStorage.getItem("op01_bilanSeeded") === "1"; } catch (e) {}
  if (done) return;
  let changed = false;
  const vi = state.categories.find((c) => c.name === CAT_INTERNE); if (vi && vi.nature !== "bilan") { vi.nature = "bilan"; changed = true; }
  if (!state.categories.some((c) => c.name === CAT_REMBOURSEMENT)) { state.categories.push({ id: catIdDe(CAT_REMBOURSEMENT), name: CAT_REMBOURSEMENT, nature: "bilan", sortIndex: state.categories.length }); changed = true; }
  try { localStorage.setItem("op01_bilanSeeded", "1"); } catch (e) {}
  if (changed) storeState();
}
function addVip(label) {
  label = String(label || "").trim(); if (!label) return null;
  if (vipList().some((v) => vipNorm(v.label) === vipNorm(label))) return null;
  const v = { id: uid(), label }; vipList().push(v); save(); return v;
}
function removeVip(id) { state.vipSenders = vipList().filter((v) => v.id !== id); save(); }
function renderVipBox() {
  const items = vipList().map((v) => `<span class="chip vip-chip">${icon("star")} ${esc(v.label)} <button class="chip-x" data-vip-del="${esc(v.id)}" title="Retirer">✕</button></span>`).join("");
  return `<details class="vip-box"><summary class="muted" style="cursor:pointer;font-size:13px">${icon("star")} Expéditeurs prioritaires (${vipList().length})</summary>
    <div class="muted" style="font-size:13px;margin:6px 0">Leurs messages et SMS passent en <strong>Immédiat</strong>, quel que soit le classement. Un nom (les mots dans n'importe quel ordre) ou une adresse e-mail.</div>
    <div class="chip-row" style="margin-bottom:8px">${items || '<span class="muted" style="font-size:13px">Aucun.</span>'}</div>
    <form class="inline" data-vip-form style="gap:8px"><input data-vip-input placeholder="Nom ou adresse…" autocomplete="off" style="max-width:280px"/><button class="btn ghost small" type="submit">Ajouter</button></form></details>`;
}
const eventVisible = () => view.section === "atraiter";
const eventsReady = () => !!(window.DriveSync && DriveSync.isConnected() && DriveSync.readEvenements);
// Urgence croissante, puis les plus récents d'abord.
function sortEvents(list) {
  return [...list].sort((a, b) => eventUrgence(a) - eventUrgence(b) || String(b.recu_le || "").localeCompare(String(a.recu_le || "")));
}
function fmtDateTimeISO(iso) {
  const d = new Date(iso); if (!iso || isNaN(d)) return "";
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" }) + " " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}
// Adresse de la boîte correspondant à un compte du pipeline, cherchée parmi les
// boîtes connues de l'app : sert à ouvrir Gmail dans le bon compte. Le compte
// « outlook » est redirigé vers la boîte Gmail.
const EVENT_ADDRESSES = { choicefinance: "gregory.arbia@choicefinance.fr", majandco: "gregory.arbia@majandco.fr", icarus: "garbia@icarusswarms.ai", gmail: "gy.arbia@gmail.com", outlook: "gy.arbia@gmail.com" };
function eventAccountAddress(compte) {
  const c = String(compte || "").toLowerCase();
  if (!c) return "";
  const addrs = Object.keys(ownAddresses());
  const known = (c === "gmail" || c === "outlook") ? addrs.find((a) => /@gmail\./.test(a)) : addrs.find((a) => a.indexOf(c) > -1);
  return known || EVENT_ADDRESSES[c] || "";
}
// Fenêtre de rédaction Gmail pré-remplie avec le brouillon proposé : rien n'est
// envoyé tant que Grégory ne clique pas lui-même sur « Envoyer ».
function eventComposeLink(ev) {
  const reply = eventReply(ev);
  if (!reply) return "";
  const num = eventPhone(ev);
  // SMS / iMessage : l'app Messages s'ouvre avec le texte ; WhatsApp : la conversation avec le texte.
  if (ev.source === "sms" || ev.source === "imessage") return num ? `sms:${num}${/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? "&" : "?"}body=${encodeURIComponent(reply)}` : "";
  if (ev.source === "whatsapp") return num ? `https://wa.me/${num.replace(/\D/g, "")}?text=${encodeURIComponent(reply)}` : "";
  if (ev.source && ev.source !== "mail") return "";
  const addr = eventAccountAddress(ev.compte);
  const to = (ev.expediteur && ev.expediteur.adresse) || "";
  const q = [addr ? "authuser=" + encodeURIComponent(addr) : "", "view=cm", to ? "to=" + encodeURIComponent(to) : "",
    "su=" + encodeURIComponent(/^re\s*:/i.test(ev.sujet || "") ? ev.sujet : "Re: " + (ev.sujet || "")), "body=" + encodeURIComponent(reply)].filter(Boolean).join("&");
  return "https://mail.google.com/mail/?" + q;
}
// Numéro de l'expéditeur d'un SMS / WhatsApp (adresse ou téléphone de l'événement), au format +33….
function eventPhone(ev) {
  const f = eventFrom(ev);
  const k = corrKey(f.telephone || f.adresse || "");
  return /^\+\d{8,15}$/.test(k) ? k : "";
}
const COMPOSE_LABELS = { sms: "Répondre dans Messages", imessage: "Répondre dans Messages", whatsapp: "Répondre dans WhatsApp" };
// Durées estimées : en minutes dans les données, « 1 h 30 » à l'écran.
function fmtEstim(min) {
  min = Math.round(Number(min) || 0);
  if (min <= 0) return "";
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}
// « 1h30 », « 1 h 30 », « 1:30 », « 90 », « 45 min », « 1,5 h » → minutes (null si vide).
function parseEstim(s) {
  s = String(s || "").trim().toLowerCase().replace(",", ".");
  if (!s) return null;
  let m = s.match(/^(\d+(?:\.\d+)?)\s*(?:h|:)\s*(\d{1,2})?\s*(?:min|m)?$/);
  if (m) return Math.round(parseFloat(m[1]) * 60 + (parseInt(m[2] || "0", 10) || 0));
  m = s.match(/^(\d+(?:\.\d+)?)\s*(min|m|mn)?$/);
  if (m) return Math.round(parseFloat(m[1]));
  return null;
}
// Lien vers le message d'origine, selon la source : recherche Gmail par
// Message-ID, espace Google Chat, post ou conversation Bluesky. WhatsApp n'a
// pas de lien fiable.
function eventLink(ev) {
  const ref = ev.reference_brute || {};
  if (ev.source === "mail") {
    if (!ev.external_id) return "";
    const id = String(ev.external_id).trim().replace(/^<|>$/g, "");
    const addr = eventAccountAddress(ev.compte);
    return `https://mail.google.com/mail/${addr ? "?authuser=" + encodeURIComponent(addr) : ""}#search/rfc822msgid:${encodeURIComponent(id).replace(/%40/g, "@")}`;
  }
  if (ev.source === "googlechat") {
    const space = String(ref.espace || "").replace(/^spaces\//, "");
    return space ? `https://mail.google.com/chat/u/0/#chat/space/${encodeURIComponent(space)}` : "";
  }
  if (ev.source === "bluesky") {
    if (ref.conversation) return `https://bsky.app/messages/${encodeURIComponent(String(ref.conversation))}`;
    const m = String(ref.uri || "").match(/\/app\.bsky\.feed\.post\/([^/?#]+)/);
    const handle = (ev.expediteur && ev.expediteur.adresse) || "";
    return m && handle ? `https://bsky.app/profile/${encodeURIComponent(handle)}/post/${encodeURIComponent(m[1])}` : "";
  }
  return "";
}
// Accents cassés venant du Mac mini (« relev茅s 脿 fournir ») : le texte UTF-8 a été
// relu comme du GBK en amont. On refait le chemin inverse à l'affichage, seulement
// si le résultat est de l'UTF-8 valide ; sinon le texte reste tel quel.
let gbkMap = null;
function gbkTable() {
  if (gbkMap) return gbkMap;
  gbkMap = new Map();
  try {
    const dec = new TextDecoder("gbk");
    for (let a = 0x81; a <= 0xfe; a++) {
      const buf = new Uint8Array(3 * 191); let n = 0;
      for (let b = 0x40; b <= 0xfe; b++) { if (b === 0x7f) continue; buf[n++] = a; buf[n++] = b; buf[n++] = 0x0a; }
      const parts = dec.decode(buf.subarray(0, n)).split("\n");
      let i = 0;
      for (let b = 0x40; b <= 0xfe; b++) { if (b === 0x7f) continue; const ch = parts[i++]; if (ch && ch.length === 1 && ch !== "�") gbkMap.set(ch, [a, b]); }
    }
  } catch (e) { gbkMap = new Map(); }
  return gbkMap;
}
const MOJIBAKE_RE = /[一-鿿㐀-䶿　-〿＀-￯]/;
function fixMojibake(s) {
  s = String(s == null ? "" : s);
  if (!MOJIBAKE_RE.test(s) || typeof TextDecoder === "undefined") return s;
  const map = gbkTable(); if (!map.size) return s;
  const bytes = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else { const p = map.get(ch); if (!p) return s; bytes.push(p[0], p[1]); }
  }
  try { return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes)); } catch (e) { return s; }
}
function repairEvents(store) {
  (store && store.evenements || []).forEach((e) => {
    if (!e) return;
    e.sujet = fixMojibake(e.sujet); e.resume = fixMojibake(e.resume);
    if (e.expediteur) e.expediteur.nom = fixMojibake(e.expediteur.nom);
    const p = e.proposition;
    if (p) {
      if (p.reponse) p.reponse = fixMojibake(p.reponse);
      if (p.tache && p.tache.titre) p.tache.titre = fixMojibake(p.tache.titre);
      if (Array.isArray(p.processus)) p.processus.forEach((s) => { if (s && s.etape) s.etape = fixMojibake(s.etape); });
      if (Array.isArray(p.contexte)) p.contexte.forEach((x) => { if (!x) return; if (x.titre) x.titre = fixMojibake(x.titre); if (x.extrait) x.extrait = fixMojibake(x.extrait); });
    }
  });
  return store;
}
async function loadEvenements() {
  if (!eventsReady() || eventLoading) return;
  eventLoadedAt = Date.now(); eventLoading = true;
  if (eventVisible()) render();
  try {
    const d = await DriveSync.readEvenements(eventStore && eventStore._modifiedTime);   // v155 : pas de téléchargement si le fichier n'a pas changé
    if (d && d._unchanged) eventError = "";
    else if (d) { repairEvents(d); applyEventDecisions(d); eventStore = d; eventError = ""; } else eventError = "absent";
  } catch (e) { eventError = e.message || "erreur"; }
  eventLoading = false;
  updateAppBadge();
  if (eventVisible()) render(); else renderNav();
}
// Changement de statut. L'app n'écrit jamais une liste d'événements construite
// à partir d'une lecture ancienne : elle garde seulement ses DÉCISIONS
// (id → statut), relit le fichier juste avant d'écrire, les applique par id,
// vérifie que personne n'a écrit entre la lecture et l'écriture, puis écrit.
// Les décisions faites coup sur coup partent groupées dans une seule écriture.
const eventDecisions = {};     // id → { statut, traiteLe }, en attente d'écriture
const EVENT_WRITE_TRIES = 4;
function applyEventDecisions(store) {
  (store && store.evenements || []).forEach((e) => {
    const d = e && eventDecisions[e.id];
    if (d) { e.statut = d.statut; e.traiteLe = d.traiteLe; }
  });
}
let eventWriteChain = Promise.resolve();
function setEventStatut(id, statut) { return setEventStatuts([id], statut); }
// Même chose pour plusieurs événements d'un coup : une seule écriture.
function setEventStatuts(ids, statut) {
  const when = statut === "nouveau" ? null : new Date().toISOString();
  const all = eventsAll();
  ids.forEach((id) => {
    eventDecisions[id] = { statut, traiteLe: when };
    const local = all.find((e) => e.id === id);
    if (local) { local.statut = statut; local.traiteLe = when; }
  });
  updateAppBadge();
  render();
  if (!eventsReady()) return Promise.resolve(false);
  eventWriteChain = eventWriteChain.then(flushEventDecisions);
  return eventWriteChain;
}
// Clé d'expéditeur : adresse si elle existe, sinon le nom (SMS, WhatsApp…).
const eventSenderKey = (ev) => { const f = eventFrom(ev); return String(f.adresse || f.nom || "").toLowerCase().trim(); };
// Tous les événements encore « nouveaux » du même expéditeur.
function eventsFromSameSender(ev) {
  const k = eventSenderKey(ev);
  return k ? eventsAll().filter((e) => eventStatut(e) === "nouveau" && eventSenderKey(e) === k) : [];
}
// Une source qui a échappé au filtre du Mac mini (newsletters, confirmations
// d'abonnement…) : on ignore d'un geste tout ce qui vient de cet expéditeur.
function ignoreSender(ev) {
  const list = eventsFromSameSender(ev);
  if (!list.length) return Promise.resolve(false);
  return setEventStatuts(list.map((e) => e.id), "ignore");
}
async function flushEventDecisions() {
  const ids = Object.keys(eventDecisions);
  if (!ids.length) return true;
  try {
    for (let attempt = 0; attempt < EVENT_WRITE_TRIES; attempt++) {
      const fresh = await DriveSync.readEvenements();
      if (!fresh || !fresh._fileId) throw new Error("fichier introuvable");
      // Le fichier a-t-il bougé pendant qu'on le lisait ? Si oui, on recommence
      // avec la version la plus récente plutôt que d'écraser un ajout du relais.
      if (DriveSync.fileModifiedTime && fresh._modifiedTime) {
        const now = await DriveSync.fileModifiedTime(fresh._fileId);
        if (now && now !== fresh._modifiedTime) continue;
      }
      const applied = Object.assign({}, eventDecisions);
      applyEventDecisions(fresh);
      fresh.updatedAt = Date.now();
      const out = Object.assign({}, fresh); delete out._fileId; delete out._modifiedTime;
      await DriveSync.writeEvenements(fresh._fileId, out);
      // Décisions écrites : on ne garde que celles arrivées pendant l'écriture.
      Object.keys(applied).forEach((k) => { if (eventDecisions[k] === applied[k]) delete eventDecisions[k]; });
      repairEvents(fresh); eventStore = fresh; eventLoadedAt = Date.now();
      if (eventVisible()) render(); else renderNav();
      return true;
    }
    throw new Error("le fichier change sans arrêt");
  } catch (e) { toast("Statut non enregistré (nouvel essai à la prochaine action) : " + (e.message || e)); return false; }
}
// ---- « Traité » : marquer lu et classer dans la boîte d'origine (v163) ----
// L'app n'a qu'un accès en lecture seule aux boîtes : elle n'y touche jamais
// elle-même. Elle note la décision dans evClassement (synchronisé dans le fichier
// de données), et c'est le script « mails » du compte concerné (Gmail : marquer lu,
// étiquette, archivage) ou le Mac mini (Outlook, SMS / iMessage, WhatsApp) qui
// l'applique, puis confirme dans son fichier d'analyse (classements[id]).
const EV_CLASSEMENT_JOURS = 30;    // une décision non confirmée est oubliée après ce délai
const eventBoite = (ev) => (ev.source === "mail" ? String(eventAccountAddress(ev.compte) || "").toLowerCase() : "");
const classementOf = (id) => (state.evClassement || {})[id] || null;
// Confirmation renvoyée par le script mails (fichier d'analyse de la boîte) ou par le
// Mac mini (fichier assistant) : { le, ok, erreur }.
function classementDone(id) {
  for (const k of Object.keys(mailStore)) { const d = mailStore[k]; if (d && d.classements && d.classements[id]) return d.classements[id]; }
  if (assistantStore && assistantStore.classements && assistantStore.classements[id]) return assistantStore.classements[id];
  return null;
}
function recordClassement(ev, opts) {
  if (!ev || !ev.id) return;
  const o = opts || {};
  state.evClassement = state.evClassement || {};
  const d = { at: new Date().toISOString(), source: ev.source || "mail", compte: ev.compte || "", boite: eventBoite(ev), externalId: String(ev.external_id || ""), expediteur: eventSenderKey(ev), sujet: ev.sujet || "", recuLe: ev.recu_le || "", lu: true };
  if (o.supprimer) d.supprimer = true;                 // mail seulement : mise à la corbeille (récupérable 30 jours)
  else if (o.dossier) { d.dossier = o.dossier; d.archiver = o.archiver !== false; }
  state.evClassement[ev.id] = d;
  if (o.dossier) {
    const k = eventSenderKey(ev);
    state.evLearn = state.evLearn || {};
    if (k) { state.evLearn.senderDossier = state.evLearn.senderDossier || {}; state.evLearn.senderDossier[k] = o.dossier; }
    const rec = state.evLearn.dossiersRecents = state.evLearn.dossiersRecents || {};
    const list = (rec[d.boite || "*"] = rec[d.boite || "*"] || []).filter((x) => x !== o.dossier); list.unshift(o.dossier); rec[d.boite || "*"] = list.slice(0, 12);
  }
  save();
}
// Oubli des décisions anciennes (confirmées ou non) pour que le fichier reste léger.
function pruneClassements() {
  const c = state.evClassement || {}; let changed = false;
  const limit = Date.now() - EV_CLASSEMENT_JOURS * 86400000;
  Object.keys(c).forEach((id) => { const t = new Date(c[id] && c[id].at || 0).getTime(); if (!t || t < limit) { delete c[id]; changed = true; } });
  if (changed) save();
}
// Dossiers proposés pour un mail : étiquettes de la boîte (exportées par le script
// mails), dossiers déjà utilisés, et celui choisi la dernière fois pour cet expéditeur.
function mailFoldersFor(ev) {
  const boite = eventBoite(ev), learn = state.evLearn || {};
  const out = [], seen = {};
  const add = (n) => { const v = String(n || "").trim(); if (v && !seen[v.toLowerCase()]) { seen[v.toLowerCase()] = 1; out.push(v); } };
  const k = eventSenderKey(ev); if (k && learn.senderDossier && learn.senderDossier[k]) add(learn.senderDossier[k]);
  ((learn.dossiersRecents || {})[boite || "*"] || []).forEach(add);
  Object.keys(mailStore).forEach((key) => { const d = mailStore[key]; if (d && String(d.mailbox || "").toLowerCase() === boite) (d.etiquettes || []).forEach(add); });
  (((assistantStore && assistantStore.dossiersMail) || {})[ev.compte] || []).forEach(add);   // dossiers envoyés par le Mac mini (relais v25)
  if (!boite) ((learn.dossiersRecents || {})["*"] || []).forEach(add);
  return out;
}
// Traité : SMS / iMessage / WhatsApp → marqué lu dans l'app d'origine ; mail → marqué
// lu et dialogue de classement. Plusieurs mails d'un coup : un seul dossier pour tous.
function markTraite(ids) {
  const all = eventsAll(), evs = ids.map((id) => all.find((e) => e.id === id)).filter(Boolean);
  const mails = evs.filter((e) => e.source === "mail"), autres = evs.filter((e) => e.source !== "mail");
  autres.forEach((e) => recordClassement(e, {}));
  if (!mails.length) return setEventStatuts(ids, "traite");
  // Étiquettes de la boîte : lues dans les fichiers d'analyse (chargés au démarrage ; sinon maintenant).
  const ready = Object.keys(mailStore).some((k) => mailStore[k]) || mailLoading || !(window.DriveSync && DriveSync.isConnected()) ? Promise.resolve() : loadMails().catch(() => {});
  return ready.then(() => openClasserDialog(mails, () => setEventStatuts(ids, "traite")));
}
const CL_CHIPS_MAX = 12;   // puces affichées sans filtre (dossiers appris et récents d'abord)
// Supprimer un mail : confirmation, décision « traité » avec supprimer: true ; le script mails du compte
// met le message à la corbeille (récupérable 30 jours, jamais de suppression définitive).
function trashMail(id) {
  const ev = eventsAll().find((e) => e.id === id); if (!ev || ev.source !== "mail") return Promise.resolve(false);
  const who = eventSenderName(ev) || eventSenderKey(ev) || "?";
  if (!confirm(`Mettre à la corbeille le mail de ${who}${ev.sujet ? " « " + ev.sujet + " »" : ""} ?
Il restera récupérable 30 jours dans la corbeille de la boîte ${eventBoite(ev) || ""}.`)) return Promise.resolve(false);
  recordClassement(ev, { supprimer: true });
  toast("Mail mis à la corbeille au prochain passage du script mails ✓");
  return setEventStatuts([id], "traite");
}
function openClasserDialog(mails, done) {
  const ev = mails[0], boite = eventBoite(ev), folders = mailFoldersFor(ev);
  const k = eventSenderKey(ev), learned = k && (state.evLearn || {}).senderDossier && state.evLearn.senderDossier[k] || "";
  const who = mails.length > 1 ? `${mails.length} mails` : `${esc(eventSenderName(ev) || eventSenderKey(ev) || "?")}${ev.sujet ? " · « " + esc(ev.sujet) + " »" : ""}`;
  showModal(`<div class="modal-head"><strong class="grow">Marquer lu et classer</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <div class="muted" style="font-size:13px;line-height:1.45;margin-bottom:10px">${who}${boite ? ` · boîte ${esc(boite)}` : ""}<br>Le message sera marqué comme lu dans la boîte, et rangé dans le dossier choisi (une étiquette Gmail, créée si elle n'existe pas).</div>
    <label class="field"><span>Dossier</span><input data-cl-dossier value="${esc(learned)}" placeholder="${folders.length ? "Tape pour filtrer les " + folders.length + " dossiers, ou un nouveau nom" : "Nom du dossier (ex. Clients / Icarus)"}" autocomplete="off"/></label>
    <div class="chip-row cl-chips" style="margin:8px 0 4px"></div>
    <label class="inline-check" style="margin-top:10px"><input type="checkbox" data-cl-archiver checked/> Retirer de la boîte de réception (archiver)</label>
    <div class="inline" style="justify-content:flex-end;gap:8px;margin-top:14px;flex-wrap:wrap"><button class="btn ghost" data-cl-lu>Marquer lu seulement</button><button class="btn" data-cl-ok>Classer</button></div>`);
  const inp = document.querySelector("[data-cl-dossier]"), arch = document.querySelector("[data-cl-archiver]"), row = document.querySelector(".cl-chips");
  // Puces : sans filtre, les premiers dossiers (appris, récents, puis étiquettes) ; avec filtre, ceux qui
  // contiennent le texte tapé (sans tenir compte des accents ni de la casse), au plus CL_CHIPS_MAX.
  const drawChips = () => {
    const cur = inp.value.trim(), q = folders.indexOf(cur) > -1 ? "" : noAccents(cur);   // dossier exact (présélectionné) : liste entière
    const list = q ? folders.filter((f) => noAccents(f).indexOf(q) > -1) : folders;
    const shown = list.slice(0, CL_CHIPS_MAX), more = list.length - shown.length;
    row.innerHTML = shown.map((f) => `<button class="chip${f === cur ? " active" : ""}" data-cl-chip="${esc(f)}" type="button">${esc(f)}</button>`).join("")
      + (more > 0 ? `<span class="muted" style="font-size:12px;align-self:center">+${more} autre${more > 1 ? "s" : ""} : continue à taper</span>` : "")
      + (!folders.length ? `<span class="muted" style="font-size:12px">Les étiquettes de cette boîte apparaîtront ici dès le prochain passage du script mails.</span>` : "")
      + (q && !list.length ? `<span class="muted" style="font-size:12px">Nouveau dossier « ${esc(cur)} » : il sera créé.</span>` : "");
    row.querySelectorAll("[data-cl-chip]").forEach((b) => b.onclick = () => { inp.value = b.dataset.clChip; drawChips(); inp.focus(); });
  };
  drawChips();
  document.querySelector("[data-modal-close]").onclick = closeModal;
  inp.oninput = drawChips;
  const finish = (dossier) => {
    mails.forEach((m) => recordClassement(m, dossier ? { dossier, archiver: arch.checked } : {}));
    closeModal(); done();
    toast(dossier ? `Classé dans « ${dossier} » : appliqué dans la boîte au prochain passage ✓` : "Marqué lu dans la boîte au prochain passage ✓");
  };
  document.querySelector("[data-cl-ok]").onclick = () => { const v = inp.value.trim(); if (!v) { inp.focus(); toast("Indique un dossier, ou « Marquer lu seulement »"); return; } finish(v); };
  document.querySelector("[data-cl-lu]").onclick = () => finish("");
  inp.onkeydown = (e) => { if (e.key === "Enter") document.querySelector("[data-cl-ok]").click(); };
  inp.focus(); if (learned) inp.select();
}
// Libellé de l'état du classement, sous « Traité le … ».
function classementLabel(ev) {
  const c = classementOf(ev.id); if (!c) return "";
  const done = classementDone(ev.id);
  const quoi = c.supprimer ? "corbeille" : c.dossier ? `→ ${c.dossier}` : (ev.source === "mail" ? "lu" : "lu dans " + (ev.source === "whatsapp" ? "WhatsApp" : "Messages"));
  if (done) return ` · ${quoi}${done.ok === false ? ` (échec : ${done.erreur || "?"})` : " ✓"}`;
  return ` · ${quoi} <span title="Sera appliqué dans la boîte par le script mails ou le Mac mini">⏳</span>`;
}
// Échéance proposée d'après l'urgence : immédiat / aujourd'hui → ce jour,
// cette semaine → J+3, quand possible → J+7.
function eventDueDate(ev) {
  const u = eventUrgence(ev), d = new Date();
  if (u === 3) d.setDate(d.getDate() + 3); else if (u === 4) d.setDate(d.getDate() + 7);
  return localISO(d);
}
// Titre d'un événement : le sujet ; pour un SMS / WhatsApp dont le sujet est le texte entier, ses
// premiers mots (le texte complet est affiché dessous et sur la page du message).
function eventTitle(ev) {
  const t = String(ev.sujet || ev.resume || "Événement").replace(/\s+/g, " ").trim();
  if (ev.source === "mail" || t.length <= 90) return t;
  const cut = t.slice(0, 90); const i = cut.lastIndexOf(" ");
  return (i > 40 ? cut.slice(0, i) : cut) + "…";
}
const eventSnippet = (ev) => {
  // Extrait du texte sous le titre, seulement s'il apporte plus que le titre.
  const body = String(ev.contenu || "").replace(/\s+/g, " ").trim(), sujet = String(ev.sujet || "").replace(/\s+/g, " ").trim();
  if (!body || body === sujet || (sujet.length <= 90 && body.startsWith(sujet) && body.length - sujet.length < 20)) return "";
  return body.slice(0, 220) + (body.length > 220 ? "…" : "");
};
// Pastille de canal : icône et couleur selon la source et le compte (WhatsApp vert, SMS/iMessage bulle
// Messages, mail Choice Finance vert, Icarus bleu, Majandco violet, autre gris).
function channelOf(ev) {
  const src = ev.source || "", acc = ev.compte || "";
  if (src === "whatsapp") return { cls: "ch-whatsapp", ic: "whatsapp", label: "WhatsApp" };
  if (src === "sms") return { cls: "ch-sms", ic: "message", label: "SMS" };
  if (src === "imessage") return { cls: "ch-imessage", ic: "message", label: "iMessage" };
  if (src === "mail") {
    if (acc === "choicefinance") return { cls: "ch-choice", ic: "mail", label: "Mail · Choice Finance" };
    if (acc === "icarus") return { cls: "ch-icarus", ic: "mail", label: "Mail · Icarus Swarms" };
    if (acc === "majandco") return { cls: "ch-majandco", ic: "mail", label: "Mail · Majandco" };
    return { cls: "ch-mail", ic: "mail", label: "Mail" + (EVENT_COMPTES[acc] ? " · " + EVENT_COMPTES[acc] : "") };
  }
  return { cls: "ch-autre", ic: EVENT_SOURCE_ICONS[src] || "message", label: EVENT_SOURCES[src] || src || "Autre" };
}
// Nom à afficher pour l'expéditeur : celui de l'événement, sinon le contact de l'app qui porte ce numéro ou cette adresse.
function eventSenderName(ev) {
  const f = eventFrom(ev), nom = String(f.nom || "").trim(), adr = String(f.adresse || "").trim();
  const isNum = (v) => /^\+?[\d\s().-]{6,}$/.test(v);
  if (nom && !isNum(nom) && nom !== adr) return nom;
  const k = corrKey(adr || nom);
  const c = k ? state.contacts.find((x) => corrKey(x.phone) === k || corrKey(x.email) === k) : null;
  return c ? contactName(c) : (nom || adr);
}
const channelBadge = (ev) => { const c = channelOf(ev); return `<span class="ch ${c.cls}" title="${esc(c.label)}">${icon(c.ic)}</span>`; };
const eventFrom = (ev) => ev.expediteur || {};
// ---- Correspondance archivée (dossier Drive « Correspondances », un .md par interlocuteur) ----
// L'index est livré par le script mails de la boîte principale ; les clés sont des adresses
// ou des téléphones au format +33…. Un contact de l'app relie son téléphone à son adresse.
function corrKey(v) {
  v = String(v || "").trim().toLowerCase();
  if (!v) return "";
  if (v.indexOf("@") > -1) return v;
  let d = v.replace(/[^\d+]/g, "");
  if (/^0\d{9}$/.test(d)) d = "+33" + d.slice(1);
  if (/^33\d{9}$/.test(d)) d = "+" + d;
  return d || v;
}
function corrIndex() { const m = mailStore.main; return (m && m.correspondances) || null; }
// Fiche d'archive pour une adresse / un téléphone / un contact : { nom, url, n, dernier } ou null.
function correspondanceOf(keys) {
  const idx = corrIndex(); if (!idx) return null;
  const list = (Array.isArray(keys) ? keys : [keys]).map(corrKey).filter(Boolean);
  const cands = {};
  list.forEach((k) => {
    if (idx[k]) cands[k] = idx[k];
    // par le contact de l'app : téléphone → adresse, adresse → téléphone
    const c = state.contacts.find((x) => corrKey(x.email) === k || corrKey(x.phone) === k);
    if (c) [corrKey(c.email), corrKey(c.phone)].forEach((alt) => { if (alt && idx[alt]) cands[alt] = idx[alt]; });
  });
  // Le même interlocuteur peut avoir deux fiches (numéro, adresse) : on montre la plus récente.
  const all = Object.values(cands); if (!all.length) return null;
  return all.sort((a, b) => String(b.dernier || "").localeCompare(String(a.dernier || "")))[0];
}
function correspondanceLink(keys, small) {
  const r = correspondanceOf(keys); if (!r || !r.url) return "";
  const t = `${r.n || 0} message${r.n > 1 ? "s" : ""} archivé${r.n > 1 ? "s" : ""}${r.dernier ? " · dernier le " + fmtDate(String(r.dernier).slice(0, 10)) : ""}`;
  return `<a class="btn ghost ${small ? "small" : ""}" href="${esc(r.url)}" target="_blank" rel="noopener" title="Ouvrir le fichier de correspondance sur le Drive">${icon("folder")} Correspondance <span class="muted">(${esc(t)})</span></a>`;
}
// Crée une action (document ou réponse à obtenir) préremplie depuis l'événement.
function eventToAction(ev) {
  const from = eventFrom(ev), adresse = String(from.adresse || "").toLowerCase();
  const ct = adresse ? state.contacts.find((c) => String(c.email || "").toLowerCase() === adresse) : null;
  const x = { id: uid(), title: eventTitle(ev), projectName: "", missionId: null, request: ev.resume || "", contactId: ct ? ct.id : null,
    recipientName: from.nom || (ct ? contactName(ct) : ""), recipientEmail: from.adresse || "", dueDate: eventDueDate(ev),
    reminderDaily: false, closed: false, closedAt: null, createdAt: Date.now(), eventId: ev.id, sourceLink: eventLink(ev) };
  state.actions.push(x); save();
  return x;
}
// Crée une tâche préremplie depuis l'événement (origine « mail » si c'en est un).
function eventToTask(ev) {
  const link = eventLink(ev);
  const t = { id: uid(), title: eventTitle(ev), status: "aFaire", missionId: null, section: "", assignee: "", progress: 0,
    origin: ev.source === "mail" ? "mail" : "manuel", mailLink: link, mailSubject: ev.sujet || "", notes: ev.resume || "",
    dueDate: eventDueDate(ev), createdAt: Date.now(), eventId: ev.id };
  state.tasks.push(t); save();
  return t;
}
// Tâche proposée par l'assistant sur un événement : titre, échéance, estimation.
// Étapes du processus proposé (action complexe) : liste ordonnée, ou [] sinon.
function eventSteps(ev) {
  const p = ev.proposition;
  return p && Array.isArray(p.processus) ? p.processus.filter((s) => s && s.etape) : [];
}
// Étapes cochées par Grégory (synchronisées entre appareils) : { idÉvénement: [indices] }.
const stepsDone = (evId) => ((state.evSteps || {})[evId] || []);
function toggleStep(evId, i) {
  state.evSteps = state.evSteps || {};
  const cur = stepsDone(evId).slice();
  const k = cur.indexOf(i);
  if (k > -1) cur.splice(k, 1); else cur.push(i);
  state.evSteps[evId] = cur.sort((a, b) => a - b);
  save();
}
// ---- Réponse modifiée par Grégory : mémorisée par événement, synchronisée entre appareils, et exportée
//      au Mac mini (relais) pour qu'il apprenne de la correction. ----
const evEditOf = (id) => ((state.evEdits || {})[id] || null);
const isFallbackReply = (p) => /repli/i.test((p && p.genereePar) || "");
// Réponse affichée : la version retouchée par Grégory, sauf si elle portait sur un repli et qu'Opus a
// depuis réécrit la réponse (genereeLe plus récent, plus de « repli ») : la nouvelle version l'emporte.
function eventReply(ev) {
  const e = evEditOf(ev.id), p = ev.proposition || {};
  if (e && e.reponse != null) {
    if (/repli/i.test(e.genereePar || "") && !isFallbackReply(p) && p.genereeLe && e.at && p.genereeLe > e.at) return p.reponse || "";
    return e.reponse;
  }
  return p.reponse || "";
}
function saveEventReply(ev, text) {
  state.evEdits = state.evEdits || {};
  const p = ev.proposition || {};
  if (String(text || "").trim() === String(p.reponse || "").trim()) delete state.evEdits[ev.id];
  else state.evEdits[ev.id] = { reponse: text, original: p.reponse || "", genereePar: p.genereePar || "", at: new Date().toISOString(), sujet: ev.sujet || "", expediteur: eventSenderKey(ev), source: ev.source || "", compte: ev.compte || "" };
  const g = String(text || "").trim() ? guessMissionFor(ev) : null;
  if (g && g.id) journalLog(g.id, "message", `Réponse préparée à ${eventSenderName(ev) || "?"}${ev.sujet ? " · " + ev.sujet : ""}`, { kind: "event", id: ev.id });
  save();
}
// ---- Réponse à la demande : « ✨ Proposer une réponse » enregistre une demande (synchronisée, exportée
//      par le relais) ; le Mac mini la sert avec Opus 5.5 et renvoie la proposition dans le fichier
//      d'événements. Tant qu'elle n'est pas arrivée, l'app relit le fichier toutes les 30 s. ----
const EV_REQUEST_MAX_MS = 20 * 60000;   // au-delà, la demande est considérée perdue (bouton de nouveau actif)
function evRequestOf(ev) {
  const r = (state.evRequests || {})[ev.id]; if (!r) return null;
  const p = ev.proposition || {};
  // servie : une proposition plus récente que la demande est arrivée
  if (p.genereeLe && p.genereeLe > r.at) { delete state.evRequests[ev.id]; storeState(); return null; }
  if (Date.now() - new Date(r.at).getTime() > EV_REQUEST_MAX_MS) return Object.assign({ expired: true }, r);
  return r;
}
function requestReply(ev, note) {
  state.evRequests = state.evRequests || {};
  const at = new Date().toISOString();
  state.evRequests[ev.id] = { type: "reponse", mode: "detaillee", modele: "claude-opus-5-5-extra", at, note: String(note || "").trim(), expediteur: eventSenderKey(ev), source: ev.source || "", sujet: ev.sujet || "", urgence: eventUrgence(ev) };
  state.evRequested = state.evRequested || {}; state.evRequested[ev.id] = at;   // trace durable : la proposition s'affichera
  save(); scheduleRequestPoll(); render();
  toast("Demande envoyée : Opus 5.5 Extra prépare une réponse détaillée, elle apparaîtra ici dans quelques minutes");
}
// Une proposition ne s'affiche que si Grégory l'a demandée (ou si le Mac mini la marque « surDemande »).
function proposalWanted(ev) { const p = ev.proposition || {}; const at = (state.evRequested || {})[ev.id]; return !!(p.surDemande || (at && p.genereeLe && p.genereeLe >= at)); }
let evRequestTimer = null;
function pendingRequests() { return Object.keys(state.evRequests || {}).filter((id) => { const r = state.evRequests[id]; return r && Date.now() - new Date(r.at).getTime() < EV_REQUEST_MAX_MS; }); }
function scheduleRequestPoll() {
  if (evRequestTimer) return;
  evRequestTimer = setInterval(() => {
    if (!pendingRequests().length) { clearInterval(evRequestTimer); evRequestTimer = null; return; }
    if (document.visibilityState === "hidden") return;
    if (eventsReady() && !eventLoading) { eventLoadedAt = 0; loadEvenements(); }
  }, 30000);
}
function openReplyRequestDialog(ev) {
  const has = proposalWanted(ev) && !!eventReply(ev);
  showModal(`<div class="modal-head"><strong class="grow">${has ? "Nouvelle réponse détaillée" : "Réponse détaillée basée sur les communications précédentes"}</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <div class="muted" style="font-size:13px;margin-bottom:10px">Claude Opus 5.5 Extra relit toutes les communications précédentes avec ${esc(eventSenderName(ev) || "cet interlocuteur")}, ton ton habituel, les lieux, les dates et ton agenda, puis rédige. Compte quelques minutes.</div>
    <label class="field"><span>Précision pour l'assistant (facultatif)</span><textarea data-rq-note rows="3" placeholder="Ex. : réponse courte, je décline poliment · propose un créneau la semaine prochaine · en anglais"></textarea></label>
    <div class="inline" style="margin-top:10px"><span class="grow"></span><button class="btn" data-rq-send>✨ Demander</button></div>`);
  document.querySelector("[data-modal-close]").onclick = closeModal;
  const ta = document.querySelector("[data-rq-note]"); ta.focus();
  document.querySelector("[data-rq-send]").onclick = () => { const note = ta.value; closeModal(); requestReply(ev, note); };
}
// Bouton et état de la demande, pour la ligne et la page du message.
function replyRequestHtml(ev, compact) {
  const r = evRequestOf(ev), has = proposalWanted(ev) && !!eventReply(ev);
  if (r && !r.expired) {
    const min = Math.max(0, Math.round((Date.now() - new Date(r.at).getTime()) / 60000));
    return `<span class="pm-tag rq-pending" title="Le Mac mini prépare la réponse détaillée avec Claude Opus 5.5 Extra">⏳ Réponse détaillée en préparation${min ? ` · demandée il y a ${min} min` : ""}</span>`;
  }
  return `<button class="btn ${has || compact ? "ghost" : "secondary"} small" data-ev-request="${ev.id}" title="${has ? "Demander une nouvelle réponse détaillée, avec une précision si besoin" : "Claude Opus 5.5 Extra rédige une réponse détaillée à partir de toutes les communications précédentes, du ton, des lieux et des dates"}">${has ? "↻ Nouvelle réponse détaillée" : "✨ Réponse détaillée basée sur les communications précédentes"}</button>`;
}
let evEditing = null;      // événement dont la réponse est en cours de modification
const evDraft = {};        // texte en cours de frappe (survit aux rafraîchissements de l'écran)
// Étapes saisies dans la boîte « Créer la tâche » : une par ligne, « | 30 » ou « (30 min) » pour la durée.
function parseStepsText(txt) {
  return String(txt || "").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    let min = 0;
    l = l.replace(/^\d+[.)]\s*/, "");
    const m1 = l.match(/\|\s*(\d+)\s*(min)?\s*$/i); if (m1) { min = Number(m1[1]); l = l.slice(0, m1.index).trim(); }
    const m2 = !m1 && l.match(/\((\d+)\s*min\)\s*$/i); if (m2) { min = Number(m2[1]); l = l.slice(0, m2.index).trim(); }
    return { etape: l, estimationMin: min || 0 };
  }).filter((s) => s.etape);
}
// Projet le plus probable pour un événement : d'abord ce que j'ai choisi la dernière fois pour cet
// expéditeur (appris), sinon les mots du titre du projet retrouvés dans le sujet, le résumé, le nom
// ou le domaine de l'expéditeur.
function guessMissionFor(ev) {
  const k = eventSenderKey(ev), learn = state.evLearn || {};
  if (k && learn.senderMission && learn.senderMission[k] && findMission(learn.senderMission[k])) return { id: learn.senderMission[k], learned: true };
  // Projet suggéré par l'assistant dans la proposition (identifiant ou titre exact).
  const p = ev.proposition || {}, pid = p.projetId || p.projet;
  if (pid) { const m = findMission(pid) || state.missions.find((x) => x.title === pid); if (m && m.statusCode !== "terminee") return { id: m.id, assistant: true }; }
  const from = eventFrom(ev), domain = String(from.adresse || "").split("@")[1] || "";
  const dom = noAccents(domain.split(".")[0]).replace(/[^a-z0-9]/g, "");
  const hay = noAccents([ev.sujet, ev.resume, from.nom, dom].join(" "));
  let best = null, bestScore = 0;
  sortedMissions().filter((m) => m.statusCode !== "terminee").forEach((m) => {
    const title = noAccents(m.title || "");
    const words = title.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
    let score = 0; words.forEach((w) => { if (hay.indexOf(w) > -1) score += w.length; });
    if (dom.length >= 4 && title.replace(/[^a-z0-9]/g, "").indexOf(dom) > -1) score += 10;
    if (score > bestScore) { bestScore = score; best = m.id; }
  });
  return bestScore >= 4 ? { id: best, learned: false } : null;
}
// Boîte « Créer la tâche » : intitulé, projet, échéance, temps alloué, étapes ; une tâche ou une par étape.
function openTaskDialog(ev, mode) {
  const p = (ev.proposition && ev.proposition.tache) || {}, steps = eventSteps(ev);
  const proposed = mode !== "simple";
  const title = proposed && p.titre ? p.titre : eventTitle(ev);
  const due = proposed && p.echeance ? String(p.echeance).slice(0, 10) : eventDueDate(ev);
  const stepsTotal = steps.reduce((a, x) => a + (Number(x.estimationMin) || 0), 0);
  const est = proposed && p.estimationMin ? Math.round(Number(p.estimationMin)) : (stepsTotal || 0);
  const guess = guessMissionFor(ev);
  const opts = ['<option value="">Aucun projet</option>'].concat(sortedMissions().filter((m) => m.statusCode !== "terminee").map((m) => `<option value="${m.id}" ${guess && m.id === guess.id ? "selected" : ""}>${esc(m.title || "Sans titre")}</option>`)).join("");
  const stepsTxt = steps.map((x) => `${x.etape}${x.estimationMin ? ` | ${Math.round(x.estimationMin)}` : ""}`).join("\n");
  showModal(`<div class="modal-head"><strong class="grow">Créer la tâche</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <label class="field"><span>Intitulé</span><input data-td-title value="${esc(title)}"/></label>
    <label class="field"><span>Projet</span><select data-td-mission>${opts}</select></label>
    <div class="muted" style="font-size:12px;margin:-4px 0 8px">${guess ? (guess.learned ? "Projet repris de ton dernier choix pour cet expéditeur." : guess.assistant ? "Projet proposé par l'assistant." : "Projet proposé d'après le sujet et l'expéditeur.") : "Aucun projet reconnu : choisis-le, l'app s'en souviendra pour cet expéditeur."}</div>
    <div class="inline" style="gap:10px;align-items:flex-start"><label class="field grow"><span>Échéance</span><input type="date" data-td-due value="${esc(due)}"/></label><label class="field grow"><span>Temps alloué (minutes)</span><input type="number" min="0" step="5" data-td-est value="${est || ""}"/></label></div>
    <label class="field"><span>Étapes (une par ligne, « | 30 » pour la durée en minutes)</span><textarea data-td-steps rows="${Math.min(8, Math.max(3, steps.length + 1))}">${esc(stepsTxt)}</textarea></label>
    <label class="inline-check"><input type="checkbox" data-td-per-step ${mode === "steps" ? "checked" : ""}/> <span>Une tâche par étape, chacune avec sa durée</span></label>
    <div class="inline" style="margin-top:12px"><span class="muted grow" style="font-size:12px">Le message sera marqué « Traité ».</span><button class="btn" data-td-create>Créer</button></div>`);
  const q = (sel) => document.querySelector(sel);
  q("[data-modal-close]").onclick = closeModal;
  q("[data-td-title]").focus();
  q("[data-td-create]").onclick = () => {
    const f = { title: q("[data-td-title]").value.trim(), missionId: q("[data-td-mission]").value || null, due: q("[data-td-due]").value || "", est: Math.max(0, Math.round(Number(q("[data-td-est]").value) || 0)), steps: q("[data-td-steps]").value, perStep: q("[data-td-per-step]").checked };
    if (!f.title) { alert("Donne un intitulé à la tâche."); return; }
    const made = createTasksFromDialog(ev, f, p);
    recordClassement(ev, {}); setEventStatut(ev.id, "traite"); closeModal();
    const m = findMission(f.missionId);
    toast(`${made.length} tâche${made.length > 1 ? "s" : ""} créée${made.length > 1 ? "s" : ""}${m ? ` dans « ${m.title} »` : ""}${f.due ? " · " + fmtDate(f.due) : ""} ✓`);
    render();
  };
}
function createTasksFromDialog(ev, f, p) {
  p = p || {};
  const steps = parseStepsText(f.steps);
  const base = () => { const t = eventToTask(ev); t.missionId = f.missionId || null; t.dueDate = f.due || ""; return t; };
  const made = [];
  if (f.perStep && steps.length) {
    steps.forEach((x, i) => { const t = base(); t.title = `${f.title} — ${i + 1}/${steps.length} : ${x.etape}`; t.estimationMin = x.estimationMin || null; t.notes = `Étape ${i + 1} sur ${steps.length} de « ${f.title} »`; made.push(t); });
  } else {
    const t = base(); t.title = f.title; t.estimationMin = f.est || null;
    if (steps.length) t.notes = [t.notes, "Processus :\n" + stepsText(steps)].filter(Boolean).join("\n\n");
    made.push(t);
  }
  // Décision mémorisée : projet par expéditeur (réutilisé à la prochaine tâche) et trace complète pour
  // l'apprentissage du Mac mini (ce qui a été proposé, ce que j'ai décidé).
  const k = eventSenderKey(ev);
  state.evDecisions = state.evDecisions || {};
  state.evDecisions[ev.id] = { at: new Date().toISOString(), expediteur: k, source: ev.source || "", compte: ev.compte || "", urgence: eventUrgence(ev), sujet: ev.sujet || "",
    missionId: f.missionId || null, missionTitle: (findMission(f.missionId) || {}).title || "", dueDate: f.due || "", estimationMin: f.est || 0, perStep: !!(f.perStep && steps.length), title: f.title, steps: steps.map((x) => x.etape),
    proposed: { title: p.titre || "", echeance: p.echeance ? String(p.echeance).slice(0, 10) : "", estimationMin: Math.round(Number(p.estimationMin) || 0), steps: eventSteps(ev).map((x) => x.etape) } };
  if (k && f.missionId) { state.evLearn = state.evLearn || {}; state.evLearn.senderMission = state.evLearn.senderMission || {}; state.evLearn.senderMission[k] = f.missionId; }
  if (f.missionId) journalLog(f.missionId, "message", `Message de ${eventSenderName(ev) || "?"}${ev.sujet ? " « " + ev.sujet + " »" : ""} → ${made.length > 1 ? made.length + " tâches créées" : "tâche « " + (made[0] ? made[0].title : f.title) + " »"}`, { kind: "event", id: ev.id });
  save();
  return made;
}
function stepsText(steps) {
  return steps.map((s, i) => `${i + 1}. ${s.etape}${s.estimationMin ? ` (${fmtEstim(s.estimationMin)})` : ""}`).join("\n");
}
// Une seule tâche, les étapes du processus en description.
function eventToProposedTask(ev) {
  const p = (ev.proposition && ev.proposition.tache) || {};
  const t = eventToTask(ev);
  if (p.titre) t.title = p.titre;
  if (p.echeance) t.dueDate = String(p.echeance).slice(0, 10);
  if (p.estimationMin) t.estimationMin = Math.round(Number(p.estimationMin)) || null;
  const steps = eventSteps(ev);
  if (steps.length) t.notes = [t.notes, "Processus :\n" + stepsText(steps)].filter(Boolean).join("\n\n");
  save();
  return t;
}
// Une tâche par étape du processus (échéance de l'action, estimation de l'étape).
function eventToStepTasks(ev) {
  const p = (ev.proposition && ev.proposition.tache) || {};
  const steps = eventSteps(ev);
  const out = steps.map((s, i) => {
    const t = eventToTask(ev);
    t.title = `${p.titre || eventTitle(ev)} — ${i + 1}/${steps.length} : ${s.etape}`;
    if (p.echeance) t.dueDate = String(p.echeance).slice(0, 10);
    t.estimationMin = Math.round(Number(s.estimationMin)) || null;
    t.notes = `Étape ${i + 1} sur ${steps.length} de « ${p.titre || eventTitle(ev)} »`;
    return t;
  });
  save();
  return out;
}
function eventProposal(ev, open) {
  const p = ev.proposition;
  if (!p || (!p.reponse && !p.tache)) return "";
  if (!proposalWanted(ev)) return "";   // par défaut, rien n'est proposé : la réponse se demande
  const compose = eventComposeLink(ev), reply = eventReply(ev), edited = !!evEditOf(ev.id), editing = evEditing === ev.id;
  const t = p.tache, steps = eventSteps(ev), done = stepsDone(ev.id);
  const complex = !!(t && (t.complexe || steps.length));
  const stepsTotal = steps.reduce((a, s) => a + (Number(s.estimationMin) || 0), 0);
  const stepList = steps.length ? `<div class="ev-steps">${steps.map((s, i) => `<label class="ev-step${done.indexOf(i) > -1 ? " done" : ""}">
      <input type="checkbox" data-ev-step="${ev.id}" data-i="${i}" ${done.indexOf(i) > -1 ? "checked" : ""}/>
      <span class="grow">${i + 1}. ${esc(s.etape)}</span>${s.estimationMin ? `<span class="muted">${esc(fmtEstim(s.estimationMin))}</span>` : ""}</label>`).join("")}
    <div class="muted" style="font-size:12px;margin-top:4px">${done.length}/${steps.length} étapes faites${stepsTotal ? ` · ${esc(fmtEstim(stepsTotal))} au total` : ""}</div></div>` : "";
  const ctx = Array.isArray(p.contexte) ? p.contexte.filter((x) => x && (x.titre || x.extrait)) : [];
  const ctxHtml = ctx.length ? `<details class="ev-ctx"><summary class="muted">${icon("search")} Éléments de contexte pris en compte (${ctx.length})</summary>
      ${ctx.map((x) => `<div class="ev-ctx-item"><span class="pm-tag">${esc(CTX_SOURCES[x.source] || x.source || "source")}</span><div class="grow"><div><strong>${esc(x.titre || "")}</strong>${x.date ? ` <span class="muted">· ${esc(fmtDate(String(x.date).slice(0, 10)))}</span>` : ""}</div>${x.extrait ? `<div class="muted ev-ctx-x">${esc(x.extrait)}</div>` : ""}</div>${x.lien ? `<a class="btn ghost small" href="${esc(x.lien)}" target="_blank" rel="noopener">Ouvrir</a>` : ""}</div>`).join("")}</details>` : "";
  return `<details class="ev-prop" ${open ? "open" : ""}><summary>${icon("lightbulb")} Proposition de l'assistant${p.genereePar ? ` <span class="muted">(${esc(p.genereePar)})</span>` : ""}${isFallbackReply(p) ? ` <span class="pm-tag" style="background:#fde8c8;color:#8a4b00" title="Forfait Claude en pause : réponse du modèle local, Opus la réécrira après la pause">repli · Opus réécrira après la pause</span>` : ""}${ctx.length ? ` <span class="muted" title="Réponse étayée par ${ctx.length} élément(s) d'archives">· étayée</span>` : ""}</summary>
    ${editing ? `<textarea class="ev-draft-edit" data-ev-reply-text="${ev.id}" rows="9">${esc(evDraft[ev.id] != null ? evDraft[ev.id] : reply)}</textarea>
      <div class="ev-actions"><button class="btn small" data-ev-save="${ev.id}">Enregistrer</button><button class="btn ghost small" data-ev-cancel="${ev.id}">Annuler</button>${edited || (p.reponse && evDraft[ev.id] != null && evDraft[ev.id] !== p.reponse) ? `<button class="btn ghost small" data-ev-reset="${ev.id}" title="Reprendre le texte proposé par l'assistant">Revenir à la proposition</button>` : ""}</div>`
    : reply ? `<div class="ev-draft">${esc(reply)}</div>
      <div class="ev-actions"><button class="btn ghost small" data-ev-copy="${ev.id}">Copier</button><button class="btn ghost small" data-ev-edit="${ev.id}" title="Modifier la réponse avant de l'envoyer ; ta version est mémorisée et sert à l'assistant">✏️ Modifier</button>
        ${compose ? `<a class="btn secondary small" href="${esc(compose)}" target="_blank" rel="noopener">${icon(EVENT_SOURCE_ICONS[ev.source] || "mail")} ${COMPOSE_LABELS[ev.source] || "Répondre dans Gmail"}</a>` : ""}
        ${edited ? `<span class="pm-tag" title="Tu as modifié la proposition de l'assistant ; c'est ta version qui est copiée et envoyée">modifiée par toi</span>` : ""}
        <span class="muted" style="font-size:12px">Rien n'est envoyé sans toi : ${COMPOSE_LABELS[ev.source] ? COMPOSE_LABELS[ev.source].replace("Répondre dans ", "") : "Gmail"} s'ouvre pré-rempli, tu relis puis tu envoies.</span></div>` : ""}
    ${ctxHtml}
    ${t && t.titre ? `<div class="ev-ptask"><span class="grow">${complex ? '<span class="badge u2" title="Action complexe : un processus en plusieurs étapes est proposé">Complexe</span> ' : ""}Action proposée : <strong>${esc(t.titre)}</strong>${t.echeance ? ` · pour le ${esc(fmtDate(String(t.echeance).slice(0, 10)))}` : ""}${t.estimationMin ? ` · ${esc(fmtEstim(t.estimationMin))}` : ""}</span>
        <button class="btn secondary small" data-ev-ptask="${ev.id}" title="Choisir le projet, l'échéance, le temps alloué et les étapes avant de créer">✅ Créer la tâche</button>
        ${steps.length ? `<button class="btn ghost small" data-ev-psteps="${ev.id}" title="Une tâche par étape, avec son estimation ; projet et échéance à confirmer">⋮ Une tâche par étape</button>` : ""}</div>
      ${stepList}` : ""}
  </details>`;
}
function eventRow(ev) {
  const u = eventUrgence(ev), st = eventStatut(ev), from = eventFrom(ev), link = eventLink(ev);
  const who = eventSenderName(ev) || "?";
  const sub = [esc(who), from.nom && from.adresse ? esc(from.adresse) : "", icon(EVENT_SOURCE_ICONS[ev.source] || "message") + " " + esc(EVENT_SOURCES[ev.source] || ev.source || ""),
    esc(EVENT_COMPTES[ev.compte] || ev.compte || ""), esc(fmtDateTimeISO(ev.recu_le))].filter(Boolean).join(" · ");
  return `<div class="row ev-row ev-u${u}${st !== "nouveau" ? " ev-done" : ""}" data-ev="${ev.id}">
    <div class="grow">
      <div class="r-head">${channelBadge(ev)}<span class="r-title ev-title" data-ev-open="${ev.id}" title="Ouvrir la page de ce message">${esc(eventTitle(ev))}</span>${isVip(ev) ? `<span class="badge u1 vip-star" title="Expéditeur prioritaire">${icon("star")}</span>` : ""}<span class="badge ev-urg u${u}" title="Urgence ${u}">${EVENT_URGENCES[u]}</span></div>
      <div class="r-sub">${sub}</div>
      ${ev.source !== "mail" && ev.contenu ? (eventSnippet(ev) ? `<div class="ev-resume ev-snippet">${esc(eventSnippet(ev))}</div>` : "") : (ev.resume && ev.resume !== ev.sujet ? `<div class="ev-resume">${esc(ev.resume)}</div>` : "")}
      ${eventProposal(ev)}
      <div class="ev-actions">
        <span class="pm-tag ev-act" title="Action proposée${ev.classifieur ? " (" + esc(ev.classifieur) + ")" : ""}">→ ${esc(EVENT_ACTIONS[ev.action] || ev.action || "?")}</span>
        <button class="btn ghost small" data-ev-open="${ev.id}">Détails</button>
        ${link ? `<a class="btn ghost small" href="${esc(link)}" target="_blank" rel="noopener">Ouvrir</a>` : ""}
        ${st === "nouveau" ? replyRequestHtml(ev, true) : ""}
        <span class="grow"></span>${eventButtons(ev)}
      </div></div></div>`;
}
// Boutons de décision, communs à la ligne et à la page de détail.
function eventButtons(ev) {
  const st = eventStatut(ev);
  const sameSender = st === "nouveau" ? eventsFromSameSender(ev).length : 0;
  return st === "nouveau"
    ? `<button class="btn secondary small" data-ev-action="${ev.id}" title="Créer une action à suivre">🎫 Action</button>
       <button class="btn secondary small" data-ev-task="${ev.id}" title="Créer une tâche">✅ Tâche</button>
       ${sameSender > 1 ? `<button class="btn ghost small" data-ev-ignore-sender="${ev.id}" title="Ignorer les ${sameSender} événements nouveaux de cet expéditeur">Ignorer l'expéditeur (${sameSender})</button>` : ""}
       ${ev.source === "mail" ? `<button class="btn ghost small ev-trash" data-ev-trash="${ev.id}" title="Mettre ce mail à la corbeille dans la boîte (récupérable 30 jours)">Supprimer</button>` : ""}
       <button class="btn ghost small" data-ev-statut="ignore" data-id="${ev.id}">Ignorer</button>
       <button class="btn small" data-ev-statut="traite" data-id="${ev.id}">Traité</button>`
    : `<span class="muted" style="font-size:13px">${st === "traite" ? "Traité" : "Ignoré"}${ev.traiteLe ? " le " + esc(fmtDateTimeISO(ev.traiteLe)) : ""}${st === "traite" ? classementLabel(ev) : ""}</span>
       <button class="btn ghost small" data-ev-statut="nouveau" data-id="${ev.id}">Rouvrir</button>`;
}
// Liste courante : filtres de l'onglet, tri par urgence puis date.
function filteredEvents(ignoreSender) {
  return sortEvents(eventsAll().filter((e) => (!eventFilter.statut || eventStatut(e) === eventFilter.statut)
    && (!eventFilter.canal || channelGroupOf(e) === eventFilter.canal)
    && (!eventFilter.source || e.source === eventFilter.source) && (!eventFilter.compte || e.compte === eventFilter.compte)
    && (ignoreSender || !eventFilter.expediteur || eventSenderKey(e) === eventFilter.expediteur)));
}
// Regroupement par expéditeur : une newsletter quotidienne ne doit pas faire
// 47 lignes. Les expéditeurs qui ont au moins EV_CLUSTER_MIN messages dans la
// liste forment un bloc repliable, placé là où serait leur message le plus urgent,
// avec « Tout traité » / « Ignorer tout ». Préférence mémorisée sur l'appareil.
const EV_GROUP_KEY = "op01_ev_group2";   // v122 : regroupement désactivé par défaut
const EV_CLUSTER_MIN = 3;
let eventGroup = (() => { try { return localStorage.getItem(EV_GROUP_KEY) === "1"; } catch (e) { return false; } })();
const evClusterOpen = {};   // expéditeur → bloc déplié (le temps de la session)
const eventSenderLabel = (ev) => { const f = eventFrom(ev); return f.nom || f.adresse || "?"; };
function clusterEvents(items) {
  const counts = {};
  items.forEach((e) => { const k = eventSenderKey(e); if (k) counts[k] = (counts[k] || 0) + 1; });
  const seen = {}, out = [];
  items.forEach((e) => {
    const k = eventSenderKey(e);
    if (k && counts[k] >= EV_CLUSTER_MIN) {
      if (!seen[k]) { seen[k] = { cluster: true, sender: k, label: eventSenderLabel(e), items: [] }; out.push(seen[k]); }
      seen[k].items.push(e);
    } else out.push(e);
  });
  return out;
}
function eventClusterHtml(c) {
  const news = c.items.filter((e) => eventStatut(e) === "nouveau"), ids = news.map((e) => e.id).join(",");
  const u = Math.min.apply(null, c.items.map(eventUrgence));
  const adr = eventFrom(c.items[0]).adresse || "";
  const first = c.items[c.items.length - 1].recu_le, last = c.items[0].recu_le;
  return `<details class="ev-cluster" data-ev-cluster="${esc(c.sender)}" ${evClusterOpen[c.sender] ? "open" : ""}>
    <summary class="row ev-row ev-u${u}"><span class="ev-caret">${icon("chevron")}</span><div class="grow">
      <div class="r-head">${channelBadge(c.items[0])}<span class="r-title">${esc(c.label)} <span class="nav-count">${c.items.length}</span></span><span class="badge ev-urg u${u}" title="Urgence la plus haute du groupe">${EVENT_URGENCES[u]}</span></div>
      <div class="r-sub">${adr && adr !== c.label ? esc(adr) + " · " : ""}${c.items.length} messages${news.length !== c.items.length ? ` · ${news.length} nouveau${news.length > 1 ? "x" : ""}` : ""} · du ${esc(fmtDateTimeISO(first))} au ${esc(fmtDateTimeISO(last))}</div>
      ${news.length ? `<div class="ev-actions"><button class="btn ghost small" data-ev-filter-sender="${esc(c.sender)}">Voir seulement cet expéditeur</button><span class="grow"></span>
        <button class="btn ghost small" data-ev-bulk="ignore" data-ids="${ids}">Ignorer tout (${news.length})</button>
        <button class="btn small" data-ev-bulk="traite" data-ids="${ids}">Tout traité (${news.length})</button></div>` : ""}
    </div></summary>
    <div class="list ev-cluster-body">${c.items.map(eventRow).join("")}</div></details>`;
}
// ---- Le mail lui-même, lu dans l'app (Gmail, lecture seule) ----
// Le Mac mini ne transmet que sujet et résumé. Pour lire le message complet sans
// quitter choice, l'app lit Gmail directement depuis le navigateur, avec une
// autorisation de lecture seule accordée explicitement par l'utilisateur. Rien
// n'est mis en mémoire durable : le contenu ne vit que le temps de la session.
const gmailLinked = () => !!(window.DriveSync && DriveSync.gmailGranted && DriveSync.gmailGranted());
const mailCache = {};   // Message-ID → { loading, data, error, images, cidMap }
const mailKey = (ev) => String(ev.external_id || "").trim().replace(/^<|>$/g, "");
const mailReadable = (ev) => ev.source === "mail" && !!mailKey(ev);
// Boîte où vit le message : celle du compte de l'app (jeton principal) ou une boîte
// supplémentaire, reliée à part. { email, primary, linked }
function mailBoxFor(ev) {
  const primary = (window.DriveSync && DriveSync.account && DriveSync.account()) || "";
  const addr = (eventAccountAddress(ev.compte) || "").toLowerCase();
  const isPrimary = !addr || addr === primary.toLowerCase() || (!primary && ev.compte === "choicefinance");
  if (isPrimary) return { email: primary || addr, primary: true, linked: gmailLinked() };
  const list = (window.DriveSync && DriveSync.gmailAccounts) ? DriveSync.gmailAccounts() : [];
  return { email: addr, primary: false, linked: list.indexOf(addr) > -1 };
}
async function loadMail(ev, force) {
  const k = mailKey(ev); if (!k) return;
  const c = mailCache[k] || (mailCache[k] = {});
  if (c.loading || (c.data && !force)) return;
  c.loading = true; c.error = null; if (force) c.data = null;
  const box = mailBoxFor(ev);
  try { c.data = await DriveSync.readMail(k, box.primary ? null : box.email); }
  catch (e) { c.error = { code: e.code || calError(e).code, msg: e.message || String(e) }; }
  c.loading = false;
  if (view.section === "atraiter" && view.detailId === ev.id) render();
}
// Document affiché dans un cadre isolé : aucun script, images distantes bloquées
// tant que l'utilisateur ne les demande pas (pas de pixel de suivi), liens ouverts
// dans un nouvel onglet.
function mailSrcdoc(m, images, cidMap) {
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src ${images ? "https: http: data:" : "data:"}; font-src https: data:`;
  let body = m.html ? String(m.html) : `<pre style="white-space:pre-wrap;font:15px/1.5 -apple-system,Ubuntu,sans-serif;margin:0">${esc(m.text || "")}</pre>`;
  body = body.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<meta[^>]+http-equiv[^>]*>/gi, "");
  if (cidMap) body = body.replace(/cid:([^"')\s>]+)/gi, (all, id) => cidMap[id] || all);
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank">
    <style>body{margin:8px;font-family:-apple-system,Ubuntu,"Segoe UI",sans-serif;font-size:15px;line-height:1.45;color:#14201f;word-break:break-word} img{max-width:100%;height:auto} table{max-width:100%}</style></head><body>${body}</body></html>`;
}
function renderMailCard(ev) {
  if (!mailReadable(ev)) return "";
  const link = eventLink(ev);
  const gmailBtn = link ? `<a class="btn ghost small" href="${esc(link)}" target="_blank" rel="noopener">${icon("external")} Ouvrir dans Gmail</a>` : "";
  const box = mailBoxFor(ev);
  const boxLabel = box.email ? `<span class="muted mail-box" title="Boîte lue">${esc(box.email)}</span>` : "";
  const head = (extra) => `<div class="card mail-card"><div class="section-h mail-head" style="margin-top:0"><span class="grow">Message complet ${boxLabel}</span>${extra || ""}</div>`;
  const linkBtn = box.primary
    ? '<button class="btn small" data-gmail-enable>Relier ma boîte Gmail</button>'
    : `<button class="btn small" data-gmail-add="${esc(box.email)}">Relier la boîte ${esc(box.email)}</button>`;
  const unlinkBtn = box.primary
    ? '<button class="btn ghost small" data-gmail-unlink title="Retirer l\'accès de choice à Gmail">Délier</button>'
    : `<button class="btn ghost small" data-gmail-unlink-account="${esc(box.email)}" title="Retirer l'accès de choice à cette boîte">Délier</button>`;
  if (!box.linked) return head() + `<div class="muted" style="font-size:14px">${box.primary ? "choice peut afficher ici le contenu du mail" : `Ce message vient du compte « ${esc(EVENT_COMPTES[ev.compte] || ev.compte || "?")} ». choice peut lire cette boîte aussi`}, <strong>en lecture seule</strong> : rien n'est envoyé, déplacé ni supprimé, et le contenu n'est pas conservé. L'accès se retire à tout moment.</div>
    <div class="inline" style="gap:8px;margin-top:10px;flex-wrap:wrap">${linkBtn}${gmailBtn}</div></div>`;
  const c = mailCache[mailKey(ev)] || {};
  if (c.loading || (!c.data && !c.error)) return head() + `<div class="muted" style="font-size:14px">Lecture du message…</div></div>`;
  if (c.error) {
    let msg, btn = '<button class="btn small" data-mail-retry>Réessayer</button>';
    if (c.error.code === "notfound") msg = `Ce message n'est pas dans la boîte ${esc(box.email || "reliée")} : il vient du compte « ${esc(EVENT_COMPTES[ev.compte] || ev.compte || "?")} ». Tu peux l'ouvrir dans Gmail.`;
    else if (c.error.code === "api") msg = "L'API Gmail n'est pas encore activée pour le projet Google de l'application : console Google Cloud → « API et services » → Gmail API → Activer, puis « Réessayer ».";
    else if (c.error.code === "scope") { msg = "Google n'a pas accordé la lecture des mails. Appuie sur « Relier ma boîte Gmail » et laisse la case de lecture des e-mails cochée."; btn = linkBtn; }
    else if (c.error.code === "reauth") { msg = `L'autorisation de la boîte ${esc(box.email)} est à renouveler (elle dure une heure quand le renouvellement discret n'est pas possible).`; btn = `<button class="btn small" data-gmail-add="${esc(box.email)}">Reconnecter la boîte</button>`; }
    else if (c.error.code === "renewing") { msg = "Renouvellement de l'autorisation en cours…"; btn = ""; }
    else msg = "Lecture impossible : " + esc(c.error.msg);
    return head() + `<div class="muted" style="font-size:14px">${msg}</div>
      <div class="inline" style="gap:8px;margin-top:10px;flex-wrap:wrap">${btn}${gmailBtn}</div></div>`;
  }
  const m = c.data, h = m.headers || {};
  const meta = [["De", h.from], ["À", h.to], ["Cc", h.cc], ["Date", h.date]].filter((x) => x[1]).map(([k, v]) => `<span class="muted">${k}</span><span>${esc(v)}</span>`).join("");
  const atts = (m.attachments || []).filter((a) => a.id && !a.cid);
  const hasImg = /<img/i.test(m.html || "") || (m.attachments || []).some((a) => a.cid);
  const imagesBtn = hasImg && !c.images ? `<button class="btn ghost small" data-mail-images>Afficher les images</button>` : "";
  return head(`${imagesBtn}${gmailBtn}${unlinkBtn}`)
    + `${meta ? `<div class="ev-meta" style="margin-bottom:10px">${meta}</div>` : ""}
    <iframe class="mail-frame" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" data-mail-frame srcdoc="${esc(mailSrcdoc(m, c.images, c.cidMap))}" title="Message"></iframe>
    ${atts.length ? `<div class="mail-atts">${atts.map((a) => `<button class="btn ghost small" data-mail-att="${esc(a.id)}" data-name="${esc(a.name)}" data-mime="${esc(a.mime || "")}">${icon("paperclip")} ${esc(a.name)} <span class="muted">${esc(fmtSize(a.size || 0))}</span></button>`).join("")}</div>` : ""}</div>`;
}
// Images : distantes autorisées, intégrées (cid:) récupérées et incorporées.
async function showMailImages(ev) {
  const c = mailCache[mailKey(ev)]; if (!c || !c.data) return;
  c.images = true; c.cidMap = c.cidMap || {};
  const inline = (c.data.attachments || []).filter((a) => a.cid && a.id && !c.cidMap[a.cid]);
  const box = mailBoxFor(ev);
  for (const a of inline) {
    try { const r = await DriveSync.readAttachment(c.data.id, a.id, box.primary ? null : box.email); c.cidMap[a.cid] = `data:${a.mime || "image/png"};base64,${r.b64}`; } catch (e) {}
  }
  if (view.section === "atraiter" && view.detailId === ev.id) render();
}
// Boîte supplémentaire : ajout ou reconnexion, toujours sur un clic.
function addGmailAccount(email) {
  if (!(window.DriveSync && DriveSync.addGmailAccount)) return;
  Promise.resolve(DriveSync.addGmailAccount(email)).then((got) => {
    if (got === null) return;         // redirection vers Google en cours (iOS)
    Object.keys(mailCache).forEach((k) => delete mailCache[k]);
    render();
    if (email && got !== email) toast(`Boîte reliée : ${got} (attendue : ${email})`);
    else toast(`Boîte ${got} reliée ✓ (lecture seule)`);
  }).catch((e) => {
    render();
    alert("Impossible de relier cette boîte : " + e.message + "\n\nSur iPhone (Safari), autorise les fenêtres surgissantes pour ce site, puis réessaie.");
  });
}
function removeGmailAccount(email) {
  if (!(window.DriveSync && DriveSync.removeGmailAccount)) return;
  DriveSync.removeGmailAccount(email);
  Object.keys(mailCache).forEach((k) => delete mailCache[k]);
  render(); toast(`Boîte ${email} déliée.`);
}
// Retour de Google après l'ajout d'une boîte par redirection (iPhone).
if (window.DriveSync && DriveSync.mailLinkPending) DriveSync.mailLinkPending().then((email) => {
  if (!email) return;
  Object.keys(mailCache).forEach((k) => delete mailCache[k]);
  render(); toast(`Boîte ${email} reliée ✓ (lecture seule)`);
});
function enableGmail() {
  if (!(window.DriveSync && DriveSync.enableGmail)) return;
  Promise.resolve(DriveSync.enableGmail()).then((ok) => {
    if (ok === null) return;          // redirection vers Google en cours (iOS)
    Object.keys(mailCache).forEach((k) => delete mailCache[k]);
    render(); toast("Gmail relié ✓ (lecture seule)");
  }).catch((e) => {
    render();
    alert("Impossible de relier Gmail : " + e.message + "\n\nSur iPhone (Safari), autorise les fenêtres surgissantes pour ce site, puis réessaie.");
  });
}
function unlinkGmail() {
  if (!(window.DriveSync && DriveSync.disableGmail)) return;
  DriveSync.disableGmail();
  Object.keys(mailCache).forEach((k) => delete mailCache[k]);
  render(); toast("Gmail délié.");
}
const currentDetailEvent = () => (view.section === "atraiter" && view.detailId) ? eventsAll().find((e) => e.id === view.detailId) : null;
// Page d'un message (absente du menu) : tout ce qu'on sait et ce que l'assistant
// recommande, avec les mêmes décisions que dans la liste. Précédent / Suivant
// suivent l'ordre de la liste.
function renderEventDetail(id) {
  const back = `<button class="back" data-back-ev>‹ À traiter</button>`;
  const ev = eventsAll().find((e) => e.id === id);
  if (!ev) return back + `<div class="center-empty">${eventLoading ? "Lecture des événements…" : "Ce message n'est plus dans la liste (fichier mis à jour par le relais)."}</div>`;
  const u = eventUrgence(ev), st = eventStatut(ev), from = eventFrom(ev), link = eventLink(ev), p = ev.proposition || {};
  const list = filteredEvents(), idx = list.findIndex((e) => e.id === id);
  const prev = idx > 0 ? list[idx - 1] : null, next = idx > -1 && idx < list.length - 1 ? list[idx + 1] : null;
  const nav = idx > -1 && list.length > 1
    ? `<div class="inline muted ev-nav" style="font-size:13px;gap:8px"><button class="btn ghost small" data-ev-nav="${prev ? prev.id : ""}" ${prev ? "" : "disabled"}>‹ Précédent</button><span>${idx + 1} / ${list.length}</span><button class="btn ghost small" data-ev-nav="${next ? next.id : ""}" ${next ? "" : "disabled"}>Suivant ›</button></div>`
    : "";
  const conf = ev.confiance != null && ev.confiance !== "" ? Math.round(Number(ev.confiance) * 100) + " %" : "";
  const meta = [
    ["Expéditeur", (from.nom || from.adresse) ? `${esc(eventSenderName(ev))}${from.adresse && from.adresse !== eventSenderName(ev) ? ` <span class="muted">${esc(from.adresse)}</span>` : ""}` : ""],
    ["Canal", `${channelBadge(ev)} ${esc(EVENT_SOURCES[ev.source] || ev.source || "")}${ev.compte ? ` · ${esc(EVENT_COMPTES[ev.compte] || ev.compte)}` : ""}`],
    ["Reçu", esc(fmtDateTimeISO(ev.recu_le))],
    ["Statut", st === "nouveau" ? "Nouveau" : (st === "traite" ? "Traité" : "Ignoré") + (ev.traiteLe ? " le " + esc(fmtDateTimeISO(ev.traiteLe)) : "")],
    ["Classé par", ev.classifieur ? `${esc(ev.classifieur)}${conf ? ` <span class="muted">(confiance ${conf})</span>` : ""}` : ""]
  ].filter((x) => x[1]).map(([k, v]) => `<span class="muted">${k}</span><span>${v}</span>`).join("");
  const tasks = state.tasks.filter((t) => t.eventId === ev.id);
  const same = eventsFromSameSender(ev).filter((e) => e.id !== ev.id);
  const reco = ((p.reponse || (p.tache && p.tache.titre) || eventSteps(ev).length)
    ? eventProposal(ev, true)
    : `<div class="muted" style="font-size:14px">Pas de proposition de l'assistant pour ce message : action suggérée « ${esc(EVENT_ACTIONS[ev.action] || ev.action || "?")} ».</div>`)
    + `<div class="inline" style="margin-top:10px;gap:8px;flex-wrap:wrap">${replyRequestHtml(ev)}${!eventReply(ev) ? `<span class="muted" style="font-size:12px">Les réponses ne sont rédigées d'avance que pour les messages urgents ; pour les autres, demande-la quand tu en as besoin.</span>` : ""}</div>`;
  return `${back}
    <div class="ev-detail">
      <div class="ev-head"><div class="page-title">${esc(eventTitle(ev))}</div>${nav}</div>
      <div class="inline" style="gap:8px;flex-wrap:wrap;margin-bottom:12px">
        <span class="badge ev-urg u${u}">${EVENT_URGENCES[u]}</span>
        <span class="pm-tag ev-act">→ ${esc(EVENT_ACTIONS[ev.action] || ev.action || "?")}</span>
        ${link ? `<a class="btn ghost small" href="${esc(link)}" target="_blank" rel="noopener">${icon("external")} Ouvrir le message</a>` : ""}
        <button class="btn ghost small${isVip(ev) ? " vip-on" : ""}" data-vip-toggle title="${isVip(ev) ? "Retirer cet expéditeur des prioritaires" : "Ses messages passeront en Immédiat"}">${icon("star")} ${isVip(ev) ? "Prioritaire" : "Rendre prioritaire"}</button>
        ${correspondanceLink([from.adresse, from.telephone, from.nom && from.nom.indexOf("@") > -1 ? from.nom : ""], true)}</div>
      <div class="card"><div class="ev-meta">${meta}</div></div>
      ${ev.resume ? `<div class="card"><div class="section-h" style="margin-top:0">Résumé</div><div class="ev-resume" style="margin-top:0">${esc(ev.resume)}</div></div>` : ""}
      <div class="card"><div class="section-h" style="margin-top:0">Recommandation</div>${reco}</div>
      ${ev.source !== "mail" ? (ev.contenu ? `<div class="card"><div class="section-h" style="margin-top:0">Message</div><div class="ev-body">${esc(ev.contenu)}</div></div>` : `<div class="card muted" style="font-size:13px">Le texte de ce message n'a pas été transmis par le Mac mini (les messages reçus avant la mise à jour du relais n'en ont pas). Le fil complet est dans le fichier de correspondance ci-dessus${link ? "" : ", ou dans l'application Messages / WhatsApp"}.</div>`) : renderMailCard(ev)}
      ${tasks.length ? `<div class="card"><div class="section-h" style="margin-top:0">Tâches créées depuis ce message</div>${tasks.map((t) => `<div class="brief-row" data-open-task="${t.id}"><span class="brief-main">${taskDone(t) ? "✓ " : ""}${esc(t.title)}</span>${t.dueDate ? `<span class="muted" style="font-size:13px">${esc(fmtDate(t.dueDate))}</span>` : ""}</div>`).join("")}</div>` : ""}
      ${same.length ? `<div class="card"><div class="section-h" style="margin-top:0">Du même expéditeur, à traiter (${same.length})</div>${same.map((e) => `<div class="brief-row" data-ev-open="${e.id}"><span class="badge ev-urg u${eventUrgence(e)}">${EVENT_URGENCES[eventUrgence(e)]}</span><span class="brief-main">${esc(eventTitle(e))}</span><span class="muted" style="font-size:13px">${esc(fmtDateTimeISO(e.recu_le))}</span></div>`).join("")}</div>` : ""}
      <div class="card"><div class="section-h" style="margin-top:0">Décision</div><div class="ev-actions" style="margin-top:0">${eventButtons(ev)}</div></div>
    </div>`;
}
function renderATraiter() {
  if (view.detailId) return renderEventDetail(view.detailId);
  const head = `<div class="toolbar nowrap"><div class="page-title grow" style="margin:0">À traiter</div>
      <button class="btn secondary small" data-ev-refresh ${eventLoading ? "disabled" : ""}>${eventLoading ? "…" : icon("refresh") + " Rafraîchir"}</button></div>`;
  if (!(window.DriveSync && DriveSync.isConnected()))
    return head + `<div class="center-empty">Connecte-toi à Google Drive (menu de gauche) pour recevoir les événements du Mac mini.</div>`;
  const all = eventsAll(), nb = eventsNew().length;
  const present = (key, labels) => { const m = {}; all.forEach((e) => { const k = e[key]; if (k) m[k] = labels[k] || k; }); return m; };
  const opts = (map, cur, all) => `<option value="">${all}</option>` + Object.keys(map).map((k) => `<option value="${esc(k)}" ${cur === k ? "selected" : ""}>${esc(map[k])}</option>`).join("");
  // Expéditeurs présents dans la liste (hors filtre expéditeur), les plus fréquents d'abord.
  const senders = {};
  filteredEvents(true).forEach((e) => { const k = eventSenderKey(e); if (!k) return; senders[k] = senders[k] || { label: eventSenderLabel(e), n: 0 }; senders[k].n++; });
  const senderKeys = Object.keys(senders).sort((a, b) => senders[b].n - senders[a].n || senders[a].label.localeCompare(senders[b].label, "fr")).slice(0, 60);
  const senderOpts = `<option value="">Tous les expéditeurs</option>` + senderKeys.map((k) => `<option value="${esc(k)}" ${eventFilter.expediteur === k ? "selected" : ""}>${esc(senders[k].label)} (${senders[k].n})</option>`).join("")
    + (eventFilter.expediteur && !senders[eventFilter.expediteur] ? `<option value="${esc(eventFilter.expediteur)}" selected>${esc(eventFilter.expediteur)}</option>` : "");
  // Vue par type : compte des messages du statut courant, par canal (hors filtre expéditeur).
  const byCanal = {}; let totalCanal = 0;
  eventsAll().filter((e) => !eventFilter.statut || eventStatut(e) === eventFilter.statut).forEach((e) => { const k = channelGroupOf(e); byCanal[k] = (byCanal[k] || 0) + 1; totalCanal++; });
  const chip = (key, label, n, cls) => `<button class="chip ch-chip${eventFilter.canal === key ? " active" : ""}" data-ev-canal="${key}">${cls ? `<span class="ch ${cls}">${icon(cls === "ch-whatsapp" ? "whatsapp" : (cls === "ch-sms" || cls === "ch-imessage") ? "message" : cls === "ch-autre" ? "message-square" : "mail")}</span>` : ""}${esc(label)}<span class="chip-n">${n}</span></button>`;
  const canaux = `<div class="chip-row ev-canaux">${chip("", "Tous", totalCanal, "")}${CHANNEL_GROUPS.filter((g) => byCanal[g.key]).map((g) => chip(g.key, g.label, byCanal[g.key], g.cls[0])).join("")}</div>`;
  const filters = canaux + `<div class="filterbar">
      <select data-evfilter="statut">${opts(EVENT_STATUTS, eventFilter.statut, "Tous les statuts")}</select>
      <select data-evfilter="expediteur">${senderOpts}</select>
      <label class="inline-check" style="margin:0;font-size:13px;white-space:nowrap"><input type="checkbox" data-ev-group ${eventGroup ? "checked" : ""}/> <span>Grouper par expéditeur</span></label></div>`;
  const items = filteredEvents();
  const rows = (eventGroup && !eventFilter.expediteur ? clusterEvents(items) : items).map((x) => x.cluster ? eventClusterHtml(x) : eventRow(x)).join("");
  let info;
  if (eventStore) info = `${nb} nouveau${nb > 1 ? "x" : ""} · dernière réception ${eventStore.generatedAt ? esc(fmtDateTimeISO(eventStore.generatedAt)) : "—"}`;
  else if (eventLoading) info = "Lecture du fichier d'événements…";
  else if (eventError === "absent") info = "Le fichier « operations01-evenements.json » vient d'être créé sur ton Drive : le relais peut maintenant y écrire.";
  else info = eventError ? "Lecture impossible : " + esc(eventError) : "";
  const empty = all.length ? "Rien ne correspond à ces filtres." : "Aucun événement reçu pour l'instant.";
  return head + `<div class="muted" style="font-size:13px;margin-bottom:10px">${info}</div>` + filters + renderVipBox()
    + `<div class="list">${items.length ? rows : `<div class="center-empty">${empty}</div>`}</div>
    <details class="ev-help"><summary class="muted" style="font-size:13px;cursor:pointer">Comment ça marche ?</summary>
      <div class="muted" style="font-size:13px;margin-top:6px">Le Mac mini classe tes mails et messages (urgence, action proposée, résumé) et les envoie toutes les 5 minutes au script relais
      <code>appsscript-relais-evenements.gs</code>, installé dans ton compte Google principal, qui les dépose dans « operations01-evenements.json ».
      Ici tu décides : Traité, Ignorer, ou transformer l'événement en action ou en tâche. Jamais de contenu complet des messages : sujet et résumé seulement.</div></details>`;
}

// ----------------------------- Assistant : brief du matin et estimations -----------------------------
// Le Mac mini dépose dans operations01-assistant.json un brief quotidien (6 h 30)
// et des estimations de durée par tâche. L'app affiche, Grégory décide :
// accepter une estimation la copie dans la tâche et le note dans le fichier.
let assistantStore = null, assistantLoading = false, assistantLoadedAt = 0;
const assistantReady = () => !!(window.DriveSync && DriveSync.isConnected() && DriveSync.readAssistant);
async function loadAssistant() {
  if (!assistantReady() || assistantLoading) return;
  assistantLoadedAt = Date.now(); assistantLoading = true;
  try { const d = await DriveSync.readAssistant(); if (d) assistantStore = d; } catch (e) {}
  try { syncPushSubscription(); } catch (e) {}
  assistantLoading = false;
  // Les estimations et le brief s'affichent dans plusieurs vues : on redessine,
  // sauf pendant une saisie.
  const ae = document.activeElement;
  if (!(ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || ""))) render();
}
const estimationOf = (taskId) => (assistantStore && assistantStore.estimations && assistantStore.estimations[taskId]) || null;
const briefOf = () => (assistantStore && assistantStore.brief) || null;
// Accepter l'estimation : la tâche prend la valeur, et le fichier (relu juste
// avant) garde la trace de l'acceptation pour le recalibrage du Mac mini.
let assistantWriteChain = Promise.resolve();
function acceptEstimation(taskId) {
  const est = estimationOf(taskId), t = state.tasks.find((x) => x.id === taskId);
  if (!est || !t) return Promise.resolve(false);
  const min = Math.round(Number(est.assistantMin)) || 0;
  t.estimationMin = min; save();
  est.accepteeMin = min; est.accepteeLe = new Date().toISOString();
  render();
  if (!assistantReady()) return Promise.resolve(false);
  assistantWriteChain = assistantWriteChain.then(async () => {
    try {
      const fresh = await DriveSync.readAssistant();
      if (!fresh || !fresh._fileId) throw new Error("fichier introuvable");
      fresh.estimations = fresh.estimations || {};
      const e = fresh.estimations[taskId] || (fresh.estimations[taskId] = { assistantMin: min });
      e.accepteeMin = min; e.accepteeLe = est.accepteeLe;
      fresh.updatedAt = Date.now();
      const out = Object.assign({}, fresh); delete out._fileId;
      await DriveSync.writeAssistant(fresh._fileId, out);
      assistantStore = fresh; assistantLoadedAt = Date.now();
      return true;
    } catch (e) { toast("Acceptation non enregistrée côté assistant : " + (e.message || e)); return false; }
  });
  return assistantWriteChain;
}
// Proposition de l'assistant pour une tâche (si elle diffère de l'estimation saisie).
function taskEstimHint(t) {
  const est = estimationOf(t.id);
  const pending = est && est.assistantMin && (!t.estimationMin || Math.round(est.assistantMin) !== Math.round(t.estimationMin));
  if (!pending) return "";
  return `<div class="pm-hint" title="${esc(est.base || "")}">${icon("lightbulb")} ${esc(fmtEstim(est.assistantMin))}${est.confiance != null ? ` <span class="muted">(${Math.round(est.confiance * 100)} %)</span>` : ""}
      <button class="btn ghost small" data-accept-estim="${t.id}" title="${esc(est.base || "Estimation de l'assistant")}">Accepter</button></div>`;
}
// Colonne « Estimation » d'une tâche : saisie, proposition de l'assistant, écart avec le réel.
function taskEstimCell(t, secs) {
  const own = t.estimationMin ? fmtEstim(t.estimationMin) : "";
  const ratio = t.estimationMin && secs ? Math.round((secs / 60 / t.estimationMin) * 100) : 0;
  return `<td class="pm-estim"><input class="flat-input" data-taskestim="${t.id}" value="${esc(own)}" placeholder="—" title="Estimation (ex. 1h30, 45 min)"/>
    ${taskEstimHint(t)}
    ${ratio ? `<div class="pm-hint ${ratio > 110 ? "over" : ""}">réel ${ratio} %</div>` : ""}</td>`;
}
// Brief du matin : en tête du tableau de bord et de la liste des projets.
// Libellé d'un élément du brief : « Répondre à X — Sujet », « Lire : X — Sujet »,
// « Planifier avec X — Sujet » → { action, qui, sujet } pour un affichage sur
// deux niveaux. Sinon tout dans `sujet`.
function briefLabelParts(el) {
  const s = String(el.libelle || "");
  let m = s.match(/^(Répondre à|Planifier avec|Lire|Déléguer à|Archiver)\s*:?\s*(.*?)\s+—\s+(.*)$/);
  if (m) return { action: m[1].replace(/ (à|avec)$/, ""), qui: m[2], sujet: m[3] };
  m = s.match(/^(.*?)\s+—\s+(\d+)\/(\d+)\s*:\s*(.*)$/);
  if (m) return { parent: m[1], step: Number(m[2]), steps: Number(m[3]), sujet: m[4] };
  return { sujet: s };
}
const BRIEF_GROUPS = [
  ["evenement", "tray", "Messages"], ["echeance", "calendar", "Échéances du jour"], ["travail", "clock", "Travail du jour (tâches étalées)"], ["retard", "alert", "En retard"], ["rdv", "calendar-check", "Rendez-vous"]
];
function briefRow(el, s, parts) {
  const u = el.urgence ? Math.min(4, Math.max(1, Number(el.urgence) || 4)) : 0;
  const p = parts || briefLabelParts(el);
  const main = p.action
    ? `<span class="brief-act">${esc(p.action)}</span> <strong>${esc(p.qui)}</strong> <span class="muted">· ${esc(p.sujet)}</span>`
    : esc(p.sujet);
  return `<div class="brief-row${s.done ? " done" : ""}" data-brief-open="${esc(el.type || "")}" data-id="${esc(el.id || "")}" title="${esc(el.libelle || "")}">
      <span class="brief-main">${main}</span>
      <span class="brief-meta">${s.done ? `<span class="badge terminee">${esc(s.label)}</span>`
        : `${u ? `<span class="badge ev-urg u${u}">${esc(EVENT_URGENCES[u])}</span>` : ""}${el.estimationMin ? `<span class="brief-est">${esc(fmtEstim(el.estimationMin))}</span>` : ""}`}
      ${!s.done && s.can ? `<button class="btn ghost small brief-ok" data-brief-done="${esc(el.type || "")}" data-id="${esc(el.id || "")}" title="Marquer comme fait">✓</button>` : ""}</span></div>`;
}
// ----------------------------- To-do du jour (calculée dans l'app) -----------------------------
// Remplace le brief de la session « assistants » : tout vient des données de choice.
// Retards, échéances du jour, messages urgents, rendez-vous du jour. Coche = fait.
// Aides partagées avec l'assistant vocal (définies ici : utilisées dès le premier rendu).
const voiceNorm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’']/g, " ").replace(/\s+/g, " ").trim();
const voiceHour = (hhmm) => { if (!hhmm) return ""; const [h, m] = hhmm.split(":"); return `${Number(h)} h${m && m !== "00" ? " " + m : ""}`; };
const voiceEuros = (v) => `${Math.round(v).toLocaleString("fr-FR")} €`;
const voiceTaskEstim = (t) => t.estimationMin || (estimationOf(t.id) && estimationOf(t.id).assistantMin) || 0;
const voiceTaskLabel = (t) => t.title + (t.missionId && findMission(t.missionId) ? " · " + (findMission(t.missionId).title || "") : "");
const EVENT_ACTION_VERB = { repondre: "Répondre à", planifier: "Planifier avec", lire: "Lire :", deleguer: "Déléguer à", archiver: "Archiver :" };
const TODO_OPEN_KEY = "op01_todo_open";
const TODO_MAX_LATE = 8;
function todoElements() {
  const today = todayISO(), els = [];
  const late = state.tasks.filter((t) => !taskDone(t) && t.dueDate && t.dueDate < today).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  late.slice(0, TODO_MAX_LATE).forEach((t) => {
    const days = Math.round((new Date(today + "T12:00:00") - new Date(t.dueDate + "T12:00:00")) / 86400000);
    els.push({ type: "retard", id: t.id, libelle: `${voiceTaskLabel(t)} (J+${days})`, estimationMin: voiceTaskEstim(t) });
  });
  state.tasks.filter((t) => !taskDone(t) && t.dueDate === today).forEach((t) => els.push({ type: "echeance", id: t.id, libelle: voiceTaskLabel(t), estimationMin: taskIsMultiDay(t) ? taskLoadOn(t, today) : voiceTaskEstim(t) }));
  // Tâches étalées sur plusieurs jours dont aujourd'hui fait partie : leur part du jour.
  state.tasks.filter((t) => !taskDone(t) && taskIsMultiDay(t) && t.dueDate !== today && taskLoadDays(t).indexOf(today) > -1)
    .forEach((t) => els.push({ type: "travail", id: t.id, libelle: `${voiceTaskLabel(t)} · jusqu'au ${fmtDate(taskSpan(t).end)}`, estimationMin: taskLoadOn(t, today) }));
  eventsNew().filter((e) => eventUrgence(e) <= 2).sort((a, b) => eventUrgence(a) - eventUrgence(b)).slice(0, 10)
    .forEach((e) => { const p = e.proposition && e.proposition.tache; els.push({ type: "evenement", id: e.id, urgence: eventUrgence(e), libelle: `${EVENT_ACTION_VERB[e.action] || "Traiter :"} ${(e.expediteur && e.expediteur.nom) || (e.expediteur && e.expediteur.adresse) || "?"} — ${e.sujet || ""}`, estimationMin: p && p.estimationMin ? Number(p.estimationMin) : 0 }); });
  voiceAgenda(today).forEach((x, i) => els.push({ type: "rdv", id: "cal-" + i, libelle: `${x.time ? voiceHour(x.time) + " " : ""}${x.title}${x.who ? " avec " + x.who : ""}` }));
  return { els, lateTotal: late.length };
}
function renderTodo() {
  // La to-do ne doit jamais empêcher l'écran de s'afficher : en cas d'erreur, un mot et on continue.
  try { return renderTodoCard(); }
  catch (e) { reportError(e, "to-do du jour"); return `<div class="card muted" style="font-size:13px">To-do du jour indisponible (${esc(e && e.message ? e.message : e)}).</div>`; }
}
function renderTodoCard() {
  const { els, lateTotal } = todoElements();
  const today = todayISO();
  const open = (() => { try { return localStorage.getItem(TODO_OPEN_KEY) !== "0"; } catch (e) { return true; } })();
  const todo = els.filter((el) => el.type !== "rdv");
  const totalMin = todo.reduce((a, el) => a + (Number(el.estimationMin) || 0), 0);
  const dLabel = new Date(today + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const groups = BRIEF_GROUPS.map(([type, ic, label]) => {
    const items = els.filter((el) => el.type === type);
    if (!items.length) return "";
    const rows = items.map((el) => briefRow(el, briefElementState(el))).join("");
    const more = type === "retard" && lateTotal > items.length ? `<div class="muted" style="font-size:13px;padding:6px 0 0 4px"><button class="btn ghost small" data-todo-all-late>… et ${lateTotal - items.length} autre(s) en retard</button></div>` : "";
    return `<details class="brief-group" open><summary>${icon(ic)} ${esc(label)} <span class="pm-tag">${type === "rdv" ? items.length : `${items.length} à faire`}</span></summary>${rows}${more}</details>`;
  }).join("");
  const empty = !els.length ? `<div class="muted" style="font-size:14px;padding:6px 0">Rien en retard, aucune échéance ni message urgent aujourd'hui.</div>` : "";
  return `<details class="card brief todo" ${open ? "open" : ""} data-todo-card>
    <summary class="brief-head"><strong class="grow">${icon("sun", "brief-sun")} <span style="text-transform:capitalize">${esc(dLabel)}</span></strong>
      <span class="pm-tag">${todo.length} à faire${totalMin ? ` · ${esc(fmtEstim(totalMin))}` : ""}</span></summary>
    ${empty}${groups}</details>`;
}

// Le brief du matin (to-do calculée par la session « assistants ») n'est plus affiché :
// jugé mal fait. Les digests « pour information » (Le Monde, Bluesky…) restent.
// Passer BRIEF_ENABLED à true pour le réafficher.
let BRIEF_ENABLED = false;
// Les digests (Le Monde, New York Times, Nature, Bluesky) ne sont plus affichés non plus.
let FILS_ENABLED = false;
function renderBrief() {
  const b = briefOf();
  if (!b) return "";
  if (!BRIEF_ENABLED) return FILS_ENABLED ? renderBriefFils(b) : "";
  const today = todayISO();
  const els = (b.elements || []).map((el) => ({ el, s: briefElementState(el), p: briefLabelParts(el) }));
  const nbDone = els.filter((x) => x.s.done).length;
  const restMin = els.reduce((a, x) => a + (x.s.done ? 0 : (Number(x.el.estimationMin) || 0)), 0);
  const pct = els.length ? Math.round((nbDone / els.length) * 100) : 0;
  const groups = BRIEF_GROUPS.map(([type, ic, label]) => {
    const items = els.filter((x) => (x.el.type || "") === type);
    if (!items.length) return "";
    // Les étapes d'un même processus (« X — 1/6 : … ») sont regroupées sous leur action.
    const clusters = {}, order = [];
    items.forEach((x) => { const k = x.p.parent ? "p:" + x.p.parent : "s:" + (x.el.id || Math.random()); if (!clusters[k]) { clusters[k] = []; order.push(k); } clusters[k].push(x); });
    const open = items.filter((x) => !x.s.done).length;
    const rows = order.map((k) => {
      const c = clusters[k];
      if (k[0] === "s") return briefRow(c[0].el, c[0].s);
      const done = c.filter((x) => x.s.done).length, min = c.reduce((a, x) => a + (x.s.done ? 0 : (Number(x.el.estimationMin) || 0)), 0);
      return `<details class="brief-cluster${done === c.length ? " done" : ""}"><summary><span class="brief-main"><strong>${esc(c[0].p.parent)}</strong> <span class="muted">· ${c.length} étapes</span></span>
          <span class="brief-meta"><span class="pm-tag">${done}/${c.length}</span>${min ? `<span class="brief-est">${esc(fmtEstim(min))}</span>` : ""}</span></summary>
        ${c.map((x) => briefRow(x.el, x.s, { sujet: `${x.p.step}. ${x.p.sujet}` })).join("")}</details>`;
    });
    // Les éléments faits passent en bas du groupe.
    const doneRows = [], openRows = [];
    rows.forEach((r, i) => { const c = clusters[order[i]]; (c.every((x) => x.s.done) ? doneRows : openRows).push(r); });
    return `<details class="brief-group" ${open ? "open" : ""}><summary>${icon(ic)} ${esc(label)} <span class="pm-tag">${open ? `${open} à faire` : "tout fait"}</span></summary>${openRows.join("")}${doneRows.join("")}</details>`;
  }).join("");
  return `<div class="card brief"><div class="brief-head"><strong class="grow">${icon("sun", "brief-sun")} ${esc(b.titre || "Aujourd'hui")}</strong>
      ${b.date && b.date !== today ? `<span class="muted" style="font-size:13px">brief du ${esc(fmtDate(b.date))}</span>` : ""}
      ${els.length ? `<span class="pm-tag">${nbDone}/${els.length} fait${nbDone > 1 ? "s" : ""}${restMin ? ` · ${esc(fmtEstim(restMin))} restantes` : ""}</span>` : (b.totalEstimeMin ? `<span class="pm-tag">${esc(fmtEstim(b.totalEstimeMin))} estimées</span>` : "")}</div>
    ${els.length ? `<div class="brief-bar"><div style="width:${pct}%"></div></div>` : ""}
    ${b.texte ? `<div class="brief-text">${esc(b.texte)}</div>` : ""}
    ${els.length && nbDone === els.length ? '<div class="brief-alldone">${icon("check-circle")} Tout est fait pour aujourd\'hui.</div>' : ""}
    ${groups}</div>${renderBriefFils(b)}`;
}
// Digests « pour information » sous le brief (fil Bluesky, presse…) : rien à
// traiter, jamais dans « À traiter ». `brief.fil` = fil Bluesky historique ;
// `brief.fils` = liste de digests { titre, icone, posts, auteurs, resume[], lien }.
function renderBriefFils(b) {
  const fils = [];
  if (b.fil) fils.push(Object.assign({ titre: "Fil Bluesky", icone: "", unite: "post", icn: "feather" }, b.fil));
  (Array.isArray(b.fils) ? b.fils : []).forEach((f) => { if (f) fils.push(f); });
  return fils.map(renderBriefFil).join("");
}
function renderBriefFil(fil) {
  if (!fil || !(fil.posts || (fil.resume && fil.resume.length))) return "";
  const lines = Array.isArray(fil.resume) ? fil.resume.filter(Boolean) : [];
  const unite = fil.unite || "article";
  const n = Number(fil.posts) || 0;
  return `<details class="card brief-fil"><summary>${fil.icone ? esc(fil.icone) : icon(fil.icn || "newspaper")} ${esc(fil.titre || "Digest")}${n ? ` · ${n} ${esc(unite)}${n > 1 ? "s" : ""}` : ""}${fil.auteurs ? ` de ${esc(String(fil.auteurs))} auteur${fil.auteurs > 1 ? "s" : ""}` : ""} <span class="muted">(pour information, rien à traiter)</span></summary>
    ${lines.length ? `<ul class="brief-fil-list">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : '<div class="muted" style="font-size:13px">Aucun résumé.</div>'}
    ${fil.lien ? `<div style="margin-top:6px"><a class="btn ghost small" href="${esc(fil.lien)}" target="_blank" rel="noopener">Ouvrir la source</a></div>` : ""}</details>`;
}
// État d'une ligne du brief d'après les données de l'app : événement traité ou
// ignoré, tâche terminée, rendez-vous passé.
function briefElementState(el) {
  if (el.type === "evenement") {
    const ev = eventsAll().find((e) => e.id === el.id);
    if (ev && eventStatut(ev) !== "nouveau") return { done: true, label: eventStatut(ev) === "traite" ? "Traité" : "Ignoré" };
    return { done: false, can: !!ev };
  }
  if (el.type === "rdv") {
    const r = state.rendezvous.find((x) => x.id === el.id);
    if (r && r.date && (r.date < todayISO() || (r.date === todayISO() && r.time && r.time < new Date().toTimeString().slice(0, 5)))) return { done: true, label: "Passé" };
    return { done: false, can: false };
  }
  const t = state.tasks.find((x) => x.id === el.id);
  if (t && taskDone(t)) return { done: true, label: "Terminée" };
  return { done: false, can: !!t };
}
// Coche directe depuis le brief : l'événement passe « traité », la tâche « terminée ».
function markBriefDone(type, id) {
  if (type === "evenement") { const ev = eventsAll().find((e) => e.id === id); if (ev) { recordClassement(ev, {}); setEventStatut(id, "traite"); } return; }
  const t = state.tasks.find((x) => x.id === id);
  if (t) { setTaskProgress(t, 100); save(); render(); }
}
function openBriefElement(type, id) {
  if (type === "evenement") { openEvent(id); return; }
  if (type === "rdv") { go("rendezvous"); return; }
  openTask(id);
}
// Page du message : si les filtres de l'onglet le cachent (déjà traité), on les élargit
// pour que Précédent / Suivant et le retour à la liste restent cohérents.
function openEvent(id) {
  const ev = eventsAll().find((e) => e.id === id);
  if (ev && eventFilter.statut && eventStatut(ev) !== eventFilter.statut) eventFilter.statut = "";
  openDetail("atraiter", id);
}
// Ouvre l'écran où vit la tâche (gestion du projet, sinon Tâches) et la met en évidence.
// La mise en évidence survit aux redessins qui suivent l'ouverture (chargements
// de fond) : elle est réappliquée pendant quelques secondes, le défilement une seule fois.
let focusTask = null;   // { id, until, scrolled }
function openTask(id) {
  const t = state.tasks.find((x) => x.id === id);
  if (!t) { go("tasks"); return; }
  openDetail("tasks", id);
}
function applyFocus(content) {
  if (!focusTask) return;
  if (Date.now() > focusTask.until) { focusTask = null; return; }
  const el = content.querySelector(`[data-task-card="${focusTask.id}"], [data-t="${focusTask.id}"]`);
  if (!el) return;
  const box = (el.closest && el.closest("tr, .kb-card, .row")) || el;
  if (box.classList) box.classList.add("flash");
  if (!focusTask.scrolled && box.scrollIntoView) {
    focusTask.scrolled = true;
    setTimeout(() => { try { box.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) {} }, 60);
  }
}

// ---- Import de tâches dans un projet (JSON ou CSV) ----
// Le CSV vient typiquement d'un tableau de suivi (Google Sheets / Excel) :
// Section ; Tâche ; Personne en charge ; Temps de réalisation (j) ; Date limite ; Avancement (%) ; Remarque ; Communication.
function parseCSV(text) {
  const lines = String(text || "").replace(/^\ufeff/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ";" : ",";
  const split = (line) => {
    const out = []; let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out.map((x) => x.trim());
  };
  return lines.map(split);
}
// Date au format ISO, jj/mm/aaaa, ou numéro de série Excel/Sheets. Sinon "".
function parseTaskDate(v) {
  if (v == null) return "";
  const s = String(v).trim();
  if (!s) return "";
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0];
  m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const n = Number(s.replace(",", "."));
  if (isFinite(n) && n > 40000 && n < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return "";
}
// Colonne reconnue à partir de son en-tête (sans accents ni casse).
// v157 : colonnes d'un plan de projet complet (ID, type, phase, responsable, durée en minutes, dates de
// début et de fin, dépendances par ID, livrable, statut, étiquettes), en plus du tableau de suivi simple.
function taskColumn(header) {
  const h = noAccents(header).replace(/[_\-]+/g, " ").trim();
  if (/^(id|cle|clef|ref|reference|key|identifiant)$/.test(h)) return "extKey";
  if (/^type/.test(h)) return "type";
  if (/^epic/.test(h)) return "epic";
  if (/^(section|phase|lot|etape|sprint)/.test(h)) return "section";
  if (/^tache|^titre|^intitule|^task|^nom$|^libelle/.test(h)) return "title";
  if (/en charge|responsable|assign|qui$|owner/.test(h)) return "assignee";
  if (/depend|predecesseur|bloque par|blocked/.test(h)) return "dependsOn";
  if (/livrable|deliverable|resultat attendu/.test(h)) return "deliverable";
  if (/^statut|^status|^etat/.test(h)) return "status";
  if (/label|etiquette|^tags?$/.test(h)) return "labels";
  if (/priorite|priority/.test(h)) return "priority";
  if (/date limite|echeance|deadline|date de fin|date fin|^fin$|^due/.test(h)) return "dueDate";
  if (/date de debut|date debut|^debut$|^start|commence/.test(h)) return "startDate";
  if (/avancement|progress|%/.test(h)) return "progress";
  if (/remarque|detail|precision/.test(h)) return "remark";
  if (/communication|note|commentaire|description/.test(h)) return "notes";
  if (/sec(onde)?s?\b/.test(h) && /duree|temps/.test(h)) return null;   // durée en secondes : redondante avec les minutes
  if (/estimation|minutes?|^min$|duree min|temps min/.test(h)) return "estimationMin";
  if (/temps|duree|jours/.test(h)) return "durationDays";
  return null;
}
const IMPORT_ME = /^(moi|me|gregory|gregory arbia|g arbia|greg)$/;
function importStatus(v) { const h = noAccents(v); if (/termin|fait|done|clos|close|fini/.test(h)) return "termine"; if (/en cours|progress|doing/.test(h)) return "enCours"; if (/attente|bloqu|wait|hold/.test(h)) return "enAttente"; return "aFaire"; }
function importPriority(v) { const h = noAccents(v); if (/haut|high|urgent|^1$|^p1$/.test(h)) return "haute"; if (/bas|low|^3$|^p3$/.test(h)) return "basse"; return "moyenne"; }
// Normalise une ligne (JSON ou CSV déjà mappée) en tâche du projet.
function normImportedTask(m, r) {
  const t = {
    id: uid(), title: String(r.title || "").trim(), status: r.status ? importStatus(r.status) : "aFaire", missionId: m.id,
    section: String(r.section || "").trim(), assignee: String(r.assignee || "").trim(),
    progress: 0, origin: "import", dueDate: parseTaskDate(r.dueDate), createdAt: Date.now(), priority: r.priority ? importPriority(r.priority) : "moyenne", labels: []
  };
  if (!t.title) return null;
  if (IMPORT_ME.test(noAccents(t.assignee))) t.assignee = "";   // moi : vide dans l'app
  const sd = parseTaskDate(r.startDate); if (sd) t.startDate = sd;
  const est = Number(String(r.estimationMin == null ? "" : r.estimationMin).replace(",", ".")); if (isFinite(est) && est > 0) t.estimationMin = Math.round(est);
  const ty = noAccents(r.type || ""); t.type = /jalon|milestone/.test(ty) || /^jalon\b/i.test(t.title) ? "jalon" : /bug|anomalie|defaut/.test(ty) ? "bug" : "tache";
  if (r.labels) t.labels = String(r.labels).split(/[;,|]/).map((x) => x.trim()).filter(Boolean);
  if (r.epic && !t.labels.length) t.labels.push(String(r.epic).trim());   // l'epic sert d'étiquette à défaut d'étiquettes
  if (r.extKey) { t.importKey = String(r.extKey).trim(); t._dependsOn = String(r.dependsOn || "").split(/[;,|]/).map((x) => x.trim()).filter(Boolean); }
  const deliverable = String(r.deliverable || "").trim(); if (deliverable) t.notes = "Livrable : " + deliverable;
  const remark = String(r.remark || "").trim();
  if (remark) t.title += " · " + remark;
  const notes = String(r.notes || "").trim();
  if (notes) t.notes = t.notes ? t.notes + "\n" + notes : notes;
  // « Temps de réalisation » : un nombre de jours, ou parfois une date (fin de
  // tâche saisie dans cette colonne) qui sert alors d'échéance.
  const dur = r.durationDays;
  if (dur != null && String(dur).trim() !== "") {
    const asDate = parseTaskDate(dur);
    const n = Number(String(dur).replace(",", "."));
    if (asDate && (!isFinite(n) || n > 40000)) { if (!t.dueDate) t.dueDate = asDate; }
    else if (isFinite(n) && n > 0) t.durationDays = n;
  }
  const p = Number(String(r.progress == null ? "" : r.progress).replace("%", "").replace(",", "."));
  if (isFinite(p) && p > 0) setTaskProgress(t, p <= 1 && String(r.progress).indexOf("%") === -1 && p !== 1 ? p * 100 : p);
  return t;
}
// Importe des tâches dans le projet. Renvoie { added, skipped }.
// Une tâche identique (même section, même intitulé, même échéance) déjà présente
// n'est pas dupliquée : on peut réimporter un tableau mis à jour sans risque.
function importTasksInto(m, text, fileName) {
  let rows = [];
  const isJson = /\.json$/i.test(fileName || "") || /^\s*[\[{]/.test(String(text || ""));
  if (isJson) {
    let data; try { data = JSON.parse(text); } catch (e) { throw new Error("Fichier JSON invalide."); }
    rows = Array.isArray(data) ? data : (data.tasks || []);
  } else {
    const lines = parseCSV(text);
    if (lines.length < 2) throw new Error("Le fichier CSV est vide.");
    const cols = lines[0].map(taskColumn);
    if (cols.indexOf("title") === -1) throw new Error("Aucune colonne « Tâche » trouvée dans l'en-tête.");
    rows = lines.slice(1).map((cells) => { const r = {}; cols.forEach((c, i) => { if (c && cells[i] != null && cells[i] !== "") r[c] = cells[i]; }); return r; });
  }
  const existing = {}, byKey = {};
  projectTasks(m).forEach((t) => { existing[(t.section || "") + "|" + (t.title || "") + "|" + (t.dueDate || "")] = 1; if (t.importKey) byKey[t.importKey] = t; });
  m.sections = m.sections || [];
  let added = 0, skipped = 0; const created = [];
  rows.forEach((r) => {
    const t = normImportedTask(m, r);
    if (!t) return;
    const key = t.section + "|" + t.title + "|" + t.dueDate;
    if (existing[key] || (t.importKey && byKey[t.importKey])) { skipped++; return; }
    existing[key] = 1; if (t.importKey) byKey[t.importKey] = t;
    if (t.section && m.sections.indexOf(t.section) === -1) m.sections.push(t.section);
    state.tasks.push(t); created.push(t); added++;
  });
  // Dépendances par identifiant du fichier (« Depend_de : INT-0.5;INT-0.6 ») → « bloquée par ».
  let liens = 0;
  created.forEach((t) => {
    const deps = t._dependsOn || []; delete t._dependsOn;
    const ids = deps.map((k) => byKey[k]).filter((d) => d && d.id !== t.id).map((d) => d.id);
    if (ids.length) { t.blockedBy = ids.filter((x, i, a) => a.indexOf(x) === i); liens += t.blockedBy.length; }
  });
  ensureTaskKeys();
  return { added, skipped, liens };
}
function importTasksClick(mid) {
  const m = findMission(mid); if (!m) return;
  const inp = document.createElement("input");
  inp.type = "file"; inp.accept = ".csv,.json,text/csv,application/json";
  inp.onchange = () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const res = importTasksInto(m, String(r.result), f.name);
        save(); render();
        toast(`${res.added} tâche(s) ajoutée(s)${res.liens ? ` · ${res.liens} dépendance(s)` : ""}${res.skipped ? ` · ${res.skipped} déjà présente(s)` : ""}`);
      } catch (e) { alert("Import impossible : " + e.message); }
    };
    r.readAsText(f);
  };
  inp.click();
}

// ---- Correspondance ----
// Lien Gmail ouvert dans la bonne boîte. « /u/0/ » désigne toujours le premier
// compte connecté dans le navigateur ; « ?authuser=adresse » cible le compte
// propriétaire du fil, quel que soit l'ordre de connexion.
function gmailLink(link, mailbox) {
  if (!link || !mailbox || String(link).indexOf("mail.google.com") === -1) return link || "";
  const m = String(link).match(/#(all|inbox|sent|search\/[^/]*)\/([A-Za-z0-9_-]+)$/);
  if (!m) return link;
  return "https://mail.google.com/mail/?authuser=" + encodeURIComponent(mailbox) + "#" + m[1] + "/" + m[2];
}
// Fils de discussion de toutes les boîtes, avec l'étiquette de la boîte.
function mailThreads() {
  const out = [];
  Object.keys(mailStore).forEach((k) => {
    const d = mailStore[k]; if (!d) return;
    const box = mailboxLabel(k);
    (d.threads || []).forEach((th) => out.push(Object.assign({ box, boxId: k, boxEmail: d.mailbox || "" }, th, { link: gmailLink(th.link, d.mailbox) })));
  });
  return out;
}
function mailboxLabel(id) {
  if (id === "main") { const d = mailStore.main; return (d && d.mailbox) || "Boîte principale"; }
  const b = (state.mailboxes || []).find((x) => x.id === id);
  return b ? (b.label || b.email) : id;
}
// Fils liés à un projet : mots-clés (titre par défaut) dans l'objet ou l'extrait,
// ou un participant parmi les adresses du projet / des contacts de sa société.
function projectMailEmails(m) {
  const set = {};
  String(m.mailEmails || "").split(/[,;\s]+/).forEach((e) => { e = e.trim().toLowerCase(); if (e && e.indexOf("@") > -1) set[e] = 1; });
  return set;
}
// Adresses des contacts de la société du projet : proposées, jamais imposées.
function companyEmailSuggestions(m) {
  const have = projectMailEmails(m);
  return state.contacts
    .filter((c) => m.companyId && c.companyId === m.companyId && c.email && !have[String(c.email).toLowerCase()])
    .map((c) => ({ email: String(c.email).toLowerCase(), name: contactName(c) }));
}
// Mes propres adresses (boîtes lues) : un fil ne doit jamais être rattaché à un
// projet parce que j'y figure.
function ownAddresses() {
  const set = {};
  Object.keys(mailStore).forEach((k) => { const d = mailStore[k]; if (d && d.mailbox) set[String(d.mailbox).toLowerCase()] = 1; });
  (state.mailboxes || []).forEach((b) => { if (b.email) set[String(b.email).toLowerCase()] = 1; });
  return set;
}
// Un mot-clé compte s'il apparaît comme mot entier (« feder » ne prend pas « fédération »).
function hasKeyword(hay, kw) {
  const esc = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(^|[^a-z0-9])" + esc + "($|[^a-z0-9])").test(hay);
}
function projectKeywords(m) {
  const src = String(m.mailKeywords || "").trim() || String(m.title || "");
  return src.split(",").map((k) => noAccents(k).trim()).filter((k) => k.length >= 3);
}
// Sans mots-clés explicites : les mots significatifs du titre (4 lettres et plus)
// doivent tous apparaître, dans n'importe quel ordre.
function projectTitleWords(m) {
  if (String(m.mailKeywords || "").trim()) return [];
  const w = noAccents(m.title || "").split(/[^a-z0-9]+/).filter((x) => x.length >= 4);
  return w.length >= 2 ? w : [];
}
// Un fil correspond automatiquement au projet si un mot-clé y figure (objet ou
// extrait) ou si un participant, autre que moi, est une adresse du projet.
function threadMatches(m, th) {
  const kws = projectKeywords(m), words = projectTitleWords(m), emails = projectMailEmails(m), mine = ownAddresses();
  const hay = noAccents((th.subject || "") + " " + (th.snippet || ""));
  if (kws.some((k) => hasKeyword(hay, k))) return true;
  if (words.length && words.every((w) => hasKeyword(hay, w))) return true;
  const from = (th.from || "").toLowerCase();
  if (!mine[from] && emails[from]) return true;
  return (th.people || []).some((p) => { const e = (p.email || "").toLowerCase(); return e && !mine[e] && emails[e]; });
}
// Classement explicite d'un fil : id de projet, "" pour « aucun », undefined si non classé.
const mailLinkOf = (id) => (state.mailLinks || {})[id];
function setMailLink(id, missionId) {
  state.mailLinks = state.mailLinks || {};
  if (missionId === undefined) delete state.mailLinks[id]; else state.mailLinks[id] = missionId;
}
// Fils du projet : ceux qu'on y a classés à la main, plus les suggestions
// automatiques (non classées ailleurs). `only` = "linked" | "suggested" | undefined.
function projectThreads(m, only) {
  const excluded = m.mailExclude || [];
  return mailThreads().filter((th) => {
    const link = mailLinkOf(th.id);
    if (link !== undefined) return link === m.id && only !== "suggested";
    if (only === "linked") return false;
    if (excluded.indexOf(th.id) > -1) return false;
    return threadMatches(m, th);
  }).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}
function renderProjectCourrier(m) {
  const linked = projectThreads(m, "linked");
  const suggested = projectThreads(m, "suggested");
  const anyIndex = mailThreads().length > 0;
  const emailEntries = (m.entries || []).filter((e) => e.kind === "email").sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const taskLinked = {};
  state.tasks.forEach((t) => { if (t.mailThreadId) taskLinked[t.mailThreadId] = 1; });
  const others = sortedMissions().filter((x) => x.id !== m.id);
  const row = (th, isLinked) => {
    const d = th.date ? new Date(th.date) : null;
    const when = d ? d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }) : "";
    const sub = [th.mine ? "📤 moi" : esc(th.fromName || th.from || ""), when, th.count > 1 ? `${th.count} messages` : null, `<span class="pm-tag">${esc(th.box)}</span>`].filter(Boolean).join(" · ");
    const sel = `<select class="mail-sel" data-mail-assign="${esc(th.id)}" data-m="${m.id}" title="Classer ce fil">
        ${isLinked ? "" : '<option value="" selected>Classer…</option>'}
        <option value="${m.id}" ${isLinked ? "selected" : ""}>✓ Ce projet</option>
        <option value="none">— Aucun projet</option>
        ${others.map((x) => `<option value="${x.id}">→ ${esc(x.title || "Sans titre")}</option>`).join("")}
      </select>`;
    return `<div class="row mail-row" style="cursor:default;border-left-color:${isLinked ? "var(--positive)" : (th.unread ? "var(--primary)" : "var(--line)")}">
      <span class="ic">✉️</span>
      <div class="grow"><div class="r-title">${th.unread ? '<span class="pm-tag mail-unread">● Non lu</span> ' : ""}${esc(th.subject)}${taskLinked[th.id] ? ' <span class="pm-tag">✅ tâche créée</span>' : ""}${isLinked ? "" : ' <span class="pm-tag">suggestion</span>'}</div>
        <div class="r-sub">${sub}</div>
        ${th.snippet ? `<div class="mail-snippet">${esc(th.snippet)}</div>` : ""}</div>
      <div class="mail-actions">
        ${sel}
        ${th.link ? `<a class="btn ghost small" href="${esc(th.link)}" target="_blank" rel="noopener">Ouvrir</a>` : ""}
        <button class="btn ghost small" data-mail-task="${esc(th.id)}" data-m="${m.id}" title="Créer une tâche à partir de ce mail">→ Tâche</button>
        <button class="btn ghost small" data-mail-entry="${esc(th.id)}" data-m="${m.id}" title="Ajouter à l'historique du projet">→ Historique</button>
      </div></div>`;
  };
  // Lu / non lu : état relevé dans Gmail au dernier passage du script (toutes les heures).
  const nbUnread = (arr) => arr.filter((th) => th.unread).length;
  const cnt = (arr) => `(${arr.length}${nbUnread(arr) ? ` · ${nbUnread(arr)} non lu${nbUnread(arr) > 1 ? "s" : ""}` : ""})`;
  const sugg = companyEmailSuggestions(m);
  const suggHtml = sugg.length
    ? `<div class="muted" style="font-size:13px;margin-top:6px">Contacts de ${esc(companyName(m.companyId))} : ${sugg.slice(0, 12).map((x) => `<button class="chip" data-mail-addemail="${esc(x.email)}" data-m="${m.id}" title="Ajouter ${esc(x.email)} aux adresses du projet">+ ${esc(x.name)}</button>`).join(" ")}${sugg.length > 12 ? ` <span>… (${sugg.length - 12} de plus)</span>` : ""}</div>`
    : "";
  const conf = `<div class="card" style="margin-bottom:12px">
      <label class="field"><span>Mots-clés (séparés par des virgules), cherchés comme mots entiers dans l'objet et l'extrait — à défaut, les mots du titre du projet</span>
        <input data-bind="missions|${m.id}|mailKeywords" data-rerender value="${esc(m.mailKeywords || "")}" placeholder="${esc(m.title || "mot-clé")}"/></label>
      <label class="field"><span>Adresses e-mail liées au projet (un fil est suggéré si l'une d'elles y participe)</span>
        <input data-bind="missions|${m.id}|mailEmails" data-rerender value="${esc(m.mailEmails || "")}" placeholder="prenom@client.fr, autre@partenaire.com"/></label>
      ${suggHtml}
      <div class="muted" style="font-size:13px;margin-top:8px">${Object.keys(projectMailEmails(m)).length} adresse(s) · ${projectKeywords(m).length} mot(s)-clé(s) · ${(state.mailboxes || []).length + 1} boîte(s) mail lue(s). Mes propres adresses ne comptent jamais comme critère.</div>
    </div>`;
  let body;
  if (!(window.DriveSync && DriveSync.isConnected())) body = '<div class="center-empty">Connecte-toi à Google Drive pour lire la correspondance.</div>';
  else if (!anyIndex) body = `<div class="center-empty">${mailLoading ? "Lecture des boîtes mail…" : "Aucun index de mails disponible.<br>Installe (ou mets à jour) le script « Mails » dans chaque boîte : il indexe les fils récents toutes les heures. Voir Relances → Boîtes mail."}</div>`;
  else body = `<div class="section-h">✓ Classés dans ce projet <span class="muted">${cnt(linked)}</span></div>
      ${linked.length ? `<div class="list">${linked.map((th) => row(th, true)).join("")}</div>` : '<div class="muted" style="padding:4px 2px;font-size:14px">Aucun fil classé pour l\'instant : confirme une suggestion ci-dessous avec « ✓ Ce projet ».</div>'}
      <div class="section-h">Suggestions <span class="muted">${cnt(suggested)}</span></div>
      <div class="muted" style="font-size:13px;margin-bottom:6px">Fils qui contiennent un mot-clé ou impliquent une adresse du projet. Classe chacun : ce projet, un autre projet, ou aucun.</div>
      ${suggested.length ? `<div class="list">${suggested.map((th) => row(th, false)).join("")}</div>` : '<div class="muted" style="padding:4px 2px;font-size:14px">Aucune suggestion : précise des mots-clés ou des adresses ci-dessus.</div>'}`;
  const manual = emailEntries.length
    ? `<div class="section-h">Mails notés dans l'historique <span class="muted">(${emailEntries.length})</span></div><div class="list">${emailEntries.map((e) => renderEntry(m.id, e)).join("")}</div>`
    : "";
  return `${conf}
    <div class="section-h">${icon("mail")} Correspondance <span class="muted">${cnt(linked.concat(suggested))}</span>
      <button class="btn ghost small" data-mail-refresh style="margin-left:8px">${mailLoading ? "…" : icon("refresh") + " Rafraîchir"}</button></div>
    <div class="muted" style="font-size:13px;margin:-4px 0 8px">« ● Non lu » = fil non lu dans Gmail au dernier passage du script (toutes les 15 minutes). Un mail lu depuis peut le rester jusqu'au passage suivant.</div>
    ${body}${manual}`;
}

// Cartes de l'historique : toutes fermées à l'ouverture de l'app ; l'état déplié ne vit que le temps de
// la session (jamais enregistré, jamais synchronisé).
const entryOpen = {};
function renderEntry(mid, e) {
  const k = kindMeta(e.kind), running = !!e.timerStartedAt;
  const urlLink = validURL(e.url) ? `<a class="btn ghost small" href="${esc(e.url)}" target="_blank" rel="noopener">↗ Ouvrir</a>` : (e.url ? '<span class="muted" style="font-size:13px">Lien invalide</span>' : "");
  const kindOpts = KINDS.map((x) => `<option value="${x.code}" ${x.code === e.kind ? "selected" : ""}>${x.ic} ${x.label}</option>`).join("");
  const isOpen = !!entryOpen[e.id];
  return `<div class="entry ${running ? "running" : ""} ${isOpen ? "open" : ""}">
    <div class="entry-head" data-toggle="${e.id}" data-m="${mid}">
      <span class="ic">${k.ic}</span>
      <div class="grow"><div class="r-title">${esc(e.title || k.label)}</div>
        <div class="r-sub">${k.label} · ${fmtDate(e.date)}${!running && entryElapsed(e) > 0 ? ` · ⏱ <span class="timer" data-entry-time="${e.id}">${fmtDuration(entryElapsed(e))}</span>` : ""}${running ? ' · <span class="entry-dot"></span> chrono en cours' : ""}</div></div>
      ${running ? `<div class="entry-big"><span class="timer running" data-entry-time="${e.id}">${fmtDuration(entryElapsed(e))}</span><button class="btn danger small" data-timer="${e.id}" data-m="${mid}">■ Arrêter</button></div>` : ""}
      <span class="muted">${isOpen ? "▾" : "▸"}</span></div>
    <div class="entry-body" style="display:${isOpen ? "block" : "none"}">
      <label class="field"><span>Type</span><select data-efield="kind" data-m="${mid}" data-e="${e.id}">${kindOpts}</select></label>
      <label class="field"><span>Titre</span><input data-efield="title" data-m="${mid}" data-e="${e.id}" value="${esc(e.title)}"/></label>
      <label class="field"><span>Date</span><input type="date" data-efield="date" data-m="${mid}" data-e="${e.id}" value="${esc(e.date || todayISO())}"/></label>
      <label class="field"><span>Détails</span><textarea data-efield="content" data-m="${mid}" data-e="${e.id}">${esc(e.content)}</textarea></label>
      <label class="field"><span>Lien (Gmail, Drive, Meet…)</span><input data-efield="url" data-m="${mid}" data-e="${e.id}" value="${esc(e.url)}" inputmode="url"/></label>
      <div class="field-b"><span>Temps passé ${running ? '<span style="color:#d23c3c">· chrono en cours</span>' : "(saisie manuelle possible)"}</span>
        <div class="inline" style="flex-wrap:wrap">
          <input type="number" min="0" step="1" style="width:74px" data-dur-h data-m="${mid}" data-e="${e.id}" value="${Math.floor(entryElapsed(e) / 3600)}"/><span class="muted">h</span>
          <input type="number" min="0" max="59" step="1" style="width:74px" data-dur-m data-m="${mid}" data-e="${e.id}" value="${Math.floor((entryElapsed(e) % 3600) / 60)}"/><span class="muted">min</span>
          <button class="btn ghost small" data-dur-add="-15" data-m="${mid}" data-e="${e.id}">−15</button>
          <button class="btn ghost small" data-dur-add="15" data-m="${mid}" data-e="${e.id}">+15</button>
          <button class="btn ghost small" data-dur-zero data-m="${mid}" data-e="${e.id}">Remettre à 0</button>
        </div>
        ${running && entryElapsed(e) > 8 * 3600 ? `<div style="color:#d23c3c;font-size:13px;margin-top:6px">⚠️ Chrono lancé depuis ${fmtDuration(entryElapsed(e))} — chrono probablement oublié : arrête-le puis corrige la durée ci-dessus.</div>` : ""}
      </div>
      <div class="inline" style="margin-top:6px">
        <button class="btn ${running ? "danger" : "secondary"} small" data-timer="${e.id}" data-m="${mid}">${running ? "■ Arrêter le chrono" : "▶ Démarrer le chrono"}</button>
        ${urlLink}<span class="grow"></span>
        <button class="btn ghost small" data-del-entry="${e.id}" data-m="${mid}">Supprimer</button></div>
    </div></div>`;
}

// ----------------------------- Contacts -----------------------------
function renderContacts() {
  if (view.detailId) return renderContactDetail(view.detailId);
  const items = [...state.contacts].sort((a, b) => contactName(a).localeCompare(contactName(b), "fr", { sensitivity: "base" }));
  const rows = items.map((c) => `<div class="row" data-open-contact="${c.id}" style="border-left-color:var(--activity)">
    <div class="grow"><div class="r-title">${esc(contactName(c))}</div>
      <div class="r-sub">${[esc(c.jobTitle), esc(c.organization)].filter(Boolean).join(" · ")}</div></div>
    <span class="badge aDemarrer">${contactCatLabel(c.category)}</span></div>`).join("");
  const sugg = contactSuggestions();
  const suggHtml = sugg.length ? `<details class="done-box" style="margin:0 0 14px" ${suggOpen ? "open" : ""} data-sugg-box><summary><span class="grow">Suggestions depuis tes mails</span><span class="muted">${sugg.length}</span></summary>
      <div class="card" style="padding:6px 12px"><div class="inline" style="gap:8px;flex-wrap:wrap;margin:4px 0 6px"><span class="grow muted" style="font-size:13px">Expéditeurs qui t'écrivent et ne sont pas encore dans tes contacts (organisation devinée d'après le domaine).</span>${sugg.length > 1 ? `<button class="btn secondary small" data-suggest-all>Tout ajouter (${sugg.length})</button>` : ""}</div>
      ${sugg.slice(0, 40).map((s) => `<div class="inline" style="padding:5px 0;gap:10px;flex-wrap:wrap"><span class="grow" style="min-width:160px"><strong>${esc(s.nom)}</strong> <span class="muted" style="font-size:12px">· ${esc(s.addr)}${orgFromDomain(s.addr) ? " · " + esc(orgFromDomain(s.addr)) : ""}</span></span><span class="muted" style="font-size:12px;white-space:nowrap">${s.n} message(s) · ${s.last ? fmtDateTimeISO(s.last).slice(0, 10) : ""}</span><button class="btn small" data-suggest-add="${esc(s.addr)}">Ajouter</button><button class="btn ghost small" data-suggest-ignore="${esc(s.addr)}" title="Ne plus proposer">✕</button></div>`).join("")}</div></details>` : "";
  const due = state.contacts.filter((c) => c.nextContactAt && c.nextContactAt <= todayISO());
  return `<div class="toolbar nowrap"><div class="page-title grow" style="margin:0">Contacts</div>
      <span class="tb-actions desk-only"><button class="btn secondary small" data-linkedin-import>${icon("download")} Importer LinkedIn</button><button class="btn secondary small" data-linkedin-help>${icon("users")} Signet LinkedIn</button><button class="btn" data-add-contact>+ Nouveau contact</button></span>
      ${moreMenu(`<button class="btn secondary small" data-linkedin-import>Importer LinkedIn</button><button class="btn secondary small" data-linkedin-help>Signet LinkedIn</button>`)}</div>
    ${due.length ? `<div class="card" style="margin-bottom:12px;padding:8px 12px"><div class="muted" style="font-size:12px;margin-bottom:4px">À relancer</div>${due.map((c) => `<div class="inline" style="padding:3px 0;gap:10px"><a href="#" data-open-contact-link="${c.id}" class="grow">${esc(contactName(c))}</a><span class="muted" style="font-size:12px">${fmtDate(c.nextContactAt)}</span></div>`).join("")}</div>` : ""}
    ${suggHtml}
    <div class="list">${items.length ? rows : '<div class="center-empty">Aucun contact.</div>'}</div>
    <button class="btn fab" data-add-contact>+</button>`;
}
function renderContactDetail(id) {
  const c = state.contacts.find((x) => x.id === id);
  if (!c) return renderContacts();
  const catOpts = CONTACT_CATS.map((x) => `<option value="${x.code}" ${x.code === c.category ? "selected" : ""}>${x.label}</option>`).join("");
  const F = (label, field, type) => `<label class="field"><span>${label}</span><input ${type ? `type="${type}"` : ""} data-bind="contacts|${c.id}|${field}" value="${esc(c[field])}"/></label>`;
  return `<button class="back" data-back>‹ Contacts</button>
    <div class="page-title">${esc(contactName(c))}</div>
    <div class="card">
      ${F("Prénom", "firstName")}${F("Nom", "lastName")}${F("Organisation", "organization")}${F("Fonction", "jobTitle")}
      <label class="field"><span>Catégorie</span><select data-bind="contacts|${c.id}|category" data-rerender>${catOpts}</select></label>
      <label class="field"><span>Société</span>${companySelect(`contacts|${c.id}|companyId`, c.companyId)}</label>
      ${F("Email", "email", "email")}${F("Téléphone", "phone", "tel")}${F("Adresse", "address")}${F("LinkedIn", "linkedIn")}
      ${F("IBAN (virements fournisseur)", "iban")}${F("BIC", "bic")}
      ${c.linkedInSince ? `<div class="muted" style="font-size:12px">Relation LinkedIn depuis le ${esc(fmtDate(c.linkedInSince))}${c.source ? " · source : " + esc(c.source) : ""}</div>` : ""}
      <label class="field"><span>Notes</span><textarea data-bind="contacts|${c.id}|notes">${esc(c.notes)}</textarea></label>
      ${correspondanceLink([c.email, c.phone], true) ? `<div style="margin-top:8px">${correspondanceLink([c.email, c.phone], true)}</div>` : ""}
    </div>
    ${contactRelationHtml(c)}
    ${state.deals.some((d) => d.contactId === c.id) ? `<div class="section-h">Fiches pipeline</div><div class="card" style="padding:4px 12px">${state.deals.filter((d) => d.contactId === c.id).map((d) => { const p = pipelineOf(d.pipelineId); return `<div class="inline" style="padding:5px 0;gap:10px"><a href="#" data-tl-open="pipelines|${d.id}" class="grow">${esc(d.title || "Fiche")}</a><span class="muted" style="font-size:12px">${p ? esc(p.name) + " · " + esc(stageOf(p, d.stageId).name) : ""}</span>${d.amount ? `<strong>${euros(d.amount)}</strong>` : ""}</div>`; }).join("")}</div>` : ""}
    <div style="margin-top:14px" class="inline"><button class="btn secondary small" data-deal-for-contact="${c.id}">+ Fiche pipeline</button><span class="grow"></span><button class="btn danger small" data-del-contact="${c.id}">Supprimer le contact</button></div>`;
}
let suggOpen = false;

// ----------------------------- CRM : pipelines, contacts enrichis, historique de relation -----------------------------
// Pipelines : des tableaux à étapes (opportunités, candidatures, partenariats…). Une « fiche » (deal)
// est reliée à un contact, une société, un projet, avec un montant et une date de clôture prévue.
const DEFAULT_PIPELINES = [
  ["pipe-opportunites", "Opportunités", [["Prospect"], ["Contact pris"], ["Proposition envoyée"], ["Négociation"], ["Gagnée", "won"], ["Perdue", "lost"]]],
  ["pipe-candidatures", "Candidatures", [["Repéré"], ["Contacté"], ["Entretien"], ["Offre"], ["Recruté", "won"], ["Refusé", "lost"]]],
  ["pipe-partenariats", "Partenariats", [["Idée"], ["Contact"], ["Discussion"], ["Accord signé", "won"], ["Abandonné", "lost"]]],
];
function seedPipelines() {
  let done = false;
  try { done = localStorage.getItem("op01_pipesSeeded") === "1"; } catch (e) {}
  if (done || state.pipelines.length) { try { localStorage.setItem("op01_pipesSeeded", "1"); } catch (e) {} return; }
  DEFAULT_PIPELINES.forEach(([id, name, stages], i) => state.pipelines.push({ id, name, stages: stages.map(([n, closed], j) => ({ id: id + "-" + (j + 1), name: n, closed: closed || "" })), sortIndex: i, createdAt: Date.now() }));
  try { localStorage.setItem("op01_pipesSeeded", "1"); } catch (e) {}
  storeState();
}
let pipelineTab = null;
const pipelineOf = (id) => state.pipelines.find((p) => p.id === id);
const currentPipeline = () => pipelineOf(pipelineTab) || state.pipelines[0] || null;
const dealsOf = (p) => state.deals.filter((d) => d.pipelineId === p.id);
const stageOf = (p, id) => (p.stages || []).find((s) => s.id === id) || p.stages[0];
const dealOpen = (d) => { const p = pipelineOf(d.pipelineId); return p ? !stageOf(p, d.stageId).closed : true; };
const daysSince = (iso) => iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)) : 0;
function moveDeal(d, stageId) {
  if (d.stageId === stageId) return;
  d.stageId = stageId; d.updatedAt = Date.now();
  (d.history = d.history || []).push({ stageId, at: new Date().toISOString() });
  save();
}
function newDeal(p, extra) {
  const d = Object.assign({ id: uid(), pipelineId: p.id, stageId: p.stages[0].id, title: "", contactId: null, companyId: null, missionId: null, amount: 0, closeDate: "", notes: "", history: [{ stageId: p.stages[0].id, at: new Date().toISOString() }], createdAt: Date.now(), updatedAt: Date.now() }, extra || {});
  state.deals.push(d); save();
  return d;
}
function renderPipelines() {
  if (view.detailId) return renderDealDetail(view.detailId);
  const p = currentPipeline();
  const tabs = [...state.pipelines].sort((a, b) => (a.sortIndex || 0) - (b.sortIndex || 0)).map((x) => `<button class="chip ${p && x.id === p.id ? "active" : ""}" data-pipe-tab="${x.id}">${esc(x.name)}${dealsOf(x).filter(dealOpen).length ? ` <span class="kb-count">${dealsOf(x).filter(dealOpen).length}</span>` : ""}</button>`).join("")
    + `<button class="chip" data-pipe-add title="Nouveau pipeline">+</button>`;
  const head = `<div class="toolbar nowrap"><div class="page-title grow" style="margin:0">Pipelines</div>
      ${p ? `<button class="btn" data-deal-add="${p.id}">+ Nouvelle fiche</button>` : ""}</div>
    <div class="chip-row" style="margin-bottom:12px">${tabs}</div>`;
  if (!p) return head + '<div class="center-empty">Aucun pipeline. Crée-en un avec « + ».</div>';
  const deals = dealsOf(p), open = deals.filter(dealOpen);
  const enCours = open.reduce((t, d) => t + (Number(d.amount) || 0), 0);
  const y = String(new Date().getFullYear());
  const won = deals.filter((d) => stageOf(p, d.stageId).closed === "won" && (d.history || []).some((h) => h.stageId === d.stageId && String(h.at).slice(0, 4) === y));
  const cols = p.stages.map((st, idx) => {
    const items = deals.filter((d) => stageOf(p, d.stageId).id === st.id).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const cards = items.map((d) => {
      const ct = d.contactId ? state.contacts.find((c) => c.id === d.contactId) : null;
      const last = (d.history || []).slice(-1)[0];
      return `<div class="kb-card deal-card" data-deal-card="${d.id}" style="border-left-color:${st.closed === "won" ? "var(--positive)" : st.closed === "lost" ? "#d23c3c" : "var(--primary)"}">
        <div class="kb-title-row"><span class="grow">${esc(d.title || "Sans titre")}</span>${d.amount ? `<strong style="white-space:nowrap">${euros(d.amount)}</strong>` : ""}</div>
        <div class="kb-meta">${ct ? esc(contactName(ct)) + (ct.organization ? " · " + esc(ct.organization) : "") : (d.companyId ? esc(companyName(d.companyId)) : '<span class="muted">sans contact</span>')}</div>
        <div class="kb-meta">${last ? `${daysSince(last.at)} j dans cette étape` : ""}${d.closeDate ? ` · échéance ${fmtDate(d.closeDate)}` : ""}</div>
        <div class="kb-actions"><button class="btn ghost small" data-open-deal="${d.id}">Ouvrir</button><span class="grow"></span>
          <button class="btn ghost small" data-deal-move="-1" data-d="${d.id}" ${idx === 0 ? "disabled" : ""} title="Étape précédente">‹</button>
          <button class="btn ghost small" data-deal-move="1" data-d="${d.id}" ${idx === p.stages.length - 1 ? "disabled" : ""} title="Étape suivante">›</button></div></div>`;
    }).join("");
    const tot = items.reduce((t, d) => t + (Number(d.amount) || 0), 0);
    return `<div class="kb-col" data-deal-col="${st.id}"><div class="kb-head"><span class="grow">${esc(st.name)}</span>${tot ? `<span class="muted" style="font-size:12px;margin-right:6px">${euros(tot)}</span>` : ""}<span class="kb-count">${items.length}</span></div>
      <div class="kb-body">${cards || '<div class="kb-empty">—</div>'}</div></div>`;
  }).join("");
  const stagesEdit = `<details style="margin-top:14px"><summary class="muted" style="cursor:pointer;font-size:13px">Étapes et réglages du pipeline « ${esc(p.name)} »</summary><div class="card" style="margin-top:8px">
      <label class="field"><span>Nom du pipeline</span><input data-pipe-name="${p.id}" value="${esc(p.name)}"/></label>
      ${p.stages.map((st, i) => `<div class="inline" style="padding:4px 0;gap:8px"><input class="grow" data-stage-name="${p.id}|${st.id}" value="${esc(st.name)}"/><select data-stage-closed="${p.id}|${st.id}" style="width:auto"><option value="" ${!st.closed ? "selected" : ""}>En cours</option><option value="won" ${st.closed === "won" ? "selected" : ""}>Gagné</option><option value="lost" ${st.closed === "lost" ? "selected" : ""}>Perdu</option></select><button class="btn ghost small" data-stage-up="${p.id}|${st.id}" ${i === 0 ? "disabled" : ""}>↑</button><button class="btn ghost small" data-stage-del="${p.id}|${st.id}" ${p.stages.length <= 2 ? "disabled" : ""}>✕</button></div>`).join("")}
      <div class="inline" style="margin-top:8px;gap:8px"><button class="btn secondary small" data-stage-add="${p.id}">+ Étape</button><span class="grow"></span><button class="btn danger small" data-pipe-del="${p.id}" ${deals.length ? "disabled title=\"Supprime d'abord ses fiches\"" : ""}>Supprimer le pipeline</button></div></div></details>`;
  return head + `<div class="card" style="margin-bottom:12px"><div class="inline" style="flex-wrap:wrap;gap:10px"><span class="grow"><strong>${open.length}</strong> fiche(s) en cours${enCours ? ` · <strong>${euros(enCours)}</strong> en jeu` : ""}</span><span class="muted" style="font-size:13px">${won.length} gagnée(s) en ${y}${won.length ? " · " + euros(won.reduce((t, d) => t + (Number(d.amount) || 0), 0)) : ""}</span></div></div>
    <div class="muted" style="font-size:12px;margin-bottom:10px">Glisse une fiche vers une autre étape, ou utilise ‹ ›.</div>
    <div class="kb-board kb-scroll" style="grid-template-columns:repeat(${p.stages.length}, minmax(190px, 1fr))">${cols}</div>${stagesEdit}
    <button class="btn fab" data-deal-add="${p.id}">+</button>`;
}
function renderDealDetail(id) {
  const d = state.deals.find((x) => x.id === id);
  if (!d) { view.detailId = null; return renderPipelines(); }
  const p = pipelineOf(d.pipelineId) || state.pipelines[0];
  const pipeOpts = state.pipelines.map((x) => `<option value="${x.id}" ${x.id === d.pipelineId ? "selected" : ""}>${esc(x.name)}</option>`).join("");
  const stOpts = (p ? p.stages : []).map((s) => `<option value="${s.id}" ${s.id === d.stageId ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  const ctOpts = ['<option value="">Aucun</option>'].concat([...state.contacts].sort((a, b) => contactName(a).localeCompare(contactName(b), "fr")).map((c) => `<option value="${c.id}" ${c.id === d.contactId ? "selected" : ""}>${esc(contactName(c))}${c.organization ? " · " + esc(c.organization) : ""}</option>`)).join("");
  const ct = d.contactId ? state.contacts.find((c) => c.id === d.contactId) : null;
  const hist = (d.history || []).slice().reverse().map((h) => `<div class="inline" style="padding:3px 0;font-size:13px;gap:10px"><span class="muted" style="white-space:nowrap">${fmtDateTimeISO(h.at)}</span><span>→ ${esc(p ? stageOf(p, h.stageId).name : h.stageId)}</span></div>`).join("");
  return `<button class="back" data-back-deal>‹ ${esc(p ? p.name : "Pipelines")}</button>
    <div class="page-title">${esc(d.title || "Nouvelle fiche")}</div>
    <div class="card">
      <label class="field"><span>Intitulé</span><input data-bind="deals|${d.id}|title" value="${esc(d.title)}"/></label>
      <label class="field"><span>Pipeline</span><select data-deal-pipe="${d.id}">${pipeOpts}</select></label>
      <label class="field"><span>Étape</span><select data-deal-stage="${d.id}">${stOpts}</select></label>
      <label class="field"><span>Contact</span><select data-bind="deals|${d.id}|contactId" data-rerender>${ctOpts}</select></label>
      <label class="field"><span>Société (la mienne)</span>${companySelect(`deals|${d.id}|companyId`, d.companyId)}</label>
      <label class="field"><span>Projet lié</span>${missionSelect(`deals|${d.id}|missionId`, d.missionId)}</label>
      <label class="field"><span>Montant (€ HT)</span><input type="number" data-bind="deals|${d.id}|amount" value="${d.amount || 0}"/></label>
      <label class="field"><span>Clôture prévue</span><input type="date" data-bind="deals|${d.id}|closeDate" value="${esc(d.closeDate || "")}"/></label>
      <label class="field"><span>Notes</span><textarea data-bind="deals|${d.id}|notes">${esc(d.notes)}</textarea></label>
    </div>
    <div class="section-h">Parcours</div><div class="card" style="padding:6px 12px">${hist || '<div class="muted">—</div>'}</div>
    ${ct ? `<div class="section-h">Relation avec ${esc(contactName(ct))} <span class="muted"><button class="btn ghost small" data-open-contact="${ct.id}">Fiche contact</button></span></div>${timelineHtml(contactTimeline(ct).slice(0, 20))}` : ""}
    <div style="margin-top:18px"><button class="btn danger small" data-del-deal="${d.id}">Supprimer la fiche</button></div>`;
}
function wirePipelines(c) {
  c.querySelectorAll("[data-pipe-tab]").forEach((b) => b.onclick = () => { pipelineTab = b.dataset.pipeTab; render(); });
  const pAdd = c.querySelector("[data-pipe-add]"); if (pAdd) pAdd.onclick = () => { const name = prompt("Nom du nouveau pipeline :", "Nouveau pipeline"); if (!name) return; const id = "pipe-" + uid(); state.pipelines.push({ id, name: name.trim(), stages: [{ id: id + "-1", name: "À faire", closed: "" }, { id: id + "-2", name: "En cours", closed: "" }, { id: id + "-3", name: "Terminé", closed: "won" }], sortIndex: state.pipelines.length, createdAt: Date.now() }); pipelineTab = id; save(); render(); };
  c.querySelectorAll("[data-deal-add]").forEach((b) => b.onclick = () => { const p = pipelineOf(b.dataset.dealAdd); if (!p) return; const d = newDeal(p); openDetail("pipelines", d.id); });
  c.querySelectorAll("[data-open-deal]").forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); openDetail("pipelines", b.dataset.openDeal); });
  c.querySelectorAll("[data-deal-move]").forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); const d = state.deals.find((x) => x.id === b.dataset.d); const p = d && pipelineOf(d.pipelineId); if (!p) return; const i = p.stages.findIndex((s) => s.id === stageOf(p, d.stageId).id); const j = Math.max(0, Math.min(p.stages.length - 1, i + Number(b.dataset.dealMove))); if (j !== i) { moveDeal(d, p.stages[j].id); render(); } });
  wireBoardDnD(c, "data-deal-card", "data-deal-col",
    (id) => { const d = state.deals.find((x) => x.id === id); return d ? (d.title || "Fiche") : null; },
    (id) => { const d = state.deals.find((x) => x.id === id); return d ? d.stageId : ""; },
    (id, code) => { const d = state.deals.find((x) => x.id === id); if (d) { moveDeal(d, code); render(); } });
  const back = c.querySelector("[data-back-deal]"); if (back) back.onclick = () => { view.detailId = null; render(); };
  c.querySelectorAll("[data-deal-pipe]").forEach((s) => s.onchange = () => { const d = state.deals.find((x) => x.id === s.dataset.dealPipe); const p = pipelineOf(s.value); if (!d || !p) return; d.pipelineId = p.id; moveDeal(d, p.stages[0].id); pipelineTab = p.id; render(); });
  c.querySelectorAll("[data-deal-stage]").forEach((s) => s.onchange = () => { const d = state.deals.find((x) => x.id === s.dataset.dealStage); if (d) { moveDeal(d, s.value); render(); } });
  c.querySelectorAll("[data-del-deal]").forEach((b) => b.onclick = () => { if (!confirm("Supprimer cette fiche ?")) return; state.deals = state.deals.filter((x) => x.id !== b.dataset.delDeal); save(); view.detailId = null; render(); });
  c.querySelectorAll("[data-pipe-name]").forEach((el) => el.onchange = () => { const p = pipelineOf(el.dataset.pipeName); if (p) { p.name = el.value.trim() || p.name; save(); render(); } });
  c.querySelectorAll("[data-stage-name]").forEach((el) => el.onchange = () => { const [pid, sid] = el.dataset.stageName.split("|"); const p = pipelineOf(pid); const st = p && p.stages.find((s) => s.id === sid); if (st) { st.name = el.value.trim() || st.name; save(); render(); } });
  c.querySelectorAll("[data-stage-closed]").forEach((el) => el.onchange = () => { const [pid, sid] = el.dataset.stageClosed.split("|"); const p = pipelineOf(pid); const st = p && p.stages.find((s) => s.id === sid); if (st) { st.closed = el.value; save(); render(); } });
  c.querySelectorAll("[data-stage-up]").forEach((b) => b.onclick = () => { const [pid, sid] = b.dataset.stageUp.split("|"); const p = pipelineOf(pid); if (!p) return; const i = p.stages.findIndex((s) => s.id === sid); if (i > 0) { const t = p.stages[i - 1]; p.stages[i - 1] = p.stages[i]; p.stages[i] = t; save(); render(); } });
  c.querySelectorAll("[data-stage-del]").forEach((b) => b.onclick = () => { const [pid, sid] = b.dataset.stageDel.split("|"); const p = pipelineOf(pid); if (!p || p.stages.length <= 2) return; const used = state.deals.filter((d) => d.pipelineId === pid && d.stageId === sid).length; if (used && !confirm(`${used} fiche(s) sont dans cette étape : elles passeront dans la première étape. Continuer ?`)) return; p.stages = p.stages.filter((s) => s.id !== sid); state.deals.forEach((d) => { if (d.pipelineId === pid && d.stageId === sid) d.stageId = p.stages[0].id; }); save(); render(); });
  c.querySelectorAll("[data-stage-add]").forEach((b) => b.onclick = () => { const p = pipelineOf(b.dataset.stageAdd); if (!p) return; p.stages.push({ id: p.id + "-" + uid(), name: "Nouvelle étape", closed: "" }); save(); render(); });
  c.querySelectorAll("[data-pipe-del]").forEach((b) => b.onclick = () => { const p = pipelineOf(b.dataset.pipeDel); if (!p || dealsOf(p).length) return; if (!confirm(`Supprimer le pipeline « ${p.name} » ?`)) return; state.pipelines = state.pipelines.filter((x) => x.id !== p.id); pipelineTab = null; save(); render(); });
}
// ---- Contacts : suggestions depuis les mails, enrichissement, LinkedIn ----
const GENERIC_DOMAINS = /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|orange|wanadoo|free|sfr|laposte|icloud|me|mac|protonmail|proton|bbox|neuf|aol)\./i;
const NOISE_ADDR = /no-?reply|ne-?pas-?repondre|notification|newsletter|mailer|daemon|bounce|marketing|info@|news@|contact@|support@|service@|hello@|team@|alert|noreply|billing|facture|invoice|comms?\.|email\.|mail\.|reply\./i;
function orgFromDomain(addr) {
  const dom = String(addr || "").split("@")[1] || ""; if (!dom || GENERIC_DOMAINS.test(dom)) return "";
  const base = dom.replace(/\.(com|fr|net|org|io|co|eu|ai|app|dev|info)(\.[a-z]{2})?$/i, "").split(".").pop();
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : "";
}
function splitName(full) {
  const parts = String(full || "").replace(/[<>"]/g, "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };
  // « ARBIA Grégory » (nom en capitales d'abord) → prénom Grégory
  if (parts[0] === parts[0].toUpperCase() && parts[1] !== parts[1].toUpperCase()) return { firstName: parts.slice(1).join(" "), lastName: parts[0] };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}
function ownAddresses() {
  const out = new Set(state.mailboxes.map((b) => String(b.email || "").toLowerCase()).filter(Boolean));
  const acc = window.DriveSync && DriveSync.account && DriveSync.account(); if (acc) out.add(String(acc).toLowerCase());
  return out;
}
function contactSuggestions() {
  const known = new Set(state.contacts.map((c) => String(c.email || "").toLowerCase()).filter(Boolean));
  const own = ownAddresses(), ignored = state.contactIgnore || {};
  const by = {};
  eventsAll().forEach((e) => {
    if (e.source && e.source !== "mail") return;
    const addr = String((e.expediteur && e.expediteur.adresse) || "").toLowerCase().trim(); if (!addr || !addr.includes("@")) return;
    if (known.has(addr) || own.has(addr) || ignored[addr] || NOISE_ADDR.test(addr)) return;
    const nom = String((e.expediteur && e.expediteur.nom) || "").trim();
    if (!nom || nom.includes("@") || /newsletter|team|équipe|equipe|service|support|no.?reply/i.test(nom)) return;
    const b = by[addr] = by[addr] || { addr, nom, n: 0, last: "", comptes: {} };
    b.n++; if ((e.recu_le || "") > b.last) b.last = e.recu_le || ""; if (e.compte) b.comptes[e.compte] = 1;
  });
  return Object.values(by).filter((b) => b.n >= 2 || (b.last && daysSince(b.last) <= 30)).sort((a, b) => b.n - a.n || b.last.localeCompare(a.last));
}
function addContactFrom(s, extra) {
  const { firstName, lastName } = splitName(s.nom);
  const x = Object.assign({ id: uid(), firstName, lastName, organization: orgFromDomain(s.addr), jobTitle: "", email: s.addr || "", phone: "", address: "", linkedIn: "", category: "prospect", notes: "", companyId: null, source: "gmail", createdAt: Date.now() }, extra || {});
  state.contacts.push(x); save();
  return x;
}
// Enrichissement depuis la signature du dernier mail reçu de ce contact (Gmail relié) : téléphone,
// fonction, organisation, LinkedIn. Seuls les champs vides sont remplis.
function parseSignature(text, c) {
  const t = String(text || "").replace(/\r/g, "").replace(/[ \t]+/g, " ");
  const out = {};
  const ph = /(?:\+33\s?[1-9]|0[1-9])(?:[\s.-]?\d{2}){4}/.exec(t); if (ph) out.phone = ph[0].replace(/[\s.-]/g, " ").trim();
  const li = /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[\w\-%]+\/?/i.exec(t); if (li) out.linkedIn = li[0];
  const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
  const nm = normName(contactName(c)), first = normName(c.firstName), last = normName(c.lastName);
  let i = lines.findIndex((l) => { const n = normName(l); return n && nm && (n === nm || (first && last && n.indexOf(first) > -1 && n.indexOf(last) > -1 && n.length <= nm.length + 30)); });
  if (i > -1) {
    const next = lines.slice(i + 1, i + 5).filter((l) => !/@|https?:|\+33|^0[1-9]|^t[ée]l|^mob|^port|^www\./i.test(l) && l.length <= 80);
    if (next[0]) { const m = /^(.+?)\s+(?:chez|@|-|–|\||,)\s+(.+)$/.exec(next[0]); if (m) { out.jobTitle = m[1].trim(); out.organization = m[2].trim(); } else out.jobTitle = next[0]; }
    if (!out.organization && next[1] && !/^\d/.test(next[1]) && next[1].length <= 60) out.organization = next[1];
  }
  const tel = /(?:t[ée]l[ée]phone|t[ée]l|mobile|portable|mob)\s*[.:]?\s*((?:\+33\s?[1-9]|0[1-9])(?:[\s.-]?\d{2}){4})/i.exec(t); if (tel) out.phone = tel[1].replace(/[\s.-]/g, " ").trim();
  return out;
}
function applyEnrichment(c, found) {
  const filled = [];
  ["phone", "jobTitle", "organization", "linkedIn"].forEach((k) => { if (found[k] && !c[k]) { c[k] = found[k]; filled.push(k); } });
  c.enrichedAt = Date.now(); save();
  return filled;
}
async function enrichContact(c) {
  if (!c.email) throw new Error("Ce contact n'a pas d'adresse e-mail.");
  // Boîte principale d'abord, puis les boîtes supplémentaires reliées (Icarus, Majandco…) :
  // le contact a pu n'écrire qu'à l'une d'elles.
  const q = `from:${c.email} -in:sent`;
  const boxes = [null].concat((DriveSync.gmailAccounts ? DriveSync.gmailAccounts() : []).filter((e) => DriveSync.gmailAccountValid && DriveSync.gmailAccountValid(e)));
  let res = [];
  for (const box of boxes) {
    try { res = (await DriveSync.searchMails(q, 3, box)).map((m) => Object.assign(m, { box })); } catch (e) { res = []; }
    if (res.length) break;
  }
  if (!res.length) return { filled: [], found: {}, none: true };
  let found = {};
  for (const m of res.slice(0, 2)) {
    const full = await DriveSync.readMailById(m.id, m.box);
    const text = full.text || String(full.html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|li)>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
    const f = parseSignature(text, c);
    Object.keys(f).forEach((k) => { if (!found[k]) found[k] = f[k]; });
    if (found.phone && found.jobTitle) break;
  }
  return { filled: applyEnrichment(c, found), found };
}
// LinkedIn : un signet (bookmarklet) lit le profil ouvert dans le navigateur et ouvre l'app avec ses champs.
function linkedinBookmarklet() {
  const base = location.origin + location.pathname;
  const code = `(function(){var t=document.title.replace(/\\s*\\|\\s*LinkedIn\\s*$/,'');var h=document.querySelector('h1');var n=h?h.textContent.trim():t.split(' - ')[0];var d=document.querySelector('meta[property="og:description"]');var hl=t.indexOf(' - ')>-1?t.slice(t.indexOf(' - ')+3):'';var m=document.querySelector('.text-body-medium');if(m&&m.textContent.trim())hl=m.textContent.trim();var loc=document.querySelector('.text-body-small.inline');window.open('${base}?addContact='+encodeURIComponent(JSON.stringify({nom:n,titre:hl,url:location.href.split('?')[0],desc:d?d.content:'',lieu:loc?loc.textContent.trim():''})),'_blank');})();`;
  return "javascript:" + encodeURIComponent(code);
}
function handleAddContactParam() {
  let raw = null;
  try { const u = new URL(location.href); raw = u.searchParams.get("addContact"); if (raw) { u.searchParams.delete("addContact"); history.replaceState(null, "", u.pathname + (u.search || "") + u.hash); } } catch (e) {}
  if (!raw) return false;
  let p; try { p = JSON.parse(raw); } catch (e) { return false; }
  const { firstName, lastName } = splitName(String(p.nom || "").replace(/\s*\(.*?\)\s*/g, " "));
  let jobTitle = String(p.titre || "").trim(), organization = "";
  const m = /^(.*?)\s+(?:chez|at|@)\s+(.+)$/i.exec(jobTitle); if (m) { jobTitle = m[1].trim(); organization = m[2].trim(); }
  if (!organization) { const me = /Exp[ée]rience\s*:\s*([^·\n]+)/i.exec(String(p.desc || "")); if (me) organization = me[1].trim(); }
  if (!organization && p.org) organization = String(p.org).trim();
  const email = String(p.email || "").trim().toLowerCase(), phone = String(p.telephone || "").trim();
  const extras = [p.site ? "Site : " + p.site : "", p.twitter ? "X/Twitter : " + p.twitter : "", p.anniversaire ? "Anniversaire : " + p.anniversaire : "", p.degre ? "LinkedIn : " + p.degre : ""].filter(Boolean).join("\n");
  const existing = state.contacts.find((c) => (p.url && c.linkedIn && c.linkedIn.replace(/\/$/, "") === String(p.url).replace(/\/$/, "")) || (email && String(c.email || "").toLowerCase() === email))
    || findExistingContact({ firstName, lastName, linkedIn: p.url, email });
  const c = existing || { id: uid(), firstName, lastName, organization, jobTitle, email, phone, address: String(p.lieu || ""), linkedIn: String(p.url || ""), category: "prospect", notes: extras, companyId: null, source: "linkedin", createdAt: Date.now() };
  if (!existing) state.contacts.push(c);
  else {
    if (!c.jobTitle) c.jobTitle = jobTitle; if (!c.organization) c.organization = organization; if (!c.email) c.email = email; if (!c.phone) c.phone = phone;
    if (!c.linkedIn) c.linkedIn = String(p.url || ""); if (!c.address) c.address = String(p.lieu || "");
    if (extras && !(c.notes || "").includes(extras)) c.notes = (c.notes ? c.notes + "\n" : "") + extras;
  }
  save(); view = { section: "contacts", detailId: c.id };
  toast(existing ? "Contact déjà présent : fiche complétée" : "Contact ajouté depuis LinkedIn" + (email || phone ? " avec ses coordonnées" : ""));
  return true;
}

// ---- Import de l'export LinkedIn (fichier « Connections.csv », seul ou dans l'archive ZIP de LinkedIn) ----
// Colonnes LinkedIn : First Name, Last Name, URL, Email Address, Company, Position, Connected On.
// Le fichier commence par quelques lignes de notes : l'en-tête est repéré par « First Name ».
function parseLinkedInConnections(text) {
  const raw = String(text || "").replace(/^\ufeff/, "").replace(/\r/g, "");
  const lines = raw.split("\n");
  const hi = lines.findIndex((l) => /^"?First Name"?\s*,/i.test(l));
  if (hi < 0) throw new Error("Ce fichier n'est pas l'export « Connections.csv » de LinkedIn (en-tête « First Name » introuvable).");
  const rows = parseCSV(lines.slice(hi).join("\n"));
  const head = rows[0].map((h) => h.toLowerCase().trim());
  const col = (name) => head.indexOf(name.toLowerCase());
  const iF = col("First Name"), iL = col("Last Name"), iU = col("URL"), iE = col("Email Address"), iC = col("Company"), iP = col("Position"), iD = col("Connected On");
  const out = [];
  rows.slice(1).forEach((r) => {
    const firstName = (r[iF] || "").trim(), lastName = (r[iL] || "").trim();
    if (!firstName && !lastName) return;
    out.push({ firstName, lastName, linkedIn: (r[iU] || "").trim(), email: (r[iE] || "").trim().toLowerCase(), organization: (r[iC] || "").trim(), jobTitle: (r[iP] || "").trim(), connectedOn: parseLinkedInDate((r[iD] || "").trim()) });
  });
  return out;
}
const LI_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12, janv: 1, févr: 2, fevr: 2, mars: 3, avr: 4, mai: 5, juin: 6, juil: 7, août: 8, aout: 8, sept: 9, déc: 12 };
function parseLinkedInDate(s) {   // « 12 May 2024 » ou « 12 mai 2024 »
  const m = /^(\d{1,2})\s+([A-Za-zéûô.]+)\s+(\d{4})$/.exec(s); if (!m) return "";
  const mo = LI_MONTHS[m[2].toLowerCase().replace(".", "").slice(0, 4)] || LI_MONTHS[m[2].toLowerCase().replace(".", "").slice(0, 3)];
  return mo ? `${m[3]}-${String(mo).padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
}
// Rapprochement avec les contacts existants : même lien LinkedIn, même e-mail, sinon même prénom + nom.
function findExistingContact(c) {
  const url = String(c.linkedIn || "").replace(/\/$/, "").toLowerCase(), em = String(c.email || "").toLowerCase(), nm = normName(`${c.firstName} ${c.lastName}`);
  return state.contacts.find((x) => (url && String(x.linkedIn || "").replace(/\/$/, "").toLowerCase() === url) || (em && String(x.email || "").toLowerCase() === em) || (nm && normName(`${x.firstName} ${x.lastName}`) === nm)) || null;
}
function importLinkedInConnections(list, opts) {
  opts = opts || {};
  let added = 0, completed = 0;
  list.forEach((c) => {
    const ex = findExistingContact(c);
    if (ex) {
      let ch = false;
      ["linkedIn", "email", "organization", "jobTitle"].forEach((k) => { if (c[k] && !ex[k]) { ex[k] = c[k]; ch = true; } });
      if (c.connectedOn && !ex.linkedInSince) { ex.linkedInSince = c.connectedOn; ch = true; }
      if (ch) completed++;
      return;
    }
    if (opts.skipEmpty && !c.organization && !c.jobTitle) return;
    state.contacts.push({ id: uid(), firstName: c.firstName, lastName: c.lastName, organization: c.organization, jobTitle: c.jobTitle, email: c.email, phone: "", address: "", linkedIn: c.linkedIn, category: opts.category || "prospect", notes: "", companyId: null, source: "linkedin-export", linkedInSince: c.connectedOn || "", createdAt: Date.now() });
    added++;
  });
  if (added || completed) save();
  return { added, completed };
}
// Lecture d'un fichier de l'archive ZIP LinkedIn sans bibliothèque : répertoire central puis
// décompression « deflate » native du navigateur (DecompressionStream).
async function readZipEntry(buffer, nameRe) {
  const u8 = new Uint8Array(buffer), dv = new DataView(buffer);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
  if (eocd < 0) throw new Error("Archive ZIP non reconnue.");
  const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  const td = new TextDecoder("utf-8");
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = td.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + elen + clen;
    if (!nameRe.test(name)) continue;
    const lnlen = dv.getUint16(off + 26, true), lelen = dv.getUint16(off + 28, true), start = off + 30 + lnlen + lelen;
    const data = u8.subarray(start, start + csize);
    if (method === 0) return { name, text: td.decode(data) };
    if (method !== 8) throw new Error("Compression ZIP non gérée (" + method + ").");
    const ds = new DecompressionStream("deflate-raw");
    const out = await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer();
    return { name, text: td.decode(new Uint8Array(out)) };
  }
  return null;
}
async function linkedInTextFromFile(file) {
  const isZip = /\.zip$/i.test(file.name) || file.type === "application/zip";
  if (!isZip) return await file.text();
  const entry = await readZipEntry(await file.arrayBuffer(), /(^|\/)Connections\.csv$/i);
  if (!entry) throw new Error("L'archive ne contient pas « Connections.csv ». Vérifie que tu as demandé l'export des relations à LinkedIn.");
  return entry.text;
}
function linkedInImportDialog() {
  showModal(`<div class="modal-head"><strong class="grow">Importer mes relations LinkedIn</strong><button class="btn ghost small" data-modal-close>${icon("x")}</button></div>
    <p style="font-size:14px">LinkedIn → Préférences → Confidentialité des données → <strong>Obtenir une copie de vos données</strong> → cocher « Relations ». Le fichier arrive par mail sous 24 h. Dépose ici l'archive <strong>.zip</strong> reçue, ou le fichier <strong>Connections.csv</strong> qu'elle contient.</p>
    <label class="field"><span>Fichier</span><input type="file" id="liFile" accept=".zip,.csv,application/zip,text/csv"/></label>
    <label class="field"><span>Catégorie des nouveaux contacts</span><select id="liCat">${CONTACT_CATS.map((x) => `<option value="${x.code}" ${x.code === "prospect" ? "selected" : ""}>${x.label}</option>`).join("")}</select></label>
    <label class="inline-check"><input type="checkbox" id="liSkipEmpty"/> Ignorer les relations sans entreprise ni fonction</label>
    <div id="liPreview" class="muted" style="font-size:13px;margin-top:8px"></div>
    <div class="inline" style="margin-top:12px;gap:8px"><span class="grow"></span><button class="btn" id="liGo" disabled>Importer</button></div>`);
  document.querySelectorAll("[data-modal-close]").forEach((b) => b.onclick = closeModal);
  let list = null;
  const prev = document.getElementById("liPreview"), go = document.getElementById("liGo"), skip = document.getElementById("liSkipEmpty");
  const refresh = () => {
    if (!list) return;
    const kept = skip.checked ? list.filter((c) => c.organization || c.jobTitle) : list;
    const ex = kept.filter((c) => findExistingContact(c)).length;
    prev.textContent = `${list.length} relation(s) dans le fichier · ${kept.length - ex} nouvelle(s) à créer · ${ex} déjà dans tes contacts (complétées si des champs manquent)`;
    go.disabled = !kept.length; go.textContent = `Importer ${kept.length - ex} contact(s)`;
  };
  document.getElementById("liFile").onchange = async (ev) => {
    const f = ev.target.files && ev.target.files[0]; if (!f) return;
    prev.textContent = "Lecture…";
    try { list = parseLinkedInConnections(await linkedInTextFromFile(f)); refresh(); }
    catch (e) { list = null; go.disabled = true; prev.textContent = "Lecture impossible : " + (e.message || e); }
  };
  skip.onchange = refresh;
  go.onclick = () => {
    if (!list) return;
    const r = importLinkedInConnections(list, { category: document.getElementById("liCat").value, skipEmpty: skip.checked });
    closeModal(); toast(`${r.added} contact(s) ajouté(s)${r.completed ? `, ${r.completed} complété(s)` : ""}`); render();
  };
}
// ---- Historique de relation ----
function contactMatchesEvent(c, e) {
  const addr = String((e.expediteur && e.expediteur.adresse) || "").toLowerCase();
  if (c.email && addr && addr === String(c.email).toLowerCase()) return true;
  const nm = normName(contactName(c)), en = normName((e.expediteur && e.expediteur.nom) || "");
  return !!(nm && en && nm.length >= 6 && (en === nm || (normName(c.firstName) && normName(c.lastName) && en.indexOf(normName(c.firstName)) > -1 && en.indexOf(normName(c.lastName)) > -1)));
}
function contactTimeline(c) {
  const items = [];
  eventsAll().forEach((e) => { if (contactMatchesEvent(c, e)) items.push({ date: e.recu_le || "", ic: e.source === "mail" ? "✉️" : "💬", label: e.sujet || e.resume || "Message", sub: `${EVENT_COMPTES[e.compte] || e.compte || ""}${e.statut === "traite" ? " · traité" : e.statut === "ignore" ? " · ignoré" : ""}`, sec: "atraiter", id: e.id }); });
  state.rendezvous.forEach((r) => { if (r.contactId === c.id || (r.withName && normName(r.withName) === normName(contactName(c)))) items.push({ date: r.date + "T" + (r.time || "12:00") + ":00", ic: "📅", label: r.title || "Rendez-vous", sub: rdvWhen(r), sec: "rendezvous", id: r.id }); });
  state.invoices.forEach((v) => { if (v.contactId === c.id) items.push({ date: (v.startDate || "") + "T12:00:00", ic: "€", label: `${v.title || "Facture"} · ${euros(v.amount)}`, sub: invStatusLabel(v.status), sec: "finances", id: v.id }); });
  state.deals.forEach((d) => { if (d.contactId !== c.id) return; const p = pipelineOf(d.pipelineId); (d.history || []).forEach((h) => items.push({ date: h.at, ic: "🧭", label: `${d.title || "Fiche"} → ${p ? stageOf(p, h.stageId).name : ""}`, sub: p ? p.name : "", sec: "pipelines", id: d.id })); });
  (c.log || []).forEach((n) => items.push({ date: n.date + "T12:00:00", ic: "📝", label: n.text, sub: "note", sec: "", id: "", noteId: n.id }));
  state.missions.forEach((m) => (m.entries || []).forEach((e) => { if (e.contactId === c.id) items.push({ date: (e.date || "") + "T12:00:00", ic: kindMeta(e.kind).ic, label: e.title || kindMeta(e.kind).label, sub: m.title || "", sec: "missions", id: m.id }); }));
  return items.filter((i) => i.date).sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
function timelineHtml(items) {
  if (!items.length) return '<div class="card muted" style="font-size:13px">Aucun échange enregistré. Les mails de ce contact apparaissent ici dès qu\'ils passent par « À traiter ».</div>';
  return `<div class="card" style="padding:4px 12px">${items.map((i) => `<div class="tl-item"><span class="tl-date">${esc(fmtDateTimeISO(i.date).slice(0, 10))}</span><span class="tl-ic">${i.ic}</span><span class="grow" style="min-width:0">${i.sec ? `<a href="#" data-tl-open="${i.sec}|${esc(i.id)}">${esc(i.label)}</a>` : esc(i.label)}${i.sub ? ` <span class="muted" style="font-size:12px">· ${esc(i.sub)}</span>` : ""}</span>${i.noteId ? `<button class="btn ghost small" data-del-note="${i.noteId}">✕</button>` : ""}</div>`).join("")}</div>`;
}
function contactRelationHtml(c) {
  const tl = contactTimeline(c), last = tl[0];
  const due = c.nextContactAt && c.nextContactAt <= todayISO();
  return `<div class="section-h">Relation</div>
    <div class="card"><div class="inline" style="flex-wrap:wrap;gap:10px">
      <span class="grow"><strong>${tl.length}</strong> échange(s)${last ? ` · dernier le ${esc(fmtDateTimeISO(last.date).slice(0, 10))}` : ""}</span>
      <label class="md-ctl" style="flex-direction:row;align-items:center"><span>À relancer le</span><input type="date" data-bind="contacts|${c.id}|nextContactAt" value="${esc(c.nextContactAt || "")}" style="width:auto;${due ? "border-color:#d23c3c" : ""}"/></label>
      ${gmailLinked() && c.email ? `<button class="btn secondary small" data-enrich-contact="${c.id}">${icon("refresh")} Enrichir depuis les mails</button>` : ""}</div>
      ${c.enrichedAt ? `<div class="muted" style="font-size:12px;margin-top:4px">Dernier enrichissement : ${esc(fmtDateTimeISO(new Date(c.enrichedAt).toISOString()))}</div>` : ""}
      <div class="inline" style="margin-top:8px;gap:8px"><input class="grow" data-note-text="${c.id}" placeholder="Ajouter une note datée (appel, rencontre, décision…)"/><button class="btn secondary small" data-note-add="${c.id}">Ajouter</button></div></div>
    <div class="section-h">Historique</div>${timelineHtml(tl)}`;
}
function wireCRM(c) {
  c.querySelectorAll("[data-tl-open]").forEach((a) => a.onclick = (ev) => { ev.preventDefault(); const [sec, id] = a.dataset.tlOpen.split("|"); if (sec === "atraiter") openEvent(id); else openDetail(sec, id); });
  c.querySelectorAll("[data-note-add]").forEach((b) => b.onclick = () => { const ct = state.contacts.find((x) => x.id === b.dataset.noteAdd); const inp = c.querySelector(`[data-note-text="${b.dataset.noteAdd}"]`); if (!ct || !inp || !inp.value.trim()) return; (ct.log = ct.log || []).push({ id: uid(), date: todayISO(), text: inp.value.trim() }); save(); render(); });
  c.querySelectorAll("[data-del-note]").forEach((b) => b.onclick = () => { const ct = state.contacts.find((x) => x.id === view.detailId); if (!ct) return; ct.log = (ct.log || []).filter((n) => n.id !== b.dataset.delNote); save(); render(); });
  c.querySelectorAll("[data-enrich-contact]").forEach((b) => b.onclick = async () => {
    const ct = state.contacts.find((x) => x.id === b.dataset.enrichContact); if (!ct) return;
    b.disabled = true; b.textContent = "Lecture des mails…";
    try { const r = await enrichContact(ct); toast(r.none ? "Aucun mail reçu de cette adresse" : r.filled.length ? `Complété : ${r.filled.map((k) => ({ phone: "téléphone", jobTitle: "fonction", organization: "organisation", linkedIn: "LinkedIn" })[k]).join(", ")}` : "Rien de nouveau dans la signature"); }
    catch (e) { alert("Enrichissement impossible : " + (e.message || e)); }
    render();
  });
  c.querySelectorAll("[data-suggest-add]").forEach((b) => b.onclick = () => { const s = contactSuggestions().find((x) => x.addr === b.dataset.suggestAdd); if (!s) return; const ct = addContactFrom(s); toast("Contact ajouté"); openDetail("contacts", ct.id); });
  c.querySelectorAll("[data-suggest-ignore]").forEach((b) => b.onclick = () => { (state.contactIgnore = state.contactIgnore || {})[b.dataset.suggestIgnore] = 1; save(); render(); });
  const sAll = c.querySelector("[data-suggest-all]"); if (sAll) sAll.onclick = () => { const list = contactSuggestions(); list.forEach((s) => addContactFrom(s)); toast(`${list.length} contact(s) ajouté(s)`); render(); };
  c.querySelectorAll("[data-linkedin-import]").forEach((b) => b.onclick = linkedInImportDialog);
  const lk = c.querySelector("[data-linkedin-help]"); if (lk) lk.onclick = () => {
    const url = linkedinBookmarklet();
    showModal(`<div class="modal-head"><strong class="grow">Ajouter un profil LinkedIn en un clic</strong><button class="btn ghost small" data-modal-close>${icon("x")}</button></div>
      <p style="font-size:14px"><strong>Sur Chrome (Mac)</strong> : l'extension « choice — Importer le contact » ajoute un bouton sur chaque profil et récupère aussi les <strong>coordonnées</strong> de tes relations de niveau 1 (e-mail, téléphone). Installation : <a href="https://github.com/gregory-at-choice/operations01-web/tree/main/extension" target="_blank" rel="noopener">dossier extension</a> → chrome://extensions → Mode développeur → Charger l'extension non empaquetée.</p>
      <p style="font-size:14px"><strong>Ailleurs (Safari, iPhone)</strong> : un <strong>signet</strong> lit le profil LinkedIn ouvert et crée le contact (nom, fonction, organisation, lien, lieu), sans les coordonnées.</p>
      <ol style="font-size:14px;padding-left:18px">
        <li><strong>Sur Mac</strong> : glisse ce bouton dans la barre des favoris → <a class="btn small" href="${url}" onclick="return false" style="display:inline-block">+ choice ← LinkedIn</a></li>
        <li><strong>Sur iPhone</strong> : copie le code ci-dessous, ajoute n'importe quelle page aux favoris Safari, puis modifie ce favori et remplace son adresse par le code collé. <button class="btn secondary small" data-copy-bookmarklet>Copier le code</button></li>
        <li>Ouvre un profil LinkedIn, clique le signet : choice s'ouvre sur la fiche créée.</li></ol>
      <textarea readonly style="font-size:11px;height:80px" id="bmCode">${esc(url)}</textarea>`);
    document.querySelectorAll("[data-modal-close]").forEach((b) => b.onclick = closeModal);
    const cp = document.querySelector("[data-copy-bookmarklet]"); if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(url); toast("Code copié"); } catch (e) { const ta = document.getElementById("bmCode"); if (ta) { ta.select(); document.execCommand("copy"); toast("Code copié"); } } };
  };
}

// ----------------------------- Groupe (sociétés) -----------------------------
function renderGroupe() {
  if (view.detailId) return renderCompanyDetail(view.detailId);
  const items = [...state.companies].sort((a, b) => (a.name || "").localeCompare(b.name || "", "fr", { sensitivity: "base" }));
  const rows = items.map((c) => `<div class="row" data-open-company="${c.id}" style="border-left-color:var(--primary)">
    <div class="grow"><div class="r-title">${esc(c.name || "Nouvelle société")}</div>
      <div class="r-sub">${(ROLES.find((r) => r.code === c.role) || ROLES[1]).label}${(c.activities || []).length ? ` · ${(c.activities || []).length} activité(s)` : ""}</div></div>
    <span class="timer muted">${euros(companyBalance(c, new Date()))}</span></div>`).join("");
  return `<div class="toolbar"><div class="page-title grow" style="margin:0">Groupe</div>
      <button class="btn" data-add-company>+ Nouvelle société</button></div>
    <div class="list">${items.length ? rows : '<div class="center-empty">Aucune société.</div>'}</div>
    <button class="btn fab" data-add-company>+</button>`;
}
function renderCompanyDetail(id) {
  const c = state.companies.find((x) => x.id === id);
  if (!c) return renderGroupe();
  const roleOpts = ROLES.map((r) => `<option value="${r.code}" ${r.code === c.role ? "selected" : ""}>${r.label}</option>`).join("");
  const acts = (c.activities || []).map((a) => `<div class="inline" style="margin:6px 0">
    <input class="grow" data-actfield="name" data-c="${c.id}" data-a="${a.id}" value="${esc(a.name)}" placeholder="Nom de l'activité"/>
    <button class="btn ghost small" data-del-act="${a.id}" data-c="${c.id}">✕</button></div>`).join("");
  return `<button class="back" data-back>‹ Groupe</button>
    <div class="page-title">${esc(c.name || "Société")}</div>
    <div class="card">
      <label class="field"><span>Nom</span><input data-bind="companies|${c.id}|name" value="${esc(c.name)}"/></label>
      <label class="field"><span>Forme juridique</span><input data-bind="companies|${c.id}|legalForm" value="${esc(c.legalForm)}"/></label>
      <label class="field"><span>Rôle</span><select data-bind="companies|${c.id}|role" data-rerender>${roleOpts}</select></label>
      <label class="field"><span>Trésorerie initiale (€)</span><input type="number" data-bind="companies|${c.id}|initialCashBalance" value="${c.initialCashBalance || 0}"/></label>
      <label class="field"><span>À la date du</span><input type="date" data-bind="companies|${c.id}|cashBalanceDate" value="${esc((c.cashBalanceDate || "").slice(0, 10) || todayISO())}"/></label>
      <label class="field"><span>Notes</span><textarea data-bind="companies|${c.id}|notes">${esc(c.notes)}</textarea></label>
    </div>
    <div class="section-h">Activités</div>
    <div class="card">${acts || '<div class="muted">Aucune activité.</div>'}<div style="margin-top:8px"><button class="btn secondary small" data-add-act="${c.id}">+ Ajouter une activité</button></div></div>
    <div class="section-h">Comptes bancaires</div>
    <div class="card">${companyAccounts(c.id).map((a) => `<div class="inline" style="margin:6px 0;flex-wrap:wrap">
        <input class="grow" style="min-width:130px" data-accfield="name" data-acc="${a.id}" value="${esc(a.name)}" placeholder="Nom du compte (ex. BNP courant)"/>
        <input type="number" style="width:120px" data-accfield="initialBalance" data-acc="${a.id}" value="${a.initialBalance || 0}" title="Solde initial (€)"/>
        <input type="date" style="width:150px" data-accfield="balanceDate" data-acc="${a.id}" value="${esc((a.balanceDate || "").slice(0, 10) || todayISO())}" title="À la date du"/>
        <input style="width:250px" data-accfield="iban" data-acc="${a.id}" value="${esc(a.iban || "")}" placeholder="IBAN (pour les virements SEPA)" title="IBAN"/>
        <input style="width:110px" data-accfield="bic" data-acc="${a.id}" value="${esc(a.bic || "")}" placeholder="BIC" title="BIC"/>
        <span class="muted" style="font-size:13px;white-space:nowrap">${euros(accountBalance(a, new Date()))}</span>
        <button class="btn ghost small" data-del-acc="${a.id}">✕</button></div>`).join("") || '<div class="muted">Aucun compte bancaire.</div>'}
      <div style="margin-top:8px"><button class="btn secondary small" data-add-acc="${c.id}">+ Ajouter un compte</button></div>
      <div class="muted" style="font-size:12px;margin-top:6px">Ces comptes sont proposés dans le bloc « Règlement » de chaque facture.</div></div>
    <div style="margin-top:18px"><button class="btn danger small" data-del-company="${c.id}">Supprimer la société</button></div>`;
}

// ----------------------------- Finances -----------------------------
let financeTab = "transactions";
function renderFinances() {
  if (view.detailId) return renderInvoiceDetail(view.detailId);
  const rapN = rapCache && rapCache.res ? rapEnAttente() : 0;   // pastille : rapprochements certains en attente (si déjà calculés)
  const tabs = [["transactions", "Transactions"], ["rapprochement", "Rapprochement" + (rapN ? ` <span class="pm-tag">${rapN}</span>` : "")], ["tableau", "Tableau de bord"], ["factures", "Factures"], ["cdr", "Compte de résultat"], ["tva", "TVA"], ["apayer", "À payer"], ["budget", "Budget"], ["tresorerie", "Trésorerie"], ["cca", "Compte courant d'associé"], ["salaires", "Salaires"], ["categories", "Catégories"], ["recurrences", "Récurrences"], ["banque", "Banque"]]
    .map(([id, lbl]) => `<button class="chip ${financeTab === id ? "active" : ""}" data-ftab="${id}">${lbl}</button>`).join("");
  let body = "";
  if (financeTab === "transactions") body = financeTransactions();
  else if (financeTab === "rapprochement") body = financeRapprochement();
  else if (financeTab === "factures") body = financeFactures();
  else if (financeTab === "tableau") body = financeDashboard();
  else if (financeTab === "cdr") body = financeCDR();
  else if (financeTab === "tva") body = financeTVA();
  else if (financeTab === "apayer") body = financeAPayer();
  else if (financeTab === "budget") body = financeBudget();
  else if (financeTab === "banque" || financeTab === "import") body = financeBanque();
  else if (financeTab === "categories") body = financeCategories();
  else if (financeTab === "recurrences") body = financeRecurrences();
  else if (financeTab === "cca") body = financeCCA();
  else if (financeTab === "salaires") body = financeSalaires();
  else body = financeTresorerie();
  return `<div class="page-title">Finances</div><div class="chip-row" style="margin-bottom:16px">${tabs}</div>${body}`;
}
// Écriture dont le justificatif manque (et qui n'est pas marquée « sans justificatif »).
const receiptMissing = (v) => !v.receiptUrl && !v.noReceipt;
function missingReceipts() {
  return state.invoices.filter(receiptMissing)
    .sort((a, b) => (a.startDate || "").localeCompare(b.startDate || ""));
}
let factureFilter = { q: "", companyId: "", status: "", from: "", to: "", noReceipt: false };
function financeFactures() {
  const f = factureFilter;
  let items = [...state.invoices];
  if (f.q) { const q = f.q.toLowerCase(); items = items.filter((v) => [v.title, v.categoryName, companyName(v.companyId), contactNameById(v.contactId)].some((s) => String(s || "").toLowerCase().includes(q))); }
  if (f.companyId) items = items.filter((v) => v.companyId === f.companyId);
  if (f.status) items = items.filter((v) => v.status === f.status);
  if (f.from) items = items.filter((v) => (v.startDate || "") >= f.from);
  if (f.to) items = items.filter((v) => (v.startDate || "") <= f.to);
  if (f.noReceipt) items = items.filter(receiptMissing);
  items.sort((a, b) => (b.startDate || "").localeCompare(a.startDate || ""));
  const totalHT = items.reduce((t, v) => t + (v.amount || 0), 0);
  const compOpts = ['<option value="">Toutes sociétés</option>'].concat(state.companies.map((c) => `<option value="${c.id}" ${c.id === f.companyId ? "selected" : ""}>${esc(c.name || "Sans nom")}</option>`)).join("");
  const stOpts = ['<option value="">Tous statuts</option>'].concat(INV_STATUSES.map((s) => `<option value="${s.code}" ${s.code === f.status ? "selected" : ""}>${s.label}</option>`)).join("");
  const active = f.q || f.companyId || f.status || f.from || f.to || f.noReceipt;
  const nbMissing = missingReceipts().length;
  const rows = items.map((v) => {
    const miss = receiptMissing(v);
    const mark = (v.provisoire ? '<span class="badge aPayer" title="Annoncée par une alerte bancaire, en attente du relevé">provisoire</span> ' : "") + (miss ? '<span title="Justificatif manquant" style="color:#d23c3c">⚠️</span>' : (v.receiptUrl ? '<span title="Justificatif présent" style="color:var(--positive)">📎</span>' : ""));
    return `<div class="row" data-open-invoice="${v.id}" style="border-left-color:${v.direction === "recette" ? "var(--finance)" : "var(--alert)"}">
    <div class="grow"><div class="r-title">${mark} ${esc(v.title || "Nouvelle facture")}</div>
      <div class="r-sub">${[fmtDate(v.startDate), esc(companyName(v.companyId)), v.categoryName ? esc(v.categoryName) : null].filter(Boolean).join(" · ")}</div></div>
    <div style="text-align:right"><div>${euros(v.amount)}</div><span class="badge aDemarrer" style="font-size:11px">${invStatusLabel(v.status)}</span></div></div>`;
  }).join("");
  return `<div class="toolbar"><span class="grow"></span>
      <button class="btn secondary small" data-export-factures>${icon("download")} CSV</button>
      <button class="btn" data-add-invoice>+ Nouvelle facture</button></div>
    <div class="filterbar">
      <input id="factureSearch" placeholder="🔎 Rechercher…" value="${esc(f.q)}"/>
      <select id="factureCompany">${compOpts}</select>
      <select id="factureStatus">${stOpts}</select>
      <input type="date" id="factureFrom" value="${esc(f.from)}" title="Depuis"/>
      <input type="date" id="factureTo" value="${esc(f.to)}" title="Jusqu'à"/>
      <button class="chip ${f.noReceipt ? "active" : ""}" data-facture-noreceipt>⚠️ Sans justificatif${nbMissing ? ` (${nbMissing})` : ""}</button>
      ${active ? '<button class="btn ghost small" data-facture-reset>✕</button>' : ""}
    </div>
    <div class="muted" style="font-size:13px;margin:2px 0 8px">${items.length} facture(s) · Total HT ${euros(totalHT)}</div>
    <div class="list">${items.length ? rows : '<div class="center-empty">Aucune facture.</div>'}</div>`;
}
// ----------------------------- Pilotage : période, tableau de bord, TVA, à payer, budget -----------------------------
// L'exercice est l'année civile. Une facture compte dans le mois de sa date ; pour la TVA et la
// trésorerie, c'est la date d'encaissement / de paiement qui compte.
const thisYear = () => new Date().getFullYear();
let cdrPeriod = { year: thisYear(), month: 0 };   // month 0 = exercice entier ; year 0 = tout
const invDay = (v) => String(v.startDate || "").slice(0, 10);
const invPayDay = (v) => String(v.paymentDate || v.startDate || "").slice(0, 10);
const inYearMonth = (day, y, m) => !y || (!!day && day.slice(0, 4) === String(y) && (!m || +day.slice(5, 7) === m));
const MOIS_COURT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const MOIS_LONG_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
function fiscalYears() {
  const ys = new Set(state.invoices.map((v) => invDay(v).slice(0, 4)).filter((x) => /^\d{4}$/.test(x)));
  ys.add(String(thisYear()));
  // Un exercice sans facture peut porter une dotation aux amortissements : il se choisit aussi.
  const fin = amortHorizon();
  state.invoices.filter(invImmo).forEach((v) => { const s = amortStart(v); for (let y = +s.slice(0, 4); s && y <= fin && amortCents(v, y - 1, 12) < Math.round((v.amount || 0) * 100); y++) ys.add(String(y)); });
  return [...ys].sort().reverse().map(Number);
}
// Lignes du compte de résultat (cdrLinesIn, sumLines, monthlyPL) : resultat.js, qui classe chaque écriture.
// Immobilisations en service à la fin de la période : base, dotation de la période, cumul et valeur nette à sa clôture.
function immobilisations(y, m) {
  const fy = y || amortHorizon(), fm = y && m ? m : 12, fin = `${fy}-${String(fm).padStart(2, "0")}-31`;
  return state.invoices.filter((v) => invImmo(v) && amortStart(v) && amortStart(v) <= fin).map((v) => { const c = amortCents(v, fy, fm) / 100; return { v, start: amortStart(v), base: v.amount || 0, dotation: amortDotation(v, y, m), cumul: c, net: Math.round(((v.amount || 0) - c) * 100) / 100 }; })
    .sort((a, b) => b.start.localeCompare(a.start));
}
const periodLabel = (p) => !p.year ? "Toutes périodes" : p.month ? `${MOIS_LONG_FR[p.month - 1]} ${p.year}` : `Exercice ${p.year}`;
function periodBar(p) {
  const ys = fiscalYears();
  return `<label class="md-ctl"><span>Exercice</span><select data-period-year style="width:auto"><option value="0" ${!p.year ? "selected" : ""}>Tout</option>${ys.map((y) => `<option value="${y}" ${p.year === y ? "selected" : ""}>${y}</option>`).join("")}</select></label>
    <label class="md-ctl"><span>Mois</span><select data-period-month style="width:auto" ${!p.year ? "disabled" : ""}><option value="0">Exercice entier</option>${MOIS_LONG_FR.map((n, i) => `<option value="${i + 1}" ${p.month === i + 1 ? "selected" : ""}>${n}</option>`).join("")}</select></label>`;
}
// Graphique produits / charges par mois : barres fines groupées, deux séries, légende + valeurs au survol.
const PL_COLORS = { produits: "#2a9d8f", charges: "#d98c2b" };
function plChart(y) {
  const data = monthlyPL(y);
  const max = Math.max(1, ...data.map((d) => Math.max(d.produits, d.charges)));
  const W = 720, H = 220, padL = 56, padB = 28, padT = 12, plotW = W - padL - 8, plotH = H - padT - padB;
  const colW = plotW / 12, bw = Math.min(16, colW * 0.32);
  const yv = (v) => padT + plotH - (v / max) * plotH;
  const fmtK = (v) => v >= 1000 ? Math.round(v / 1000) + " k€" : Math.round(v) + " €";
  const ticks = [0, 0.5, 1].map((f) => { const v = max * f; return `<line x1="${padL}" x2="${W - 8}" y1="${yv(v)}" y2="${yv(v)}" stroke="var(--line)" stroke-width="1"/><text x="${padL - 6}" y="${yv(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${fmtK(v)}</text>`; }).join("");
  const bars = data.map((d, i) => {
    const x0 = padL + i * colW + colW / 2;
    const bar = (v, dx, color, name) => v > 0 ? `<rect x="${x0 + dx}" y="${yv(v)}" width="${bw}" height="${Math.max(2, padT + plotH - yv(v))}" rx="3" fill="${color}"><title>${name} ${MOIS_LONG_FR[i]} ${y || ""} : ${euros(v)}</title></rect>` : "";
    return bar(d.produits, -bw - 1, PL_COLORS.produits, "Produits") + bar(d.charges, 1, PL_COLORS.charges, "Charges")
      + `<text x="${x0}" y="${H - 8}" text-anchor="middle" font-size="11" fill="var(--muted)">${MOIS_COURT[i]}</text>`;
  }).join("");
  const legend = `<div class="pl-legend"><span><i style="background:${PL_COLORS.produits}"></i>Produits</span><span><i style="background:${PL_COLORS.charges}"></i>Charges</span><span class="muted">HT, par mois de facture · survole une barre pour le montant</span></div>`;
  return `<div class="pl-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Produits et charges par mois">${ticks}${bars}</svg>${legend}</div>`;
}
// ---- Compte de résultat (financeCDR, reportCDR) : resultat.js ----
// ---- TVA récupérable ou non, par catégorie ----
// Certaines dépenses n'ouvrent pas droit à déduction : assurances (exonérées), loyers sans TVA, transport de personnes
// (avion, train, taxi), hébergement, intérêts et emprunts, dons, impôts et taxes, salaires. Réglable par catégorie
// (Finances → Catégories) ; à défaut, d'après le nom. Une telle dépense compte pour son TTC et sa TVA n'est pas déduite.
// Entretien, réparation et location d'une voiture de tourisme : TVA non déductible (pour un utilitaire, cocher la case).
const TVA_NON_RECUP_RE = /assurance|loyer|locaux|avion|a[ée]rien|train|taxi|vtc|h[ôo]tel|h[ée]bergement|int[ée]r[êe]ts|emprunt|\bdons?\b|m[ée]c[ée]nat|imp[ôo]ts?\b|\btaxes?\b|salaire|cotisations? sociales|urssaf|amende|v[ée]hicule|voiture|automobile/i;
const tvaRecupDefaut = (nom) => !TVA_NON_RECUP_RE.test(String(nom || ""));
function tvaRecuperable(nom) {
  if (!nom) return true;
  const c = state.categories.find((x) => x.name === nom);
  return c && typeof c.tvaRecup === "boolean" ? c.tvaRecup : tvaRecupDefaut(nom);
}
// TVA comptée sur une dépense dont la catégorie ne la récupère pas : la charge est alors le TTC.
const tvaNonRecupSur = (v) => v.direction === "depense" && Number(v.vatRate) > 0 && !tvaRecuperable(v.categoryName);
// Pièces lues qui justifient une écriture : celles qu'elle nomme, sinon le justificatif d'achat de chacun de ses fichiers
// (pour un fichier de plusieurs achats, celui du même TTC). null : pièce non lue ou ambiguë.
function tvaPiecesDe(v) {
  const R = typeof rapCalcul === "function" ? rapCalcul() : null; if (!R || !R.P) return null;
  if (!R.piecesParFichier) { R.piecesParFichier = {}; Object.values(R.P).forEach((p) => { if (p.justificatif && p.sens !== "vente") (R.piecesParFichier[p.fileId] = R.piecesParFichier[p.fileId] || []).push(p); }); }
  if (v.bankPieceIds && v.bankPieceIds.length) { const ps = v.bankPieceIds.map((id) => R.P[id]).filter(Boolean); return ps.length === v.bankPieceIds.length ? ps : null; }
  const ids = [v.bankFactureId || driveIdOf(v.receiptUrl) || v.receiptFileId].concat(v.bankFactureIds || []).filter((x, i, a) => x && a.indexOf(x) === i);
  if (!ids.length) return [];
  const ttc = invTTC(v), out = [];
  for (const id of ids) {
    const ps = R.piecesParFichier[id] || []; if (!ps.length) return null;
    const p = ps.length === 1 ? ps[0] : ps.filter((x) => x.ttc != null && Math.abs(x.ttc - ttc) < 0.015).length === 1 ? ps.find((x) => x.ttc != null && Math.abs(x.ttc - ttc) < 0.015) : null;
    if (!p) return null; if (out.indexOf(p) < 0) out.push(p);
  }
  return out;
}
// Nature d'achat sans TVA déductible, lue sur le justificatif (émetteur et objet), quelle que soit la catégorie :
// transport de personnes, hébergement, location de voiture de tourisme, billet d'avion, assurance, loyer.
const TVA_NATURES = [
  [/\btaxis?\b|\bvtc\b|\bg7\b|\buber\b(?!\s*eats)|\bbolt\b|\bheetch\b/i, "transport de personnes"],
  [/\bsncf\b|\btgv\b|\bouigo\b|\bter\b|\bratp\b|\bnavigo\b|m[ée]tro|\brer\b|\btramway\b|\bbillets? de train\b|mobilit[ée]s/i, "transport de personnes"],
  [/billets? d'avion|\bvols?\b|air france|easyjet|ryanair|transavia|lufthansa|klm\b|emirates|singapore airlines|\bcompagnie a[ée]rienne/i, "billet d'avion"],
  [/h[ôo]tel|\bnuit[ée]?e?s?\b|h[ée]bergement|airbnb|booking\.com|novotel|\bibis\b|\bmercure\b.*nuit/i, "hébergement"],
  [/location (de )?(voiture|v[ée]hicule)|rent[- ]?a[- ]?car|\bhertz\b|europcar|\bsixt\b|enterprise rent|\bavis budget\b/i, "location de voiture"],
  [/entretien (de la |du |d'un )?(voiture|v[ée]hicule|auto)|r[ée]vision|vidange|\bpneus?\b|pneumatiques?|carrosserie|\bgarage\b|bmw service|m[ée]canique auto/i, "entretien de voiture"],
  [/\bassurances?\b|\bmutuelle\b/i, "assurance"],
  [/\bloyer\b|quittance|avis d'[ée]ch[ée]ance/i, "loyer"],
];
const TVA_CARBURANT = /carburant|gazole|gasoil|diesel|\bessence\b|\bsp ?9[58]\b|\be10\b|\be85\b|sans plomb/i;
// Un repas ou un café pris dans une gare, un aéroport ou le restaurant d'un hôtel reste un repas : sa TVA se déduit.
const TVA_REPAS = /caf[ée]|\beaux?\b|boissons?|repas|restaurant|restauration|\bbar\b|sandwich|d[ée]jeuner|d[îi]ner|snack|pizza|sushi|\bmenu\b|viennoiserie/i;
function tvaNatureNonRecup(ps) {
  // Le ticket de carte bancaire d'un achat ne dit que le lieu du paiement : la facture qui l'accompagne décrit l'achat.
  const ticket = (p) => /ticket\s*(cb|carte)|re[çc]u\s*(cb|carte)|facturette/i.test(String(p.objet || ""));
  const desc = (ps || []).filter((p) => !ticket(p));
  for (const p of desc.length ? desc : ps || []) {
    const obj = String(p.objet || "");
    if (/h[ôo]tel|\bnuit|h[ée]bergement|airbnb/i.test(obj)) return "hébergement";
    if (TVA_REPAS.test(obj)) continue;
    const n = TVA_NATURES.find((x) => x[0].test([p.emetteur, obj].filter(Boolean).join(" · "))); if (n) return n[1];
  }
  return "";
}
// Pièces d'une écriture dont le TTC fait le sien, quand on lui en a relié plus (copies d'un même reçu) : retenues si toutes
// les combinaisons de ce montant donnent la même TVA (deux péages de 6,90 € sont deux achats, une copie n'en ajoute pas).
// Les pièces dont la TVA n'est pas lue ne servent que si aucune ne l'est. null : rien de sûr.
function tvaPiecesDuMontant(ps, ttc) {
  const lues = ps.filter((p) => p.tva != null), c = lues.length ? lues : ps, n = c.length;
  if (n > 10) return null;
  let retenue = null; const tvas = new Set();
  for (let m = 1; m < 1 << n; m++) {
    let s = 0, t = 0; for (let i = 0; i < n; i++) if (m & (1 << i)) { s += Math.round(c[i].ttc * 100); t += Math.round((Number(c[i].tva) || 0) * 100); }
    if (Math.abs(s - Math.round(ttc * 100)) > 1) continue;
    tvas.add(t); if (tvas.size > 1) return null;
    if (!retenue) retenue = c.filter((p, i) => m & (1 << i));
  }
  return retenue;
}
// Contrôle de la TVA des dépenses d'une année (date de paiement) : ce que la catégorie, l'écriture et le justificatif en disent.
function tvaControle(annee) {
  const r2 = (x) => Math.round(x * 100) / 100, G = { nonRecup: [], aRecuperer: [], lueAutreMontant: [], ecart: [], tvaSansPiece: [], etranger: [], sansTvaPiece: [], sansJustif: [] };
  const parEcr = cdrCalcul().parEcr;
  state.invoices.forEach((v) => {
    if (v.direction !== "depense" || String(v.paymentDate || v.startDate || "").slice(0, 4) !== String(annee)) return;
    const immo = invImmo(v); if (!immo && cdrNatureEcr(v) !== "charge") return;
    const pc = parEcr[v.id]; if (pc && pc.length && pc.every((p) => p.exclu)) return;   // doublon écarté
    const ttc = r2(invTTC(v)), rate = Number(v.vatRate) > 0, tvaEcr = rate ? r2(ttc - (v.amount || 0)) : 0, x = { v, ttc, tvaEcr };
    if (!tvaRecuperable(v.categoryName)) { if (rate) G.nonRecup.push(x); return; }
    let ps = tvaPiecesDe(v); if (ps === null) return;
    if (!ps.length) { if (!rate && !v.noReceipt && !v.receiptUrl) G.sansJustif.push(x); return; }
    if (ps.some((p) => p.ttc == null)) return;
    // Plusieurs copies du même reçu (ticket et facture, PDF reçu deux fois) : les pièces dont le TTC fait celui de l'écriture.
    if (ps.length > 1 && Math.abs(r2(ps.reduce((t, p) => t + p.ttc, 0)) - ttc) >= 0.015) ps = tvaPiecesDuMontant(ps, ttc) || ps;
    x.ps = ps; x.ttcLu = r2(ps.reduce((t, p) => t + p.ttc, 0)); x.tvaLue = r2(ps.reduce((t, p) => t + (Number(p.tva) || 0), 0));
    x.pays = (ps.find((p) => p.pays && p.pays !== "FR") || {}).pays || "";
    // Taxi, hôtel, billet, location de voiture… lus sur le justificatif : rien à déduire, même dans une autre catégorie.
    x.nature = tvaNatureNonRecup(ps);
    if (x.nature && tvaVoitureAdmise(v, x.nature)) x.nature = "";
    if (x.nature) { if (rate) G.nonRecup.push(x); return; }
    // Fournisseur étranger ou devise étrangère : pas de TVA française à déduire (TVA d'un autre pays, ou autoliquidation).
    if (x.pays || ps.some((p) => (p.devise || "EUR") !== "EUR")) { if (rate) G.etranger.push(x); return; }
    // Carburant d'une voiture de tourisme : 80 % de sa TVA se déduit ; le reste est une charge.
    x.part = ps.every((p) => TVA_CARBURANT.test(String(p.objet || ""))) ? 0.8 : 1; x.tvaCible = r2(x.tvaLue * x.part);
    const memeTTC = Math.abs(x.ttcLu - ttc) < 0.015;
    if (x.tvaLue > 0) {
      if (!rate) { x.applicable = memeTTC && x.tvaCible < ttc; (x.applicable ? G.aRecuperer : G.lueAutreMontant).push(x); }
      else if (memeTTC && Math.abs(x.tvaCible - tvaEcr) > 0.02) G.ecart.push(x);
    } else if (rate) G.tvaSansPiece.push(x); else G.sansTvaPiece.push(x);
  });
  Object.values(G).forEach((l) => l.sort((a, b) => String(a.v.paymentDate || a.v.startDate).localeCompare(String(b.v.paymentDate || b.v.startDate))));
  return G;
}
// Aligne une écriture : TVA retirée (0), ou TVA lue sur son justificatif ; le TTC ne change jamais.
function tvaAligner(x, mode) {
  const v = state.invoices.find((y) => y.id === x.v.id); if (!v) return false;
  const tva = mode === "lue" ? x.tvaCible : 0; if (!(tva >= 0 && tva < x.ttc)) return false;
  const h = htEtTaux(x.ttc, tva); v.amount = h.amount; v.vatRate = h.vatRate; return true;
}
const TVA_GROUPES = [
  ["aRecuperer", "TVA lue sur le justificatif, pas encore récupérée", "lue", "Récupérer", "Le justificatif montre de la TVA, du même montant TTC que l'écriture ; l'écriture n'en déduit pas."],
  ["sansTvaPiece", "Justificatif sans TVA", "", "", "La catégorie récupère la TVA, mais le justificatif n'en montre pas : rien n'est déduit. Pour un ticket sans détail de TVA, demandez la facture au fournisseur."],
  ["tvaSansPiece", "TVA déduite, absente du justificatif", "zero", "Retirer", "L'écriture déduit de la TVA que le justificatif ne montre pas."],
  ["ecart", "TVA différente du justificatif", "lue", "Corriger", "La TVA déduite n'est pas celle du justificatif. Pour le carburant d'une voiture de tourisme, seuls 80 % de la TVA lue se déduisent."],
  ["lueAutreMontant", "TVA lue, montants différents", "", "", "Le justificatif relié ne porte pas le même montant TTC que l'écriture : vérifiez la pièce avant de récupérer sa TVA."],
  ["etranger", "TVA facturée par un fournisseur étranger", "zero", "Retirer", "Un fournisseur établi hors de France facture une entreprise sans TVA française (autoliquidation) ; la TVA d'un autre pays ne se déduit pas sur la CA3. À confirmer avec votre expert-comptable avant de la retirer."],
  ["nonRecup", "TVA déduite sur une dépense sans TVA récupérable", "zero", "Retirer", "Assurance, loyer, transport de personnes, hébergement, location de voiture : pas de TVA déductible. Si la dépense n'est pas de cette nature, changez plutôt sa catégorie."],
  ["sansJustif", "Sans justificatif ni TVA", "", "", "Dépenses d'une catégorie qui récupère la TVA, sans justificatif : leur TVA est inconnue."],
];
let tvaCtrlOuverts = {};
function tvaControleHtml(annee) {
  const G = tvaControle(annee), r2 = (x) => Math.round(x * 100) / 100;
  const nonRecupCats = state.categories.filter((c) => (c.nature || "charge") === "charge" && !tvaRecuperable(c.name)).map((c) => c.name).sort((a, b) => a.localeCompare(b, "fr"));
  const ligne = (g, x, i) => {
    const v = x.v, p = (x.ps || [])[0], lu = x.ps ? `justificatif : ${euros(x.ttcLu)} TTC${x.tvaLue ? ", TVA " + euros(x.tvaLue) : ", sans TVA"}${x.pays ? ` · ${esc(x.pays)}` : ""}` : "";
    const action = g[2] && (g[0] !== "aRecuperer" || x.applicable) ? `<button class="btn ghost small" data-tvac="${g[0]}|${v.id}">${g[3]}${g[2] === "lue" ? " " + euros(x.tvaCible) : ""}</button>` : "";
    return `<div class="cdr-rc-l tva-l"><span class="cdr-date">${esc(fmtDate(v.paymentDate || v.startDate))}</span><span class="cdr-rc-cat"><a href="#" data-open-invoice="${v.id}">${esc((p && p.emetteur) || v.title || "Dépense")}</a> · <span class="muted">${esc(v.categoryName || "à catégoriser")}${x.nature ? " · " + esc(x.nature) : ""}${x.part === 0.8 && g[2] === "lue" ? " · carburant : 80 % de la TVA" : ""}${x.tvaEcr ? " · TVA déduite " + euros(x.tvaEcr) : ""}${lu ? " · " + lu : ""}</span></span><span class="cdr-mt">${euros(x.ttc)}</span>${action}</div>`;
  };
  const blocs = TVA_GROUPES.filter((g) => G[g[0]].length).map((g) => {
    const l = G[g[0]], k = g[0], ouvert = !!tvaCtrlOuverts[k];
    const tot = g[2] === "lue" ? r2(l.filter((x) => g[0] !== "aRecuperer" || x.applicable).reduce((t, x) => t + x.tvaCible - x.tvaEcr, 0)) : g[2] === "zero" ? r2(l.reduce((t, x) => t + x.tvaEcr, 0)) : r2(l.reduce((t, x) => t + x.ttc, 0));
    const nAct = g[2] ? l.filter((x) => g[0] !== "aRecuperer" || x.applicable).length : 0;
    const chiffre = g[2] === "lue" ? (tot < 0 ? `${euros(-tot)} de TVA déduite en trop` : `${euros(tot)} de TVA à récupérer`) : g[2] === "zero" ? `${euros(tot)} de TVA à retirer` : `${euros(tot)} TTC`;
    return `<div class="tva-g"><button type="button" class="cdr-ligne${ouvert ? " open" : ""}" data-tvac-ouvrir="${k}" aria-expanded="${ouvert}"><span class="cdr-chev">${icon("chevron")}</span><span class="cdr-nom">${esc(g[1])} <span class="muted cdr-n">${l.length}</span></span><span class="cdr-val">${chiffre}</span></button>
      ${ouvert ? `<div class="tva-g-corps"><div class="muted" style="font-size:12px;margin:2px 0 6px">${esc(g[4])}</div>${nAct > 1 ? `<div style="margin-bottom:6px"><button class="btn small" data-tvac-tout="${k}">${g[3]} pour les ${nAct}</button></div>` : ""}<div class="cdr-rc-liste" style="max-height:none">${l.map((x, i) => ligne(g, x, i)).join("")}</div></div>` : ""}</div>`;
  }).join("");
  return `<div class="section-h">Contrôle de la TVA ${esc(String(annee))}</div><div class="card tva-ctrl">
    <div class="muted" style="font-size:13px;margin-bottom:6px">Sans TVA récupérable : ${nonRecupCats.length ? nonRecupCats.map(esc).join(", ") : "aucune catégorie"}. Leur TVA n'est pas déduite et la charge compte le TTC. <a href="#" class="lien-action" data-tvac-cats>Régler par catégorie</a></div>
    ${blocs || `<div style="padding:6px 0">Rien à signaler : chaque dépense justifiée compte la TVA de son justificatif.</div>`}</div>`;
}
// ---- TVA : collectée, déductible, à décaisser, par mois ou trimestre, régime des encaissements ou des débits ----
let tvaPeriod ={ year: thisYear(), mode: "trimestre", index: Math.floor(new Date().getMonth() / 3) + 1, regime: "encaissements" };
function tvaRange(p) {
  const y = p.year, pad = (n) => String(n).padStart(2, "0");
  if (p.mode === "mois") { const last = new Date(y, p.index, 0).getDate(); return { from: `${y}-${pad(p.index)}-01`, to: `${y}-${pad(p.index)}-${pad(last)}` }; }
  const m0 = (p.index - 1) * 3 + 1, m1 = m0 + 2, last = new Date(y, m1, 0).getDate();
  return { from: `${y}-${pad(m0)}-01`, to: `${y}-${pad(m1)}-${pad(last)}` };
}
const tvaLabel = (p) => p.mode === "mois" ? `${MOIS_LONG_FR[p.index - 1]} ${p.year}` : `${p.index}${p.index === 1 ? "er" : "e"} trimestre ${p.year}`;
function tvaCompute(p) {
  const { from, to } = tvaRange(p), inR = (d) => d >= from && d <= to;
  const enc = p.regime === "encaissements";
  const collectee = {}, rows = [];
  let deductible = 0, baseDed = 0, sansTva = 0, sansTvaMontant = 0, dedImmo = 0, baseImmo = 0, nonRecup = 0, nonRecupTva = 0, doublons = 0, doublonsTva = 0;
  const parEcr = typeof cdrCalcul === "function" ? cdrCalcul().parEcr : {};
  state.invoices.forEach((v) => {
    // Un achat immobilisé est hors résultat, mais sa TVA reste déductible (CA3, ligne 19).
    const immo = invImmo(v);
    // Hors résultat (virement interne, encaissement d'une facture déjà comptée, encaissement à qualifier…) : rien à déclarer.
    const nat = cdrNatureEcr(v);
    if ((nat === "bilan" || nat === "attente") && !immo) return;
    const rate = Number(v.vatRate) || 0, base = v.amount || 0, tva = Math.round(base * rate) / 100;
    if (v.direction === "recette") {
      const ok = enc ? (v.status === "payee" && inR(invPayDay(v))) : ((v.status === "emise" || v.status === "payee") && inR(invDay(v)));
      if (!ok) return;
      const k = String(rate); collectee[k] = collectee[k] || { rate, base: 0, tva: 0 }; collectee[k].base += base; collectee[k].tva += tva;
      rows.push({ v, side: "collectee", base, tva, rate });
    } else {
      const ok = enc ? (v.status === "payee" && inR(invPayDay(v))) : (v.status !== "aEmettre" && inR(invDay(v)));
      if (!ok) return;
      // Dépense comptée deux fois (écartée du compte de résultat comme doublon) : sa TVA n'est déduite qu'une fois.
      const pc = parEcr[v.id];
      if (pc && pc.length && pc.every((x) => x.exclu)) { if (rate) { doublons++; doublonsTva += tva; } return; }
      if (!rate) { sansTva++; sansTvaMontant += base; return; }
      // Catégorie sans TVA récupérable (assurance, loyer, transport de personnes…) : rien à déduire.
      if (!tvaRecuperable(v.categoryName)) { nonRecup++; nonRecupTva += tva; return; }
      deductible += tva; baseDed += base;
      if (immo) { dedImmo += tva; baseImmo += base; }
      rows.push({ v, side: "deductible", base, tva, rate, immo });
    }
  });
  const totCollectee = Object.values(collectee).reduce((t, c) => t + c.tva, 0);
  return { from, to, collectee: Object.values(collectee).sort((a, b) => b.rate - a.rate), totCollectee, deductible, baseDed, dedImmo, baseImmo, net: totCollectee - deductible, sansTva, sansTvaMontant, nonRecup, nonRecupTva, doublons, doublonsTva, rows };
}
function financeTVA() {
  const p = tvaPeriod, r = tvaCompute(p);
  const ys = fiscalYears();
  const idxOpts = p.mode === "mois" ? MOIS_LONG_FR.map((n, i) => `<option value="${i + 1}" ${p.index === i + 1 ? "selected" : ""}>${n}</option>`).join("") : [1, 2, 3, 4].map((q) => `<option value="${q}" ${p.index === q ? "selected" : ""}>${q}${q === 1 ? "er" : "e"} trimestre</option>`).join("");
  const bar = `<div class="toolbar" style="flex-wrap:wrap;gap:8px">
      <label class="md-ctl"><span>Exercice</span><select data-tva="year" style="width:auto">${ys.map((y) => `<option value="${y}" ${p.year === y ? "selected" : ""}>${y}</option>`).join("")}</select></label>
      <label class="md-ctl"><span>Période</span><select data-tva="mode" style="width:auto"><option value="trimestre" ${p.mode === "trimestre" ? "selected" : ""}>Trimestre</option><option value="mois" ${p.mode === "mois" ? "selected" : ""}>Mois</option></select></label>
      <label class="md-ctl"><span>&nbsp;</span><select data-tva="index" style="width:auto">${idxOpts}</select></label>
      <label class="md-ctl"><span>Régime</span><select data-tva="regime" style="width:auto"><option value="encaissements" ${p.regime === "encaissements" ? "selected" : ""}>Encaissements (services)</option><option value="debits" ${p.regime === "debits" ? "selected" : ""}>Débits (biens)</option></select></label>
      <span class="grow"></span><button class="btn secondary small" data-export-tva>${icon("file-text")} Exporter (PDF)</button></div>`;
  const li = (label, val, strong, ligne) => `<div class="inline" style="padding:5px 0;gap:10px"><span class="grow">${label}${ligne ? ` <span class="muted" style="font-size:12px">· CA3 ligne ${ligne}</span>` : ""}</span>${strong ? `<strong>${euros(val)}</strong>` : `<span>${euros(val)}</span>`}</div>`;
  const coll = r.collectee.length ? r.collectee.map((c) => li(`Base HT à ${c.rate} %${c.rate ? "" : " <span class=\"muted\" style=\"font-size:12px\">(taux non renseigné ou exonéré)</span>"}`, c.base, false, c.rate === 20 ? "A1 (base) · 08 (taxe)" : c.rate === 10 ? "A1 · 9B" : c.rate === 5.5 ? "A1 · 09" : "") + (c.rate ? li(`TVA collectée à ${c.rate} %`, c.tva, false) : "")).join("") : '<div class="muted" style="padding:6px 0">Aucune recette sur la période.</div>';
  const netLabel = r.net >= 0 ? "TVA nette à décaisser" : "Crédit de TVA";
  const detail = r.rows.length ? `<details style="margin-top:12px"><summary class="muted" style="cursor:pointer;font-size:13px">Détail des ${r.rows.length} facture(s) retenue(s)</summary><div class="card" style="margin-top:8px;padding:6px 12px">${r.rows.sort((a, b) => (invPayDay(a.v) || "").localeCompare(invPayDay(b.v) || "")).map((x) => `<div class="inline" style="padding:4px 0;gap:10px;font-size:13px"><span class="muted" style="white-space:nowrap">${fmtDate(p.regime === "encaissements" ? invPayDay(x.v) : invDay(x.v))}</span><span class="grow"><a href="#" data-open-invoice="${x.v.id}">${esc(x.v.title || "Facture")}</a></span><span class="muted">${x.side === "collectee" ? "collectée" : "déductible"} ${x.rate} %</span><span style="white-space:nowrap">${euros(x.base)} HT</span><strong style="white-space:nowrap;min-width:90px;text-align:right">${euros(x.tva)}</strong></div>`).join("")}</div></details>` : "";
  return `${bar}
    <div class="card"><div style="font-weight:600;margin-bottom:6px">${esc(tvaLabel(p))} · du ${fmtDate(r.from)} au ${fmtDate(r.to)}</div>
      <div class="muted" style="font-size:13px">${p.regime === "encaissements" ? "Régime des encaissements : la TVA est due sur les factures encaissées dans la période (prestations de services)." : "Régime des débits : la TVA est due sur les factures émises dans la période (ventes de biens)."} La TVA déductible est prise sur les dépenses ${p.regime === "encaissements" ? "payées" : "datées"} de la période dont le taux est renseigné et dont la catégorie récupère la TVA.</div></div>
    <div class="section-h">TVA collectée</div><div class="card">${coll}<div class="inline" style="padding:6px 0;border-top:1px solid var(--line);margin-top:6px"><strong class="grow">Total TVA collectée</strong><strong>${euros(r.totCollectee)}</strong></div></div>
    <div class="section-h">TVA déductible</div><div class="card">${r.dedImmo
      ? li("Base HT des immobilisations", r.baseImmo) + li("TVA déductible sur immobilisations", r.dedImmo, false, "19") + li("Base HT des autres biens et services", r.baseDed - r.baseImmo) + li("TVA déductible sur autres biens et services", r.deductible - r.dedImmo, false, "20") + `<div class="inline" style="padding:6px 0;border-top:1px solid var(--line);margin-top:6px"><strong class="grow">Total TVA déductible</strong><strong>${euros(r.deductible)}</strong></div>`
      : li("Base HT des achats et services", r.baseDed) + li("TVA déductible", r.deductible, true, "20")}
      ${r.sansTva ? `<div class="muted" style="font-size:12px;margin-top:6px">${r.sansTva} dépense${r.sansTva > 1 ? "s" : ""} pour ${euros(r.sansTvaMontant)} sans TVA déduite. Le contrôle ci-dessous dit, pour chacune, si son justificatif en montre.</div>` : ""}
      ${r.nonRecup ? `<div class="muted" style="font-size:12px;margin-top:6px">${r.nonRecup} dépense${r.nonRecup > 1 ? "s" : ""} d'une catégorie sans TVA récupérable : ${euros(r.nonRecupTva)} de TVA saisie, non déduite.</div>` : ""}
      ${r.doublons ? `<div class="muted" style="font-size:12px;margin-top:6px">${r.doublons} dépense${r.doublons > 1 ? "s" : ""} comptée${r.doublons > 1 ? "s" : ""} deux fois (voir le compte de résultat) : ${euros(r.doublonsTva)} de TVA non déduite une seconde fois.</div>` : ""}</div>
    <div class="card" style="margin-top:12px"><div class="inline"><strong class="grow">${netLabel} <span class="muted" style="font-size:12px">· CA3 ligne ${r.net >= 0 ? "28" : "25"}</span></strong><strong style="font-size:19px;color:${r.net >= 0 ? "#d23c3c" : "var(--positive)"}">${euros(Math.abs(r.net))}</strong></div>
      <div class="muted" style="font-size:13px;margin-top:4px">À reporter sur impots.gouv, déclaration CA3 de la période. Les lignes indiquées sont celles du formulaire 3310-CA3.</div></div>${detail}
    ${tvaControleHtml(p.year)}`;
}
function reportTVA() {
  const p = tvaPeriod, r = tvaCompute(p);
  const row = (l, v, tot) => `<tr${tot ? ' class="rep-total"' : ""}><td>${l}</td><td class="num">${repNum(v)}</td></tr>`;
  return `<div class="rep-section">${esc(tvaLabel(p))} · du ${fmtDate(r.from)} au ${fmtDate(r.to)} · régime des ${p.regime}</div>
    <table class="rep-table"><thead><tr><th>TVA collectée</th><th class="num">Montant</th></tr></thead><tbody>${r.collectee.map((c) => row(`Base HT à ${c.rate} %`, c.base) + row(`TVA à ${c.rate} %`, c.tva)).join("")}${row("Total TVA collectée", r.totCollectee, true)}</tbody></table>
    <table class="rep-table"><thead><tr><th>TVA déductible</th><th class="num">Montant</th></tr></thead><tbody>${r.dedImmo ? row("Base HT des immobilisations", r.baseImmo) + row("TVA sur immobilisations (ligne 19)", r.dedImmo) + row("Base HT des autres biens et services", r.baseDed - r.baseImmo) + row("TVA sur autres biens et services (ligne 20)", r.deductible - r.dedImmo) : row("Base HT", r.baseDed)}${row("TVA déductible", r.deductible, true)}</tbody></table>
    <table class="rep-table"><tbody>${row(r.net >= 0 ? "TVA nette à décaisser (ligne 28)" : "Crédit de TVA (ligne 25)", Math.abs(r.net), true)}</tbody></table>`;
}
// ---- Fournisseurs à payer : échéancier, sélection, virement SEPA (pain.001) ----
const invoicesAPayer = () => depenses().filter((v) => v.status === "aPayer").sort((a, b) => (a.dueDate || a.startDate || "").localeCompare(b.dueDate || b.startDate || ""));
const daysLate = (v) => { const d = v.dueDate || v.startDate; if (!d) return 0; return Math.floor((new Date() - new Date(d + "T12:00:00")) / 86400000); };
const cleanIban = (s) => String(s || "").replace(/\s+/g, "").toUpperCase();
const ibanOk = (s) => /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(cleanIban(s));
function creditorOf(v) {
  const ct = v.contactId ? state.contacts.find((c) => c.id === v.contactId) : null;
  return { name: (ct && (ct.organization || contactName(ct))) || v.title || "Bénéficiaire", iban: cleanIban(v.creditorIban || (ct && ct.iban) || ""), bic: cleanIban(v.creditorBic || (ct && ct.bic) || "") };
}
const paySel = {};
let sepaAccount = "";
function financeAPayer() {
  const list = invoicesAPayer();
  const accs = state.accounts.filter((a) => ibanOk(a.iban));
  if (!sepaAccount && accs[0]) sepaAccount = accs[0].id;
  const total = list.reduce((t, v) => t + invTTC(v), 0), late = list.filter((v) => daysLate(v) > 0);
  const sel = list.filter((v) => paySel[v.id]);
  const rows = list.map((v) => {
    const cr = creditorOf(v), dl = daysLate(v);
    return `<div class="inline" style="padding:7px 0;gap:10px;flex-wrap:wrap;border-bottom:1px solid var(--line)">
      <input type="checkbox" data-pay-sel="${v.id}" ${paySel[v.id] ? "checked" : ""} ${ibanOk(cr.iban) ? "" : "disabled title=\"IBAN du bénéficiaire manquant\""}/>
      <span class="muted" style="font-size:12px;white-space:nowrap;min-width:84px">${v.dueDate ? fmtDate(v.dueDate) : "sans échéance"}</span>
      <span class="grow" style="min-width:160px"><a href="#" data-open-invoice="${v.id}">${esc(v.title || "Facture")}</a> <span class="muted" style="font-size:12px">· ${esc(cr.name)}${ibanOk(cr.iban) ? "" : ' · <span style="color:#d23c3c">IBAN manquant</span>'}</span></span>
      ${dl > 0 ? `<span class="badge aPayer" style="background:#fde8e8;color:#b42318">retard ${dl} j</span>` : dl > -8 ? `<span class="badge aPayer">échéance proche</span>` : ""}
      <strong style="white-space:nowrap">${euros(invTTC(v))}</strong>
      <button class="btn ghost small" data-pay-done="${v.id}" title="Marquer payée aujourd'hui">Payée</button></div>`;
  }).join("");
  const accOpts = accs.map((a) => `<option value="${a.id}" ${a.id === sepaAccount ? "selected" : ""}>${esc(a.name || "Compte")} · ${esc(companyName(a.companyId))}</option>`).join("");
  return `<div class="card" style="margin-bottom:12px"><div class="inline" style="flex-wrap:wrap;gap:8px"><div class="grow"><div style="font-weight:600">${list.length} facture(s) à payer · ${euros(total)} TTC</div>
      <div class="muted" style="font-size:13px">${late.length ? `${late.length} en retard pour ${euros(late.reduce((t, v) => t + invTTC(v), 0))}.` : "Aucun retard."} Coche des factures puis génère le fichier de virement SEPA à déposer sur ton espace bancaire (SG : Virements → Import de fichier ; CM : Virements → Remise de fichier).</div></div>
      ${accs.length ? `<label class="md-ctl"><span>Compte débiteur</span><select data-sepa-acc style="width:auto">${accOpts}</select></label>` : `<span class="muted" style="font-size:12px">Renseigne l'IBAN d'un compte dans Groupe → ta société → Comptes bancaires pour générer des virements.</span>`}
      <button class="btn small" data-sepa-gen ${sel.length && accs.length ? "" : "disabled"}>Virement SEPA (${sel.length}) · ${euros(sel.reduce((t, v) => t + invTTC(v), 0))}</button></div></div>
    <div class="card" style="padding:4px 12px">${rows || '<div class="muted" style="padding:8px 0">Aucune facture à payer. Une dépense passe ici quand son statut est « À payer ».</div>'}</div>`;
}
const sepaText = (s, max) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 \/\-?:().,'+]/g, " ").replace(/\s+/g, " ").trim().slice(0, max || 70) || "-";
function sepaXml(debtor, items, execDate) {
  const now = new Date(), msgId = "CHOICE-" + now.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  const total = items.reduce((t, v) => t + invTTC(v), 0).toFixed(2);
  const tx = items.map((v, i) => { const cr = creditorOf(v); return `
      <CdtTrfTxInf><PmtId><EndToEndId>${sepaText((v.reference || v.title || "FACT") + "-" + (i + 1), 35)}</EndToEndId></PmtId>
        <Amt><InstdAmt Ccy="EUR">${invTTC(v).toFixed(2)}</InstdAmt></Amt>${cr.bic ? `<CdtrAgt><FinInstnId><BIC>${cr.bic}</BIC></FinInstnId></CdtrAgt>` : ""}
        <Cdtr><Nm>${sepaText(cr.name)}</Nm></Cdtr><CdtrAcct><Id><IBAN>${cr.iban}</IBAN></Id></CdtrAcct>
        <RmtInf><Ustrd>${sepaText(v.reference ? `${v.reference} ${v.title || ""}` : v.title, 140)}</Ustrd></RmtInf></CdtTrfTxInf>`; }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <CstmrCdtTrfInitn>
    <GrpHdr><MsgId>${msgId}</MsgId><CreDtTm>${now.toISOString().slice(0, 19)}</CreDtTm><NbOfTxs>${items.length}</NbOfTxs><CtrlSum>${total}</CtrlSum><InitgPty><Nm>${sepaText(debtor.name)}</Nm></InitgPty></GrpHdr>
    <PmtInf><PmtInfId>${msgId}-1</PmtInfId><PmtMtd>TRF</PmtMtd><BtchBookg>false</BtchBookg><NbOfTxs>${items.length}</NbOfTxs><CtrlSum>${total}</CtrlSum>
      <PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf><ReqdExctnDt>${execDate}</ReqdExctnDt>
      <Dbtr><Nm>${sepaText(debtor.name)}</Nm></Dbtr><DbtrAcct><Id><IBAN>${cleanIban(debtor.iban)}</IBAN></Id></DbtrAcct>
      <DbtrAgt><FinInstnId>${debtor.bic ? `<BIC>${cleanIban(debtor.bic)}</BIC>` : "<Othr><Id>NOTPROVIDED</Id></Othr>"}</FinInstnId></DbtrAgt><ChrgBr>SLEV</ChrgBr>${tx}
    </PmtInf>
  </CstmrCdtTrfInitn>
</Document>
`;
}
function generateSepa() {
  const acc = state.accounts.find((a) => a.id === sepaAccount); if (!acc || !ibanOk(acc.iban)) { alert("Choisis un compte débiteur avec un IBAN valide."); return null; }
  const items = invoicesAPayer().filter((v) => paySel[v.id] && ibanOk(creditorOf(v).iban)); if (!items.length) return null;
  const debtor = { name: acc.holder || companyName(acc.companyId) || acc.name, iban: acc.iban, bic: acc.bic };
  const exec = todayISO();
  const xml = sepaXml(debtor, items, exec);
  downloadFile(`virements-${exec}.xml`, xml, "application/xml");
  return { items, xml };
}
// ---- Budget : montant mensuel par catégorie, comparé au réel de l'exercice ----
let budgetYear = thisYear();
const budgetOf = (cat, y) => state.budgets.find((b) => b.categoryName === cat && b.year === y);
function setBudget(cat, y, monthly) {
  let b = budgetOf(cat, y);
  if (!b) { b = { id: uid(), categoryName: cat, year: y, monthly: 0 }; state.budgets.push(b); }
  b.monthly = Number(monthly) || 0; b.updatedAt = Date.now();
  save();
}
// Réel d'une catégorie (realOf) : resultat.js, avec les mêmes règles que le compte de résultat.
function budgetMonths(y) { const now = new Date(); return y < now.getFullYear() ? 12 : y > now.getFullYear() ? 0 : now.getMonth() + 1; }
function budgetRows(y, nature) {
  const names = new Set(state.categories.filter((c) => c.name && catNature(c) === nature).map((c) => c.name));
  cdrNomsDe(nature, y).forEach((k) => names.add(k));
  if (nature === "charge" && dotations(y, 0)) names.add(DOTATIONS);
  const n = budgetMonths(y), cur = new Date().getMonth() + 1;
  return [...names].sort((a, b) => a.localeCompare(b, "fr")).map((cat) => {
    const b = budgetOf(cat, y), monthly = b ? b.monthly : 0;
    return { cat, monthly, budgetToDate: monthly * n, real: realOf(cat, y, 0, nature), realMonth: y === thisYear() ? realOf(cat, y, cur, nature) : 0 };
  }).filter((r) => r.monthly || r.real);
}
function financeBudget() {
  const y = budgetYear, ys = fiscalYears(), n = budgetMonths(y);
  const block = (nature, title, color) => {
    const rows = budgetRows(y, nature);
    const tot = rows.reduce((t, r) => ({ b: t.b + r.budgetToDate, r: t.r + r.real, m: t.m + r.realMonth }), { b: 0, r: 0, m: 0 });
    const ecart = (r) => { const e = r.real - r.budgetToDate; if (!r.monthly) return '<span class="muted">—</span>'; const bad = nature === "charge" ? e > 0 : e < 0; return `<span style="color:${bad ? "#d23c3c" : "var(--positive)"};white-space:nowrap">${e >= 0 ? "+" : "−"}${euros(Math.abs(e))}</span>`; };
    return `<div class="section-h">${title}</div><div class="card" style="padding:6px 12px;overflow-x:auto">
      <div class="inline budget-row muted" style="font-size:12px;gap:10px"><span class="grow">Catégorie</span><span style="width:110px">Budget / mois</span><span style="width:100px;text-align:right">Ce mois</span><span style="width:110px;text-align:right">Budget à date</span><span style="width:110px;text-align:right">Réel à date</span><span style="width:110px;text-align:right">Écart</span></div>
      ${rows.map((r) => `<div class="inline budget-row" style="gap:10px;padding:5px 0"><span class="grow">${esc(r.cat)}</span><input type="number" step="10" data-budget="${esc(r.cat)}" value="${r.monthly || ""}" placeholder="0" style="width:110px"/><span style="width:100px;text-align:right" class="muted">${euros(r.realMonth)}</span><span style="width:110px;text-align:right" class="muted">${euros(r.budgetToDate)}</span><span style="width:110px;text-align:right">${euros(r.real)}</span><span style="width:110px;text-align:right">${ecart(r)}</span></div>`).join("") || '<div class="muted" style="padding:8px 0">Aucune catégorie.</div>'}
      <div class="inline budget-row" style="gap:10px;padding:6px 0;border-top:1px solid var(--line);margin-top:4px;font-weight:600"><span class="grow">Total ${title.toLowerCase()}</span><span style="width:110px"></span><span style="width:100px;text-align:right">${euros(tot.m)}</span><span style="width:110px;text-align:right">${euros(tot.b)}</span><span style="width:110px;text-align:right;color:${color}">${euros(tot.r)}</span><span style="width:110px;text-align:right">${tot.b ? (nature === "charge" ? (tot.r - tot.b > 0 ? '<span style="color:#d23c3c">' : '<span style="color:var(--positive)">') : (tot.r - tot.b < 0 ? '<span style="color:#d23c3c">' : '<span style="color:var(--positive)">')) + (tot.r - tot.b >= 0 ? "+" : "−") + euros(Math.abs(tot.r - tot.b)) + "</span>" : "—"}</span></div></div>`;
  };
  return `<div class="toolbar" style="flex-wrap:wrap;gap:8px"><label class="md-ctl"><span>Exercice</span><select data-budget-year style="width:auto">${ys.map((x) => `<option value="${x}" ${x === y ? "selected" : ""}>${x}</option>`).join("")}</select></label><span class="grow muted" style="font-size:13px">Saisis un budget mensuel par catégorie : l'app le compare au réel, cumulé sur les ${n} mois écoulés de l'exercice.</span></div>
    ${block("charge", "Charges", "var(--alert)")}${block("produit", "Produits", "var(--finance)")}`;
}
// ---- Tableau de bord ----
function financeDashboard() {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth() + 1, today = todayISO();
  const caMois = sumLines(cdrLinesIn("produit", y, m)), chMois = sumLines(cdrLinesIn("charge", y, m));
  const caAn = sumLines(cdrLinesIn("produit", y, 0)), chAn = sumLines(cdrLinesIn("charge", y, 0));
  const encaisseMois = recettes().filter((v) => v.status === "payee" && inYearMonth(invPayDay(v), y, m)).reduce((t, v) => t + (v.amount || 0), 0);
  const aEncaisser = recettes().filter((v) => v.status === "emise");
  const aEncTot = aEncaisser.reduce((t, v) => t + invTTC(v), 0), aEncLate = aEncaisser.filter((v) => v.dueDate && v.dueDate < today);
  const aPayer = invoicesAPayer(), aPayTot = aPayer.reduce((t, v) => t + invTTC(v), 0), aPayLate = aPayer.filter((v) => daysLate(v) > 0);
  const treso = treasuryNow(now), treso90 = treasuryProjected(now, 90);
  const tva = tvaCompute({ year: y, mode: "trimestre", index: Math.floor(now.getMonth() / 3) + 1, regime: tvaPeriod.regime });
  const bRows = budgetRows(y, "charge").filter((r) => r.monthly), bBud = bRows.reduce((t, r) => t + r.budgetToDate, 0), bReal = bRows.reduce((t, r) => t + r.real, 0);
  const tile = (label, val, sub, tab, color) => `<button class="kpi" data-ftab="${tab}"><span class="kpi-label">${label}</span><span class="kpi-val" style="${color ? "color:" + color : ""}">${val}</span><span class="kpi-sub muted">${sub || ""}</span></button>`;
  const top = cdrLinesIn("charge", y, 0).slice(0, 5);
  const upcoming = (arr, dateOf) => arr.slice(0, 5).map((v) => `<div class="inline" style="padding:4px 0;gap:10px;font-size:13px"><span class="muted" style="white-space:nowrap">${dateOf(v) ? fmtDate(dateOf(v)) : "—"}</span><span class="grow"><a href="#" data-open-invoice="${v.id}">${esc(v.title || "Facture")}</a></span><strong style="white-space:nowrap">${euros(invTTC(v))}</strong></div>`).join("") || '<div class="muted" style="font-size:13px;padding:4px 0">Rien en attente.</div>';
  const missionsEnCours = state.missions.filter((x) => x.statusCode === "enCours").length;
  return `<div class="toolbar" style="margin-bottom:10px"><span class="grow muted" style="font-size:13px">Vue d'ensemble : chaque tuile ouvre l'onglet correspondant.</span><button class="btn secondary small" data-export-dashboard>${icon("file-text")} Exporter (PDF)</button></div>
    <div class="kpi-grid">
      ${tile("CA du mois (HT)", euros(caMois), `${MOIS_LONG_FR[m - 1]} · encaissé ${euros(encaisseMois)}`, "cdr")}
      ${tile(`Résultat ${y} à date`, euros(caAn - chAn), `${euros(caAn)} de produits · ${euros(chAn)} de charges`, "cdr", caAn - chAn >= 0 ? "var(--positive)" : "#d23c3c")}
      ${tile("Trésorerie", euros(treso), `à 90 jours : ${euros(treso90)}`, "tresorerie", treso >= 0 ? "" : "#d23c3c")}
      ${tile("À encaisser", euros(aEncTot), `${aEncaisser.length} facture(s)${aEncLate.length ? ` · ${aEncLate.length} en retard` : ""}`, "factures", aEncLate.length ? "#d23c3c" : "")}
      ${tile("À payer", euros(aPayTot), `${aPayer.length} facture(s)${aPayLate.length ? ` · ${aPayLate.length} en retard` : ""}`, "apayer", aPayLate.length ? "#d23c3c" : "")}
      ${tile("TVA du trimestre", euros(Math.abs(tva.net)), tva.net >= 0 ? "à décaisser (estimation)" : "crédit de TVA (estimation)", "tva")}
      ${bRows.length ? tile("Budget charges", euros(bReal), `budget à date ${euros(bBud)} · ${bReal - bBud > 0 ? "dépassé de " + euros(bReal - bBud) : "marge " + euros(bBud - bReal)}`, "budget", bReal - bBud > 0 ? "#d23c3c" : "var(--positive)") : tile("Budget", "—", "définis un budget par catégorie", "budget")}
      ${(() => { const open = state.deals.filter(dealOpen); const tot = open.reduce((t, d) => t + (Number(d.amount) || 0), 0); return open.length ? tile("Pipeline en cours", euros(tot), `${open.length} fiche(s) ouverte(s)`, "cdr").replace('data-ftab="cdr"', 'data-go="pipelines"') : ""; })()}
      ${tile(`Charges ${y} du mois`, euros(chMois), MOIS_LONG_FR[m - 1], "cdr")}
      ${tile("Projets en cours", String(missionsEnCours), `${state.companies.length} société(s) · ${state.contacts.length} contact(s)`, "cdr").replace('data-ftab="cdr"', 'data-go="missions"')}
    </div>
    ${plChart(y)}
    <div class="section-h">Trésorerie prévisionnelle (90 jours, TTC)</div>
    <div class="card">${svgLineChart(Array.from({ length: 19 }, (_, i) => ({ x: i * 5, y: treasuryProjected(now, i * 5) })), { color: "#18c1d8", xTicks: [{ x: 0, label: "auj." }, { x: 30, label: "30j" }, { x: 60, label: "60j" }, { x: 90, label: "90j" }] })}</div>
    <div class="dash-cols">
      <div><div class="section-h">Prochains encaissements</div><div class="card" style="padding:6px 12px">${upcoming(aEncaisser.sort((a, b) => (a.dueDate || a.startDate || "").localeCompare(b.dueDate || b.startDate || "")), (v) => v.dueDate || v.startDate)}</div></div>
      <div><div class="section-h">Prochains paiements</div><div class="card" style="padding:6px 12px">${upcoming(aPayer, (v) => v.dueDate || v.startDate)}</div></div>
      <div><div class="section-h">Principales charges ${y}</div><div class="card" style="padding:6px 12px">${top.map((l) => `<div class="inline" style="padding:4px 0;font-size:13px"><span class="grow">${esc(l[0])}</span><strong>${euros(l[1])}</strong></div>`).join("") || '<div class="muted" style="font-size:13px;padding:4px 0">—</div>'}</div></div>
    </div>`;
}
function financeTresorerie() {
  const now = new Date();
  const ents = treasuryEntities();
  const perEnt = ents.map((c) => `<div class="inline" style="padding:5px 0"><span class="grow">${esc(c.name || "Sans nom")}</span><span class="timer">${euros(companyBalance(c, now))}</span></div>`).join("");
  return `<div class="toolbar"><span class="grow"></span><button class="btn secondary small" data-export-treso>${icon("file-text")} Exporter (PDF)</button></div>
    <div class="card"><div class="inline"><strong class="grow">Trésorerie consolidée</strong>
      <strong style="color:${treasuryNow(now) >= 0 ? "var(--positive)" : "#d23c3c"};font-size:19px">${euros(treasuryNow(now))}</strong></div></div>
    <div class="section-h">Prévisionnel</div><div class="card">
      <div class="inline" style="padding:4px 0"><span class="grow">À 30 jours</span><span class="timer">${euros(treasuryProjected(now, 30))}</span></div>
      <div class="inline" style="padding:4px 0"><span class="grow">À 60 jours</span><span class="timer">${euros(treasuryProjected(now, 60))}</span></div>
      <div class="inline" style="padding:4px 0"><span class="grow">À 90 jours</span><span class="timer">${euros(treasuryProjected(now, 90))}</span></div></div>
    <div class="section-h">Par société</div><div class="card">${perEnt || '<div class="muted">—</div>'}</div>
    ${state.accounts.length ? `<div class="section-h">Par compte bancaire</div><div class="card">${state.accounts.map((a) => `<div class="inline" style="padding:5px 0"><span class="grow">${esc(a.name || "Compte")}<span class="muted" style="font-size:12px"> · ${esc(companyName(a.companyId))}</span></span><span class="timer">${euros(accountBalance(a, now))}</span></div>`).join("")}</div>` : ""}
    ${(() => { const t = associates().reduce((s, c) => s + ccaBalance(c.id), 0); return Math.abs(t) > 0.005 ? `<div class="section-h">Comptes courants d'associés</div><div class="card"><div class="inline"><span class="grow">Total dû aux associés</span><span class="timer" style="color:${t >= 0 ? "var(--positive)" : "#d23c3c"}">${euros(t)}</span></div><div class="muted" style="font-size:12px;margin-top:4px">Hors trésorerie : ces sommes n'ont pas transité par les comptes de l'entreprise.</div></div>` : ""; })()}`;
}
const invTtcHtml = (v) => `<span class="grow muted">Montant TTC${Number(v.vatRate) ? ` <span style="font-size:13px">· dont TVA ${euros(invTTC(v) - (v.amount || 0))}</span>` : ""}</span><strong>${euros(invTTC(v))}</strong>`;
const ansLabel = (n) => `${String(Number(n) || 0).replace(".", ",")} an${Number(n) > 1 ? "s" : ""}`;
// Résumé d'un plan d'amortissement : tableau par exercice (dotation, cumul, valeur nette).
function amortPlanHtml(plan) {
  return `<table class="immo-table"><thead><tr><th>Exercice</th><th class="num">Dotation</th><th class="num">Amorti</th><th class="num">Valeur nette</th></tr></thead><tbody>${plan.map((p) => `<tr><td>${p.year}</td><td class="num">${euros(p.dotation)}</td><td class="num">${euros(p.cumul)}</td><td class="num">${euros(p.net)}</td></tr>`).join("")}</tbody></table>`;
}
const AMORT_AIDE = "Durées d'usage : 3 ans pour l'informatique et les logiciels, 5 ans pour le mobilier et les véhicules, 10 ans pour les agencements.";
// Bloc « Amortissement » d'une dépense : charge de l'exercice, ou immobilisation amortie sur plusieurs années.
function amortBoxHtml(v) {
  const a = v.amort, plan = amortPlan(v);
  return `<label class="inline-check" style="margin:0"><input type="checkbox" data-amort-on ${a ? "checked" : ""}/> <span>Immobiliser cet achat et l'amortir</span></label>
    ${a ? `<div class="amort-grid"><label class="field"><span>Durée (années)</span><input type="number" min="1" max="50" step="1" data-amort="years" value="${esc(a.years || "")}"/></label>
        <label class="field"><span>Mise en service</span><input type="date" data-amort="start" value="${esc(amortStart(v))}"/></label></div>
      ${plan.length ? amortPlanHtml(plan) : '<div class="muted" style="font-size:13px">Indique le montant HT et une durée pour voir le plan d\'amortissement.</div>'}
      <div class="muted" style="font-size:13px;margin-top:8px">Cet achat est sorti des charges : le compte de résultat ne reçoit que la dotation de chaque exercice (linéaire, au prorata du temps depuis la mise en service). Sa TVA reste déductible. ${AMORT_AIDE}${(v.amount || 0) > 0 && (v.amount || 0) < 500 ? " En dessous de 500 € HT, un bien peut rester en charge de l'exercice." : ""}</div>`
    : `<div class="muted" style="font-size:13px;margin-top:6px">Cette dépense est une charge de l'exercice. Pour un bien durable (ordinateur, mobilier, véhicule, logiciel…), coche la case : l'achat sort du compte de résultat et n'y revient que par ses dotations aux amortissements.</div>`}`;
}
function wireAmortBox(box) {
  const v = state.invoices.find((x) => x.id === box.dataset.amortBox); if (!v) return;
  const maj = () => { save(); box.innerHTML = amortBoxHtml(v); wireAmortBox(box); };
  const on = box.querySelector("[data-amort-on]"); if (on) on.onchange = () => { if (on.checked) v.amort = { years: 3, start: "" }; else delete v.amort; maj(); };
  box.querySelectorAll("[data-amort]").forEach((el) => el.onchange = () => { if (!v.amort) return; if (el.dataset.amort === "years") v.amort.years = Math.min(50, Math.max(0, parseFloat(String(el.value).replace(",", ".")) || 0)); else v.amort.start = el.value; maj(); });
}
// Fiche d'une écriture : le TTC et le plan d'amortissement suivent le montant, le taux et la date sans recharger la page.
function wireInvoiceDetail(c) {
  const refresh = (id) => { const v = state.invoices.find((x) => x.id === id); if (!v) return; const t = c.querySelector("[data-inv-ttc]"); if (t) t.innerHTML = invTtcHtml(v); const box = c.querySelector("[data-amort-box]"); if (box) { box.innerHTML = amortBoxHtml(v); wireAmortBox(box); } };
  c.querySelectorAll("[data-amort-box]").forEach(wireAmortBox);
  c.querySelectorAll("[data-inv-refresh]").forEach((el) => el.addEventListener("change", () => refresh(el.dataset.invRefresh)));
  // Le taux affiché est arrondi (une TVA lue sur la facture donne un taux au centime près) : on n'écrit que s'il est modifié.
  c.querySelectorAll("[data-vat-rate]").forEach((el) => {
    const set = () => { const v = state.invoices.find((x) => x.id === el.dataset.vatRate); if (!v) return; v.vatRate = parseFloat(String(el.value).replace(",", ".")) || 0; save(); refresh(v.id); };
    el.addEventListener("change", set);
    el.addEventListener("blur", () => { const v = state.invoices.find((x) => x.id === el.dataset.vatRate); if (v && v.vatRate == null) set(); });
  });
}
function renderInvoiceDetail(id) {
  const v = state.invoices.find((x) => x.id === id);
  if (!v) { view.detailId = null; return renderFinances(); }
  const dirOpts = DIRECTIONS.map((d) => `<option value="${d.code}" ${d.code === v.direction ? "selected" : ""}>${d.label}</option>`).join("");
  const stOpts = INV_STATUSES.map((d) => `<option value="${d.code}" ${d.code === v.status ? "selected" : ""}>${d.label}</option>`).join("");
  const catOpts = '<option value="">À catégoriser</option>' + categoryOptions(v.categoryName);
  const ctOpts = ['<option value="">Aucun</option>'].concat(state.contacts.map((c) => `<option value="${c.id}" ${c.id === v.contactId ? "selected" : ""}>${esc(contactName(c))}</option>`)).join("");
  return `<button class="back" data-back-invoice>‹ Finances</button>
    <div class="page-title">${esc(v.title || "Facture")}</div>
    <div class="card">
      <label class="field"><span>Intitulé</span><input data-bind="invoices|${v.id}|title" value="${esc(v.title)}"/></label>
      <label class="field"><span>Sens</span><select data-bind="invoices|${v.id}|direction" data-rerender>${dirOpts}</select></label>
      <label class="field"><span>Statut</span><select data-bind="invoices|${v.id}|status" data-rerender>${stOpts}</select></label>
      <label class="field"><span>Montant HT (€)</span><input type="number" data-bind="invoices|${v.id}|amount" data-inv-refresh="${v.id}" value="${v.amount || 0}"/></label>
      <label class="field"><span>TVA (%)</span><input type="number" step="any" data-vat-rate="${v.id}" value="${v.vatRate == null ? 20 : Math.round(v.vatRate * 100) / 100}"/></label>
      <div class="inline" style="margin:6px 0" data-inv-ttc="${v.id}">${invTtcHtml(v)}</div>
      ${v.fx && v.fx.devise && v.fx.montant != null ? `<div class="inline" style="margin:6px 0;gap:10px"><span class="grow muted">Montant d'origine</span><span style="text-align:right">${esc(rapMontant(v.fx.montant, v.fx.devise))}<span class="muted" style="font-size:13px"> · 1 € = ${esc(String(v.fx.taux).replace(".", ","))} ${esc(v.fx.devise)} (${v.fx.source === "BCE" ? "cours BCE" + (v.fx.dateTaux ? " du " + esc(fmtDate(v.fx.dateTaux)) : "") : "cours de la banque"})</span></span></div>` : ""}
      <label class="field"><span>Catégorie</span><select data-bind="invoices|${v.id}|categoryName">${catOpts}</select></label>
      <label class="field"><span>Société</span>${companySelect(`invoices|${v.id}|companyId`, v.companyId)}</label>
      <label class="field"><span>Tiers</span><select data-bind="invoices|${v.id}|contactId">${ctOpts}</select></label>
      <label class="field"><span>Date</span><input type="date" data-bind="invoices|${v.id}|startDate" data-inv-refresh="${v.id}" value="${esc((v.startDate || "").slice(0, 10) || todayISO())}"/></label>
      <label class="field"><span>Échéance</span><input type="date" data-bind="invoices|${v.id}|dueDate" value="${esc((v.dueDate || "").slice(0, 10))}"/></label>
      <label class="field"><span>Payée le</span><input type="date" data-bind="invoices|${v.id}|paymentDate" value="${esc((v.paymentDate || "").slice(0, 10))}"/></label>
      ${v.direction === "depense" ? `<label class="field"><span>IBAN du bénéficiaire <span class="muted">(sinon celui du tiers)</span></span><input data-bind="invoices|${v.id}|creditorIban" value="${esc(v.creditorIban || "")}" placeholder="FR76 …"/></label>` : ""}
    </div>
    ${v.direction === "depense" ? `<div class="section-h">Amortissement</div><div class="card" data-amort-box="${v.id}">${amortBoxHtml(v)}</div>` : ""}
    <div class="section-h">Règlement</div>
    <div class="card">${invoicePaymentFields(v)}</div>
    <div class="section-h">Justificatif</div>
    <div class="card">
      <label class="field"><span>Lien vers le justificatif (Google Drive, facture PDF…)</span>
        <input data-bind="invoices|${v.id}|receiptUrl" value="${esc(v.receiptUrl)}" inputmode="url" placeholder="https://drive.google.com/…"/></label>
      <div class="inline">
        ${validURL(v.receiptUrl) ? `<a class="btn secondary small" href="${esc(v.receiptUrl)}" target="_blank" rel="noopener">↗ Ouvrir le justificatif</a>` : (v.receiptUrl ? '<span class="muted" style="font-size:13px">Lien invalide.</span>' : "")}
        <span class="grow"></span>
        <label class="inline-check" style="margin:0"><input type="checkbox" data-no-receipt="${v.id}" ${v.noReceipt ? "checked" : ""}/> <span style="font-size:13px">Aucun justificatif nécessaire</span></label>
      </div>
      ${!v.receiptUrl && !v.noReceipt ? '<div class="muted" style="font-size:13px;margin-top:8px">⚠️ Justificatif manquant : cette écriture apparaît dans les rappels tant que le lien n\'est pas renseigné.</div>' : ""}
    </div>
    <div class="inline" style="margin-top:18px;gap:8px;flex-wrap:wrap">${v.direction === "recette" && invoiceNumberOf(v) ? `<button class="btn secondary small" data-inv-remplacer="${v.id}">Remplacer par une autre facture…</button>` : ""}<button class="btn danger small" data-del-invoice="${v.id}">Supprimer la facture</button></div>`;
}

// ----------------------------- Catégories -----------------------------
// « bilan » : mouvement hors résultat (virement entre mes sociétés, remboursement d'une créance ou
// d'une avance, apport…) — de l'argent qui bouge sans être un produit ni une charge.
const NATURES = [{ code: "produit", label: "Produit (recette)" }, { code: "charge", label: "Charge (dépense)" }, { code: "bilan", label: "Hors résultat (bilan)" }];
const CAT_REMBOURSEMENT = "Remboursement de créances", CAT_INTERNE = "Virements internes";
// Options d'un sélecteur de catégorie, groupées par nature (produits, charges, hors résultat).
function categoryOptions(sel) {
  // Une catégorie créée en double (sur deux appareils) n'est proposée qu'une fois, sous la nature que retient le calcul.
  const vus = new Set(), uniques = state.categories.filter((c) => !vus.has(c.name) && vus.add(c.name));
  const byNat = (nat) => uniques.filter((c) => catNature(c) === nat).sort((a, b) => (a.name || "").localeCompare(b.name || "", "fr"));
  return NATURES.map((n) => { const arr = byNat(n.code); return arr.length ? `<optgroup label="${esc(n.label)}">${arr.map((c) => `<option value="${esc(c.name)}" ${c.name === sel ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</optgroup>` : ""; }).join("");
}
function ensureCatIds() { state.categories.forEach((c) => { if (!c.id) c.id = uid(); }); }
function catUsage(name) { return state.invoices.filter((v) => v.categoryName === name).length; }
function financeCategories() {
  ensureCatIds();
  const cats = [...state.categories].sort((a, b) => (a.nature || "").localeCompare(b.nature || "") || (a.name || "").localeCompare(b.name || "", "fr"));
  const block = (nature, label) => {
    const arr = cats.filter((c) => (c.nature || "charge") === nature);
    const rows = arr.map((c) => {
      const natOpts = NATURES.map((n) => `<option value="${n.code}" ${n.code === (c.nature || "charge") ? "selected" : ""}>${n.label}</option>`).join("");
      const used = catUsage(c.name);
      return `<div class="row cat-row" style="cursor:default;border-left-color:${nature === "produit" ? "var(--finance)" : nature === "bilan" ? "var(--line)" : "var(--alert)"}">
        <input class="grow" data-catfield="name" data-cat="${c.id}" data-old="${esc(c.name)}" value="${esc(c.name)}" placeholder="Nom de la catégorie"/>
        <select data-catfield="nature" data-cat="${c.id}" style="width:auto">${natOpts}</select>
        ${nature === "charge" ? `<label class="cat-tva" title="Décochée : la TVA de ces dépenses n'est pas déduite, la charge compte le TTC (assurances, loyers, transport de personnes, hébergement…)."><input type="checkbox" data-catfield="tvaRecup" data-cat="${c.id}" ${tvaRecuperable(c.name) ? "checked" : ""}/><span>TVA récupérable</span></label>` : ""}
        <span class="muted" style="font-size:12px;white-space:nowrap">${used} fact.</span>
        <button class="btn ghost small" data-del-cat="${c.id}">✕</button></div>`;
    }).join("");
    return `<div class="section-h">${label} <span class="muted">(${arr.length})</span></div>
      <div class="list">${arr.length ? rows : '<div class="muted" style="padding:4px 2px">Aucune catégorie.</div>'}</div>`;
  };
  return `<div class="toolbar"><span class="grow muted" style="font-size:13px">Les catégories structurent le compte de résultat (produits / charges). Les catégories « hors résultat » (virements entre tes sociétés, remboursements de créances…) bougent la trésorerie sans entrer dans le résultat.</span>
      <button class="btn small" data-add-cat="produit">+ Produit</button>
      <button class="btn small" data-add-cat="charge">+ Charge</button>
      <button class="btn secondary small" data-add-cat="bilan">+ Hors résultat</button></div>
    ${block("produit", "Produits")}
    ${block("charge", "Charges")}
    ${block("bilan", "Hors résultat")}`;
}

// ----------------------------- Récurrences (factures & tâches) -----------------------------
const FREQS = [{ code: "hebdomadaire", label: "Hebdomadaire" }, { code: "mensuelle", label: "Mensuelle" }, { code: "trimestrielle", label: "Trimestrielle" }, { code: "annuelle", label: "Annuelle" }];
function nextOccurrence(dateStr, freq) {
  const d = new Date(dateStr + "T12:00:00");
  if (freq === "hebdomadaire") d.setDate(d.getDate() + 7);
  else if (freq === "trimestrielle") d.setMonth(d.getMonth() + 3);
  else if (freq === "annuelle") d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  return d.toISOString().slice(0, 10);
}
function materializeRecurrence(rec, date) {
  if (rec.kind === "task") {
    const rt = { id: uid(), title: rec.title || "Tâche récurrente", status: "aFaire", missionId: rec.missionId || null, dueDate: date, createdAt: Date.now(), recurrenceId: rec.id };
    state.tasks.push(rt); if (rt.missionId) journalLog(rt.missionId, "tache", `Tâche récurrente créée : « ${rt.title} » (échéance ${fmtDate(date)})`, { kind: "task", id: rt.id });
  } else {
    state.invoices.push({ id: uid(), title: rec.title || "Facture récurrente", reference: "", direction: rec.direction || "depense", status: rec.direction === "recette" ? "aEmettre" : "aPayer", amount: Number(rec.amount) || 0, vatRate: rec.vatRate == null ? 20 : Number(rec.vatRate), startDate: date, hasDueDate: false, dueDate: "", paymentDate: "", companyId: rec.companyId || null, contactId: null, categoryName: rec.categoryName || "", recurrenceId: rec.id });
  }
}
function generateRecurrences() {
  const today = todayISO(); let created = 0;
  (state.recurrences || []).forEach((rec) => {
    if (!rec.active || !rec.anchorDate) return;
    let occ = rec.lastGenerated ? nextOccurrence(rec.lastGenerated, rec.frequency) : rec.anchorDate;
    let guard = 0;
    while (occ <= today && guard < 600) { materializeRecurrence(rec, occ); rec.lastGenerated = occ; created++; occ = nextOccurrence(occ, rec.frequency); guard++; }
  });
  return created;
}
function recCount(id) { return state.invoices.filter((v) => v.recurrenceId === id).length + state.tasks.filter((t) => t.recurrenceId === id).length; }
function financeRecurrences() {
  const cards = state.recurrences.map((rec) => {
    const freqOpts = FREQS.map((fr) => `<option value="${fr.code}" ${fr.code === rec.frequency ? "selected" : ""}>${fr.label}</option>`).join("");
    const head = `<div class="inline"><strong class="grow">${rec.kind === "task" ? "✅ Tâche" : "€ Facture"} récurrente</strong>
      <label class="inline-check" style="margin:0"><input type="checkbox" data-recfield="active" data-rec="${rec.id}" ${rec.active ? "checked" : ""}/> <span style="font-size:13px">Active</span></label></div>`;
    let fields = `<label class="field"><span>Intitulé</span><input data-recfield="title" data-rec="${rec.id}" value="${esc(rec.title)}"/></label>
      <label class="field"><span>Fréquence</span><select data-recfield="frequency" data-rec="${rec.id}">${freqOpts}</select></label>
      <label class="field"><span>Première échéance</span><input type="date" data-recfield="anchorDate" data-rec="${rec.id}" value="${esc(rec.anchorDate || todayISO())}"/></label>`;
    if (rec.kind === "task") {
      const misOpts = ['<option value="">Aucun projet</option>'].concat(sortedMissions().map((m) => `<option value="${m.id}" ${m.id === rec.missionId ? "selected" : ""}>${esc(m.title || "Sans titre")}</option>`)).join("");
      fields += `<label class="field"><span>Mission</span><select data-recfield="missionId" data-rec="${rec.id}">${misOpts}</select></label>`;
    } else {
      const dirOpts = DIRECTIONS.map((d) => `<option value="${d.code}" ${d.code === rec.direction ? "selected" : ""}>${d.label}</option>`).join("");
      const catOpts = ['<option value="">À catégoriser</option>'].concat(state.categories.map((c) => `<option value="${esc(c.name)}" ${c.name === rec.categoryName ? "selected" : ""}>${esc(c.name)}</option>`)).join("");
      const comOpts = ['<option value="">Aucune</option>'].concat(state.companies.map((c) => `<option value="${c.id}" ${c.id === rec.companyId ? "selected" : ""}>${esc(c.name || "Sans nom")}</option>`)).join("");
      fields += `<label class="field"><span>Sens</span><select data-recfield="direction" data-rec="${rec.id}">${dirOpts}</select></label>
        <label class="field"><span>Montant HT (€)</span><input type="number" data-recfield="amount" data-rec="${rec.id}" value="${rec.amount || 0}"/></label>
        <label class="field"><span>TVA (%)</span><input type="number" data-recfield="vatRate" data-rec="${rec.id}" value="${rec.vatRate == null ? 20 : rec.vatRate}"/></label>
        <label class="field"><span>Catégorie</span><select data-recfield="categoryName" data-rec="${rec.id}">${catOpts}</select></label>
        <label class="field"><span>Société</span><select data-recfield="companyId" data-rec="${rec.id}">${comOpts}</select></label>`;
    }
    return `<div class="card" style="margin-bottom:12px">${head}${fields}
      <div class="inline" style="margin-top:6px"><span class="grow muted" style="font-size:12px">${recCount(rec.id)} élément(s) généré(s)${rec.lastGenerated ? ` · dernier : ${fmtDate(rec.lastGenerated)}` : ""}</span>
        <button class="btn ghost small" data-del-rec="${rec.id}">Supprimer</button></div></div>`;
  }).join("");
  return `<div class="toolbar"><span class="grow muted" style="font-size:13px">Modèles générant automatiquement des factures ou tâches à chaque échéance.</span>
      <button class="btn small" data-add-rec="invoice">+ Facture</button>
      <button class="btn small" data-add-rec="task">+ Tâche</button></div>
    ${state.recurrences.length ? cards : '<div class="center-empty">Aucune récurrence.</div>'}
    <div class="inline" style="margin-top:8px"><button class="btn secondary small" data-gen-rec>↻ Générer les échéances dues</button></div>`;
}

// ----------------------------- Import bancaire (CSV / OFX) -----------------------------
let bankImport = { companyId: "", rows: [], fileName: "" };
function parseNumberFR(s) {
  if (typeof s === "number") return s;
  s = String(s).trim().replace(/\s/g, "").replace(/[€$]/g, "");
  if (!s) return NaN;
  if (s.indexOf(",") > -1 && s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  return parseFloat(s);
}
function parseDateAny(s) {
  s = String(s).trim(); let m;
  if ((m = s.match(/^(\d{4})[-\/](\d{2})[-\/](\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = s.match(/^(\d{2})[\/\-.](\d{2})[\/\-.](\d{2,4})/))) { let y = m[3]; if (y.length === 2) y = "20" + y; return `${y}-${m[2]}-${m[1]}`; }
  if ((m = s.match(/^(\d{8})$/))) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return "";
}
function splitCSVLine(line, delim) {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else { if (ch === '"') q = true; else if (ch === delim) { out.push(cur); cur = ""; } else cur += ch; }
  }
  out.push(cur); return out;
}
function detectDelim(l) { const c = { ";": (l.match(/;/g) || []).length, "\t": (l.match(/\t/g) || []).length, ",": (l.match(/,/g) || []).length }; return Object.keys(c).sort((a, b) => c[b] - c[a])[0]; }
function parseCSVBank(text) {
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim() !== "");
  if (!lines.length) return [];
  let headerIdx = -1, delim = ";", cols = [];
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const d = detectDelim(lines[i]);
    const cells = splitCSVLine(lines[i], d).map((x) => x.toLowerCase().trim());
    if (cells.some((c) => c.includes("date")) && cells.some((c) => c.includes("montant") || c.includes("débit") || c.includes("debit") || c.includes("crédit") || c.includes("credit"))) { headerIdx = i; delim = d; cols = cells; break; }
  }
  if (headerIdx === -1) {
    delim = detectDelim(lines[0]);
    return lines.map((l) => { const c = splitCSVLine(l, delim); const date = parseDateAny(c[0] || ""); const amount = parseNumberFR(c[c.length - 1] || ""); const label = (c.slice(1, c.length - 1).join(" ") || "").trim() || "Opération"; return (date && !isNaN(amount)) ? { date, label, amount } : null; }).filter(Boolean);
  }
  const find = (keys) => cols.findIndex((c) => keys.some((k) => c.includes(k)));
  const iDate = find(["date de comptab", "date d'opé", "date ope", "date val", "date"]);
  const iLabel = find(["libellé", "libelle", "description", "nature", "motif", "détail", "detail", "intitulé", "intitule", "opération", "operation"]);
  const iAmount = find(["montant"]);
  const iDebit = find(["débit", "debit"]);
  const iCredit = find(["crédit", "credit"]);
  const rows = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const c = splitCSVLine(lines[i], delim); if (c.length < 2) continue;
    const date = parseDateAny(c[iDate] || ""); if (!date) continue;
    let amount;
    if (iAmount > -1 && (c[iAmount] || "").trim() !== "") amount = parseNumberFR(c[iAmount]);
    else { const deb = iDebit > -1 ? parseNumberFR(c[iDebit]) : NaN; const cred = iCredit > -1 ? parseNumberFR(c[iCredit]) : NaN; amount = (!isNaN(cred) && cred !== 0) ? Math.abs(cred) : (!isNaN(deb) && deb !== 0 ? -Math.abs(deb) : NaN); }
    if (isNaN(amount)) continue;
    rows.push({ date, label: (iLabel > -1 ? c[iLabel] : "").trim() || "Opération", amount });
  }
  return rows;
}
function parseOFX(text) {
  const rows = []; const blocks = text.split(/<STMTTRN>/i).slice(1);
  blocks.forEach((b) => {
    const g = (tag) => { const m = b.match(new RegExp("<" + tag + ">([^<\\r\\n]*)", "i")); return m ? m[1].trim() : ""; };
    const amount = parseFloat(g("TRNAMT").replace(",", ".")); const dt = g("DTPOSTED").slice(0, 8);
    const date = dt.length === 8 ? `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}` : "";
    const label = (g("NAME") || g("MEMO") || "Opération").trim();
    if (!isNaN(amount) && date) rows.push({ date, label, amount });
  });
  return rows;
}
function parseBankFile(text, name) {
  if (/<OFX>/i.test(text) || /<STMTTRN>/i.test(text) || /\.ofx$/i.test(name || "")) return parseOFX(text);
  return parseCSVBank(text);
}
function financeImport() {
  const compOpts = ['<option value="">Choisir la société / le compte…</option>'].concat(state.companies.map((c) => `<option value="${c.id}" ${c.id === bankImport.companyId ? "selected" : ""}>${esc(c.name || "Sans nom")}</option>`)).join("");
  const rows = bankImport.rows;
  let preview = "";
  if (rows.length) {
    const credit = rows.filter((r) => r.amount > 0).reduce((t, r) => t + r.amount, 0);
    const debit = rows.filter((r) => r.amount < 0).reduce((t, r) => t + r.amount, 0);
    const list = rows.map((r, i) => `<tr>
      <td style="text-align:center"><input type="checkbox" data-bankrow="${i}" checked style="width:auto"/></td>
      <td style="white-space:nowrap">${fmtDate(r.date)}</td>
      <td>${esc(r.label)}</td>
      <td style="text-align:right;white-space:nowrap;color:${r.amount >= 0 ? "var(--positive)" : "#d23c3c"}">${euros(r.amount)}</td></tr>`).join("");
    preview = `<div class="section-h">${rows.length} opération(s) détectée(s)${bankImport.fileName ? ` · ${esc(bankImport.fileName)}` : ""}</div>
      <div class="card" style="padding:8px">
        <div style="overflow-x:auto"><table class="bank-table">
          <thead><tr><th></th><th>Date</th><th>Libellé</th><th style="text-align:right">Montant</th></tr></thead>
          <tbody>${list}</tbody></table></div>
        <div class="inline" style="margin-top:10px;font-size:14px"><span class="grow muted">Crédits ${euros(credit)} · Débits ${euros(debit)}</span></div>
      </div>
      <div class="inline" style="margin-top:12px">
        <button class="btn" data-bank-csv-import>Importer les opérations cochées</button>
        <button class="btn ghost small" data-bank-clear>Annuler</button></div>`;
  }
  return `<div class="card">
      <div style="font-weight:600;margin-bottom:8px">Importer un relevé bancaire</div>
      <div class="muted" style="font-size:14px;line-height:1.5;margin-bottom:12px">Exporte un relevé depuis ta banque au format <strong>CSV</strong> ou <strong>OFX</strong>, puis charge-le ici. Les opérations sont ajoutées comme factures <em>payées</em> (crédit = recette, débit = dépense) et alimentent la trésorerie.</div>
      <label class="field"><span>Rattacher au compte</span><select id="bankCompany">${compOpts}</select></label>
      <label class="field"><span>Fichier du relevé (CSV ou OFX)</span><input type="file" id="bankFile" accept=".csv,.ofx,.txt,text/csv"/></label>
    </div>
    ${preview}
    <div class="muted" style="font-size:12px;margin-top:12px;line-height:1.5">⚠️ Ces opérations sont des mouvements de trésorerie réels (montants TTC, TVA 0). Si tu saisis aussi les factures à la main, tu peux avoir un double comptage : range les opérations importées dans une catégorie dédiée pour les distinguer. Les doublons d'un même relevé ré-importé sont automatiquement ignorés.</div>`;
}
function doBankImport() {
  if (!bankImport.companyId) { alert("Choisis d'abord la société / le compte de rattachement."); return; }
  const chosen = [];
  document.querySelectorAll("[data-bankrow]").forEach((cb) => { if (cb.checked) chosen.push(bankImport.rows[Number(cb.dataset.bankrow)]); });
  if (!chosen.length) { alert("Aucune opération sélectionnée."); return; }
  const existing = new Set(state.invoices.filter((v) => v.bankKey).map((v) => v.bankKey));
  let added = 0, skipped = 0;
  chosen.forEach((r) => {
    const key = `${bankImport.companyId}|${r.date}|${r.amount.toFixed(2)}|${r.label}`;
    if (existing.has(key)) { skipped++; return; }
    existing.add(key);
    state.invoices.push({ id: uid(), title: r.label, reference: "", direction: r.amount >= 0 ? "recette" : "depense", status: "payee", amount: Math.abs(r.amount), vatRate: 0, startDate: r.date, hasDueDate: false, dueDate: "", paymentDate: r.date, companyId: bankImport.companyId, contactId: null, categoryName: "", bankKey: key });
    added++;
  });
  save();
  bankImport.rows = []; bankImport.fileName = "";
  alert(`Import terminé : ${added} opération(s) ajoutée(s)${skipped ? `, ${skipped} déjà présente(s) ignorée(s)` : ""}.`);
  financeTab = "factures"; render();
}

// ----------------------------- Banque (relevés et factures lus sur le Drive) -----------------------------
// Le script Apps Script « Operations01 banque » (appsscript-banque.gs) lit les relevés SG et
// les factures PDF déjà sur le Drive et remplit operations01-banque.json. Ici : import des
// opérations en écritures, catégorisation par règles, rapprochement avec les factures, alertes.
let banqueStore = null, banqueLoading = false, banqueError = "", banqueLoadedAt = 0;
const banqueOpen = {};   // relevé (fileId) déplié
const banqueVisible = () => view.section === "finances" && (financeTab === "banque" || financeTab === "import" || financeTab === "transactions" || financeTab === "rapprochement") && !view.detailId;
async function loadBanque(force) {
  if (!(window.DriveSync && DriveSync.readBanque && DriveSync.isConnected()) || banqueLoading) return;
  if (!force && banqueStore && Date.now() - banqueLoadedAt < 60000) return;
  banqueLoading = true; banqueLoadedAt = Date.now();
  if (banqueVisible()) render();
  try {
    const d = await DriveSync.readBanque();
    if (d) { banqueStore = d; banqueError = ""; } else banqueError = "Fichier illisible.";
  } catch (e) { banqueError = e.message || "erreur"; }
  banqueLoading = false;
  if (banqueVisible()) render();
}
const banqueReleves = () => (banqueStore && banqueStore.releves) || [];
const banqueFactures = () => (banqueStore && banqueStore.factures) || [];
const banqueOps = () => banqueReleves().reduce((acc, r) => acc.concat((r.ops || []).map((o) => Object.assign({ _compte: r.compte, _titulaire: r.titulaire }, o))), []);
const bankHaystack = (op) => ((op.nature || "") + " " + (op.detail || "")).toUpperCase();
// Contrepartie : « DE: ENGIE ID: … » → ENGIE ; « POUR: SAS DUPONT ET CIE REF: … » → SAS DUPONT ET CIE.
function bankCounterparty(op) {
  const d = " " + (op.detail || "") + " ";
  const m = /(?:POUR CPTE DE:|DE:|POUR:)\s*(.+?)\s+(?:ID:|REF:|REF |DATE:|MOTIF:|REMISE|CHEZ:|MANDAT|\d{2} \d{2} SG)/.exec(d) || /(?:POUR CPTE DE:|DE:|POUR:)\s*([^:]{2,40})$/.exec(d.trim());
  if (m) return m[1].trim();
  // Paiement par carte au format « CARTE X1234 28/01 COMMERCANT*REF-123 » : le commerçant, sans sa référence.
  const c = /^CARTE\s*X\d{4}\s*\d{2}\/\d{2}\s*(.+)$/i.exec(String(op.nature || "").trim());
  if (c) { const s = c[1].replace(/\*.*$/, "").replace(/(\s+\S*\d\S*)+$/, "").trim(); if (s.length >= 2) return s; }
  return "";
}
function bankOpLabel(op) {
  const n = (op.nature || "").toUpperCase(), who = bankCounterparty(op) || op.tiers || "";
  if (/^FACT/.test(n)) return "Frais bancaires (facturation)";
  if (/ECHEANCEPRET|ECHEANCE PRET/.test(n)) return "Échéance de prêt " + (n.match(/N°\s*(\d+)/) ? "n°" + n.match(/N°\s*(\d+)/)[1] : "").trim() + (/PGE/.test(bankHaystack(op)) ? " (garantie PGE)" : "");
  if (/COTISATION/.test(n)) return "Cotisation bancaire Jazz Pro";
  if (/FRAIS/.test(n)) return "Frais bancaires" + (/ETUDE/.test(n) ? " (frais d'étude)" : "");
  if (/CION|COMMISSION/.test(n)) return "Commission de tenue de compte";
  if (/PRELEVEMENT|PRLV/.test(n)) return "Prélèvement " + (who || n);
  if (/VIR/.test(n) && /EMIS/.test(n)) return "Virement à " + (who || "?");
  if (/VIR/.test(n)) return "Virement de " + (who || "?");
  if (/CARTE|CB |PAIEMENT/.test(n)) return "Carte " + (who || (op.detail || "").slice(0, 40));
  if (/REMISE|CHEQUE|CHQ/.test(n)) return "Remise " + (who || (op.detail || "").slice(0, 40));
  return who ? who : (op.nature || "Opération");
}
// Règles par défaut (si aucune règle personnelle ne s'applique). `noReceipt` : le relevé
// ou l'avis d'échéance suffit, aucune facture n'est attendue.
const DEFAULT_BANK_RULES = [
  // Prime de garantie de l'État d'un PGE : une commission, pas une part de l'échéance.
  { re: /PGE - PRIME/, cat: "Frais bancaires", nature: "charge", noReceipt: true },
  { re: /ECHEANCEPRET|ECHEANCE PRET/, cat: "Emprunts", nature: "charge", noReceipt: true },
  { re: /COTISATION.*JAZZ|FRAIS|CIONS?TENUE|COMMISSION|^FACT SGT/, cat: "Frais bancaires", nature: "charge", noReceipt: true },
  { re: /URSSAF/, cat: "Charges sociales", nature: "charge", noReceipt: true },
  { re: /DGFIP.*TVA|TVA\d|MOTIF: TVA/, cat: "TVA", nature: "bilan", noReceipt: true },   // TVA reversée à l'État : hors résultat
  { re: /DGFIP|IMPOT|TRESOR PUBLIC/, cat: "Impôts et taxes", nature: "charge", noReceipt: true },
  { re: /AG2R|MALAKOFF|HUMANIS|KLESIA|RETRAITE|PREVOYANCE/, cat: "Retraite et prévoyance", nature: "charge", noReceipt: true },
  { re: /SOGECAP|SOGESSUR|ASSURANCE|AXA |ALLIANZ|MAIF|MACIF|GENERALI/, cat: "Assurances", nature: "charge", noReceipt: false },
  { re: /BOUYGUES|ORANGE|SFR|FREE MOBILE|FREE TELECOM|OVH|GOOGLE|MICROSOFT|APPLE\.COM/, cat: "Télécom et informatique", nature: "charge", noReceipt: false },
  { re: /ENGIE|EDF|TOTALENERGIES|GRDF|VEOLIA|SUEZ/, cat: "Énergie et fluides", nature: "charge", noReceipt: false },
  { re: /AUTOROUTES|VINCI|SANEF|APRR|SNCF|UBER|AIR FRANCE|EASYJET|HOTEL/, cat: "Déplacements", nature: "charge", noReceipt: false },
];
const normName = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\b(SAS|SASU|SARL|EURL|SCI|SA|SNC)\b/g, "").replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
// Virement interne : la contrepartie est l'une de mes sociétés (titulaires des relevés ou sociétés du Groupe).
// Virement interne : entre deux comptes de la même société (titulaires des relevés, sociétés rattachées à un compte).
// Une autre société suivie dans l'app (holding, société sœur) est un tiers : ses virements sont des achats, des ventes
// ou des règlements de dettes, pas des virements internes.
function bankInternalFor(op) {
  const who = normName(bankCounterparty(op)); if (!who) return false;
  const titulaires = new Set(Object.values(state.bankMap || {}).concat((state.accounts || []).map((a) => a.companyId)).filter(Boolean));
  const mine = []
    .concat(((banqueStore && banqueStore.comptes) || []).map((c) => normName(c.titulaire)))
    .concat(state.companies.filter((c) => titulaires.has(c.id)).map((c) => normName(c.name)))
    .filter((x) => x.length >= 3 && x !== normName(op._titulaire));
  return mine.some((m) => who === m || who.indexOf(m) === 0 || m.indexOf(who) === 0);
}
// Virement vers (ou depuis) un associé : par défaut un remboursement de créance (frais avancés,
// charges d'un exercice précédent), hors résultat. Les associés sont les contacts « Associé ».
function bankAssociateOf(op) {
  const who = normName(bankCounterparty(op)); if (!who) return null;
  return state.contacts.filter((c) => c.category === "associe").find((c) => {
    const words = normName(`${c.firstName || ""} ${c.lastName || ""}`).split(" ").filter((w) => w.length >= 2);
    return words.length && words.every((w) => (" " + who + " ").indexOf(" " + w + " ") > -1);
  }) || null;
}
const bankAssociateFor = (op) => !!bankAssociateOf(op);
function bankRuleFor(op) {
  const hay = bankHaystack(op);
  const sens = op.montant >= 0 ? "credit" : "debit";
  const own = [...state.bankRules].filter((r) => r.motif && (!r.sens || r.sens === sens) && !MOTIF_GENERIQUE.test(String(r.motif).toUpperCase().trim())).sort((a, b) => b.motif.length - a.motif.length).find((r) => hay.indexOf(String(r.motif).toUpperCase()) > -1);
  if (own) return { categoryName: own.categoryName || "", noReceipt: !!own.noReceipt, source: "règle", vatRate: Number(own.vatRate) > 0 ? Number(own.vatRate) : 0 };
  if (bankInternalFor(op)) return { categoryName: CAT_INTERNE, noReceipt: true, source: "interne", nature: "bilan" };
  if (bankAssociateFor(op)) return { categoryName: CAT_REMBOURSEMENT, noReceipt: true, source: "associé", nature: "bilan" };
  const d = DEFAULT_BANK_RULES.find((x) => x.re.test(hay));
  if (d) return { categoryName: d.cat, noReceipt: d.noReceipt, source: "défaut", nature: d.nature };
  return { categoryName: "", noReceipt: false, source: null };
}
// Identifiant d'une catégorie créée par l'app : fixe, tiré du nom. Deux appareils qui la créent chacun de leur côté
// avant de se synchroniser n'en font qu'une à la fusion (avec un identifiant au hasard, chacun gardait la sienne).
const catIdDe = (name) => "cat-" + normName(name).toLowerCase().replace(/ /g, "-");
function ensureCategory(name, nature) {
  if (!name) return;
  if (state.categories.some((c) => c.name === name)) return;
  const id = catIdDe(name);
  state.categories.push({ id: state.categories.some((c) => c.id === id) ? uid() : id, name, nature: nature || "charge" });
}
// Société rattachée à un compte : correspondance mémorisée, sinon devinée d'après le titulaire.
function bankCompanyFor(compte, titulaire) {
  const m = state.bankMap[compte]; if (m && state.companies.some((c) => c.id === m)) return m;
  const t = normName(titulaire); if (!t) return null;
  const c = state.companies.find((x) => { const n = normName(x.name); return n && (n === t || n.indexOf(t) === 0 || t.indexOf(n) === 0 || t.split(" ")[0] === n.split(" ")[0]); });
  return c ? c.id : null;
}
const invoiceOfOp = (opId) => state.invoices.find((v) => v.bankOpId === opId);
// ---- Factures clients (émises par CHOICE, lues par le script dans les dossiers FACTURATION…) ----
// Le script les lit à part (numéro, client, HT, TVA, TTC, échéance). L'app les importe en produits
// (montant HT), rattache le virement reçu qui cite le numéro (« FACTURE FA SOCIETE-12345 »,
// « 12345 SOCIETE CLIENT »…) et fusionne l'écriture que ce virement avait créée.
const banqueFacturesClients = () => banqueFactures().filter((f) => f.client && f.client.numero);
const invoiceNumberOf = (v) => { const m = /\b(\d{5})\b/.exec(String(v.reference || "")) || /\b(\d{5})\b/.exec(String(v.title || "")); return m ? m[1] : null; };
// Le numéro figure dans la référence ou l'intitulé (« 12345 - Client… »), jamais dans le libellé d'un virement importé.
const clientInvoiceByNumber = (num) => state.invoices.find((v) => v.direction === "recette" && invoiceNumberOf(v) === num);
function knownClientNumbers() {
  return new Set(banqueFacturesClients().map((f) => f.client.numero).concat(state.invoices.filter((v) => v.direction === "recette" && !v.bankOpId).map(invoiceNumberOf).filter(Boolean)));
}
function bankOpClientNumber(op, known) {
  if (!(op.montant > 0)) return null;
  known = known || knownClientNumbers();
  const hay = bankHaystack(op), re = /\b(\d{5})\b/g; let m;
  while ((m = re.exec(hay))) if (known.has(m[1])) return m[1];
  return null;
}
function clientCompanyId() {
  const c = state.companies.find((x) => /CHOICE/i.test(x.name || "")) || state.companies.find((x) => Object.values(state.bankMap).indexOf(x.id) > -1) || state.companies[0];
  return c ? c.id : null;
}
let clientsAll = false;
const CLIENTS_DEPUIS = "2026-01-01";
function clientFacturesPending() {
  const linked = new Set(state.invoices.map((v) => v.bankFactureId).filter(Boolean));
  const dec = state.rapDecisions || {};   // une facture remplacée par une autre n'est plus proposée
  return banqueFacturesClients().filter((f) => !linked.has(f.fileId) && !dec["fr:" + f.client.numero] && (clientsAll || (f.client.date || f.date || "") >= CLIENTS_DEPUIS))
    .sort((a, b) => (b.client.date || b.date || "").localeCompare(a.client.date || a.date || ""));
}
// Le virement qui encaisse une facture client : il cite son numéro ; à défaut, même montant TTC au
// centime et nom du client dans le libellé (« DUPONTPACK » pour DUPONT), reçu après la date de facture.
const clientNameMatches = (client, who) => { const a = normName(client).split(" ")[0], b = normName(who).split(" ")[0]; return !!(a && b && a.length >= 3 && b.length >= 3 && (a.indexOf(b) === 0 || b.indexOf(a) === 0)); };
const opFreeForClient = (o) => { const ex = invoiceOfOp(o.id); return !ex || !invoiceNumberOf(ex); };
function clientPaymentOp(c) {
  const num = c.numero, known = new Set([num]);
  const ops = banqueOps().filter((o) => o.montant > 0 && opFreeForClient(o));
  return ops.find((o) => bankOpClientNumber(o, known) === num)
    || (c.ttc != null ? ops.find((o) => Math.abs(o.montant - c.ttc) < 0.005 && (!c.date || o.date >= c.date) && clientNameMatches(c.client, bankCounterparty(o) || o.tiers || "")) : null)
    || null;
}
function clientFactureForOp(op) {
  if (!(op.montant > 0)) return null;
  const linked = new Set(state.invoices.map((v) => v.bankFactureId).filter(Boolean));
  return banqueFacturesClients().find((f) => !linked.has(f.fileId) && f.client.ttc != null && Math.abs(f.client.ttc - op.montant) < 0.005 && (!f.client.date || op.date >= f.client.date) && clientNameMatches(f.client.client, bankCounterparty(op) || op.tiers || "")) || null;
}
// Facture émise déjà dans l'app et pas encore encaissée, que ce virement règle : même montant TTC au centime,
// reçu après la date de la facture, au nom du client (la plus ancienne s'il y en a plusieurs).
function clientInvoiceForOp(op) {
  if (!(op.montant > 0)) return null;
  const who = bankCounterparty(op) || op.tiers || op.detail || "";
  return state.invoices.filter((v) => v.direction === "recette" && !v.bankOpId && v.status !== "payee" && invoiceNumberOf(v) && Math.abs(invTTC(v) - op.montant) < 0.005
    && (!v.startDate || op.date >= v.startDate) && clientNameMatches(cdrClient(v), who))
    .sort((a, b) => String(a.startDate || "").localeCompare(String(b.startDate || "")))[0] || null;
}
function markClientInvoicePaid(v, op) {
  state.invoices = state.invoices.filter((x) => !(x.bankOpId === op.id && x.id !== v.id && !invoiceNumberOf(x)));   // l'écriture créée par le virement : fusionnée
  v.status = "payee"; v.paymentDate = op.date; v.bankOpId = op.id; v.bankCompte = op._compte || v.bankCompte; v.bankDetail = (op.detail || "").slice(0, 200); v.payMode = "compte";
  const cid = state.bankMap[op._compte]; if (!v.accountId && cid) { const acc = companyAccounts(cid)[0]; if (acc) v.accountId = acc.id; }
}
// Facture fournisseur comptabilisée « à payer » que ce débit règle : même TTC au centime, nom du fournisseur (lu
// sur la pièce) dans le libellé, débit pas plus d'un mois avant la facture ; la plus ancienne d'abord. Le virement
// règle la facture déjà comptée : il ne fait pas une seconde charge.
function fournisseurLu(v) { const q = (banqueStore && banqueStore.qualifs) || {}, l = v.bankFactureId ? q[v.bankFactureId] : null; return (l && l.emetteur) || v.fournisseur || ""; }
function nomDansLibelle(nom, op) {
  const n = normName(nom), hay = " " + normName(bankHaystack(op)) + " ";
  if (n.length >= 5 && hay.indexOf(" " + n + " ") > -1) return true;
  return n.split(" ").some((w) => w.length >= 5 && !/^(FACTURE|INVOICE|SERVICES?|FRANCE|GROUPE|SOCIETE|COMPANY)$/.test(w) && hay.indexOf(" " + w + " ") > -1);
}
function supplierInvoiceForOp(op) {
  if (!(op.montant < 0) || !op.date) return null;
  const amt = Math.abs(op.montant);
  return state.invoices.filter((v) => v.direction === "depense" && v.status === "aPayer" && !v.bankOpId && !v.provisoire && Math.abs(invTTC(v) - amt) < 0.005
    && (!v.startDate || (new Date(op.date) - new Date(v.startDate)) / 86400000 >= -31) && nomDansLibelle(fournisseurLu(v), op))
    .sort((a, b) => String(a.startDate || "").localeCompare(String(b.startDate || "")) || String(a.reference || "").localeCompare(String(b.reference || ""), "fr", { numeric: true }))[0] || null;
}
function markSupplierPaid(v, op) {
  v.status = "payee"; v.paymentDate = op.date; v.bankOpId = op.id; v.bankCompte = op._compte || v.bankCompte; v.bankDetail = (op.detail || "").slice(0, 200); v.payMode = "compte";
  const cid = state.bankMap[op._compte]; if (!v.accountId && cid) { const acc = companyAccounts(cid)[0]; if (acc) v.accountId = acc.id; }
}
function importClientFacture(f) {
  const c = f.client, num = c.numero, cid = clientCompanyId();
  let v = clientInvoiceByNumber(num), created = false;
  if (!v) {
    v = { id: uid(), title: `${num} - ${c.client || "Client"}`, reference: "CHOICE-" + num, direction: "recette", status: "emise",
      amount: c.ht != null ? c.ht : (f.montant || 0), vatRate: c.ht ? Math.round((c.tva || 0) / c.ht * 100) : 20,
      startDate: c.date || f.date || todayISO(), hasDueDate: !!c.echeance, dueDate: c.echeance || "", paymentDate: "",
      companyId: cid, contactId: null, categoryName: "", payMode: "compte", accountId: null, associateId: null, receiptUrl: f.url, noReceipt: false, bankFactureId: f.fileId };
    state.invoices.push(v); created = true;
  } else {
    if (!v.reference) v.reference = "CHOICE-" + num;
    if (!v.receiptUrl) v.receiptUrl = f.url;
    v.bankFactureId = f.fileId; v.noReceipt = false;
    if (!(v.amount > 0) && c.ht != null) v.amount = c.ht;
    if (!v.dueDate && c.echeance) { v.dueDate = c.echeance; v.hasDueDate = true; }
    if (!v.companyId) v.companyId = cid;
    if (v.status === "aEmettre") v.status = "emise";
  }
  if (c.client) { const cat = c.client.trim(); ensureCategory(cat, "produit"); if (!v.categoryName) v.categoryName = cat; }
  if (!v.contactId && c.client) { const n = normName(c.client); const ct = state.contacts.find((x) => { const o = normName(x.organization); return o && (o === n || n.indexOf(o) === 0 || o.indexOf(n) === 0); }); if (ct) v.contactId = ct.id; }
  if (!v.bankOpId) { const op = clientPaymentOp(c); if (op) markClientInvoicePaid(v, op); }
  return { v, created };
}
// Facture émise remplacée par une autre (montant corrigé, facture refaite) : l'écriture de l'ancienne quitte l'app —
// son PDF reste sur le Drive —, et son numéro renvoie au nouveau : un virement qui cite l'ancien règle le nouveau, et
// l'ancien PDF n'est plus proposé à l'import. La décision est gardée : « fr:<ancien numéro> » → nouveau numéro.
function numRemplacant(num) { const dec = state.rapDecisions || {}; let n = num, k = 0; while (n && dec["fr:" + n] && k++ < 10) n = dec["fr:" + n]; return n; }
function remplacantsPossibles(v) {
  const num = invoiceNumberOf(v), client = cdrClient(v), dec = state.rapDecisions || {}, linked = new Set(state.invoices.map((x) => x.bankFactureId).filter(Boolean));
  const app = state.invoices.filter((x) => x.id !== v.id && x.direction === "recette" && invoiceNumberOf(x) && invoiceNumberOf(x) !== num && clientNameMatches(cdrClient(x), client))
    .map((x) => ({ num: invoiceNumberOf(x), date: x.startDate, ht: Number(x.amount) || 0, v: x }));
  const drive = banqueFacturesClients().filter((f) => !linked.has(f.fileId) && f.client.numero !== num && !dec["fr:" + f.client.numero] && clientNameMatches(f.client.client || "", client) && !app.some((a) => a.num === f.client.numero))
    .map((f) => ({ num: f.client.numero, date: f.client.date || f.date, ht: f.client.ht != null ? f.client.ht : f.montant, f }));
  // Une facture de remplacement est datée du même jour ou après celle qu'elle remplace.
  return drive.concat(app).filter((c) => String(c.date || "") >= String(v.startDate || "")).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
}
function remplacerFacture(v, cand) {
  const num = invoiceNumberOf(v); if (!num || !cand || v.bankOpId) return null;
  const cible = cand.v || importClientFacture(cand.f).v;
  rapDec()["fr:" + num] = invoiceNumberOf(cible);
  state.invoices = state.invoices.filter((x) => x.id !== v.id);
  return cible;
}
function ouvrirRemplacer(id) {
  const v = state.invoices.find((x) => x.id === id); if (!v) return;
  const num = invoiceNumberOf(v), C = remplacantsPossibles(v), client = cdrClient(v) || "ce client";
  const ligne = (c, i) => `<label class="rf-c"><input type="radio" name="rf" value="${i}" ${i === 0 ? "checked" : ""}/><span class="rf-t"><strong>Facture ${esc(c.num)}</strong> · ${esc(fmtDate(c.date))}<span class="muted rf-s">${c.f ? "Sur le Drive, pas encore dans l'app : elle y sera ajoutée" : "Déjà dans l'app" + (c.v.status === "payee" ? " · payée" : "")}</span></span><span class="rf-mt">${euros(c.ht)} HT</span></label>`;
  const corps = v.bankOpId ? `<div class="cdr-rc-res">Cette facture est rattachée à un encaissement du relevé : elle ne peut pas être remplacée.</div>`
    : C.length ? `<div class="rf-liste">${C.map(ligne).join("")}</div>`
    : `<div class="cdr-rc-res">Aucune autre facture de ${esc(client)} n'est encore lue. Déposez la nouvelle facture dans le dossier de facturation du Drive : le script la lit à son prochain passage (dans l'heure). Revenez ensuite ici.</div>`;
  showModal(`<div class="modal-head"><strong class="grow">Remplacer la facture ${esc(num)}</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <div class="muted" style="font-size:13px;margin-bottom:10px">La facture ${esc(num)} (${euros(v.amount)} HT) quitte le chiffre d'affaires ; celle que vous choisissez la remplace. Son PDF reste sur le Drive. Un virement qui citerait le ${esc(num)} réglera la nouvelle.</div>
    ${corps}
    <div class="inline" style="justify-content:flex-end;margin-top:12px;gap:8px"><button class="btn secondary" data-rf-annuler>Annuler</button>${C.length && !v.bankOpId ? '<button class="btn" data-rf-ok>Remplacer</button>' : ""}</div>`);
  document.querySelectorAll("[data-modal-close], [data-rf-annuler]").forEach((b) => (b.onclick = closeModal));
  const ok = document.querySelector("[data-rf-ok]"); if (!ok) return;
  ok.onclick = () => {
    const r = document.querySelector('input[name="rf"]:checked'), cible = r && remplacerFacture(v, C[Number(r.value)]); if (!cible) return;
    save(); closeModal(); view = { section: "finances", detailId: cible.id }; render();
    toast(`Facture ${num} remplacée par la ${invoiceNumberOf(cible)}.`);
  };
}
function importClientFactures(list) {
  let created = 0, completed = 0, paid = 0;
  list.forEach((f) => { const r = importClientFacture(f); if (r.created) created++; else completed++; if (r.v.bankOpId) paid++; });
  if (list.length) save();
  return { created, completed, paid };
}
// ---- Alertes bancaires (mails SG / CM lus par le script) : opérations provisoires ----
// Une alerte devient une opération provisoire tant qu'aucun relevé ne porte la même opération
// (même compte ou même banque, même montant, date à ± 4 jours). À l'import du relevé, l'écriture
// provisoire est rattachée à l'opération réelle au lieu d'être créée en double.
const ALERTE_JOURS = 4;
const daysBetween = (a, b) => Math.abs((new Date(a + "T12:00:00") - new Date(b + "T12:00:00")) / 86400000);
const banqueAlertes = () => ((banqueStore && banqueStore.alertes) || []).filter((a) => a.montant != null && a.date);
function alertCompte(a) {
  const comptes = (banqueStore && banqueStore.comptes) || [];
  if (a.compteFin) { const c = comptes.find((x) => String(x.compte).endsWith(a.compteFin)); if (c) return c.compte; }
  const ofBank = [...new Set(banqueReleves().filter((r) => r.banque === a.banque).map((r) => r.compte))];
  return ofBank.length === 1 ? ofBank[0] : (comptes.length === 1 ? comptes[0].compte : null);
}
const alertSigned = (a) => (a.sens === "credit" ? 1 : -1) * Math.abs(a.montant);
function alertConfirmedBy(a) {
  const compte = alertCompte(a), amt = alertSigned(a);
  return banqueOps().find((o) => (!compte || o._compte === compte) && Math.abs(o.montant - amt) < 0.005 && daysBetween(o.date, a.date) <= ALERTE_JOURS) || null;
}
const invoiceOfAlert = (id) => state.invoices.find((v) => v.bankAlertId === id);
function alertesProvisoires() { return banqueAlertes().filter((a) => !alertConfirmedBy(a) && !invoiceOfAlert(a.mail)); }
function importAlerte(a) {
  if (invoiceOfAlert(a.mail)) return null;
  const compte = alertCompte(a), cid = compte ? bankCompanyFor(compte) : clientCompanyId();
  if (!cid) return null;
  const acc = companyAccounts(cid)[0];
  const op = { nature: a.sens === "credit" ? "VIR RECU" : /carte|paiement/i.test(a.sujet + " " + a.texte) ? "CARTE" : "PRELEVEMENT", detail: a.libelle, tiers: a.libelle, montant: alertSigned(a), _compte: compte, _titulaire: "" };
  // Paiement d'une facture fournisseur déjà comptée « à payer » : pas d'écriture provisoire, le relevé la réglera.
  if (supplierInvoiceForOp(Object.assign({ date: a.date }, op))) return null;
  const rule = bankRuleFor(op), mt = htAuTaux(Math.abs(op.montant), rule.vatRate);
  if (rule.categoryName) ensureCategory(rule.categoryName, rule.nature || (op.montant >= 0 ? "produit" : "charge"));
  const v = { id: uid(), title: bankOpLabel(op), reference: "", direction: op.montant >= 0 ? "recette" : "depense", status: "payee",
    amount: mt.amount, vatRate: mt.vatRate, startDate: a.date, hasDueDate: false, dueDate: "", paymentDate: a.date,
    companyId: cid, contactId: null, categoryName: rule.categoryName, payMode: "compte", accountId: acc ? acc.id : null, associateId: null,
    receiptUrl: "", noReceipt: !!rule.noReceipt, bankAlertId: a.mail, bankCompte: compte, bankDetail: String(a.libelle || "").slice(0, 200), provisoire: true };
  state.invoices.push(v);
  return v;
}
function importAlertes(list) { let n = 0; list.forEach((a) => { if (importAlerte(a)) n++; }); if (n) save(); return n; }
// Écriture provisoire correspondant à une opération de relevé qui arrive : même montant, date proche.
function provisionalFor(op, compte) {
  return state.invoices.find((v) => v.provisoire && !v.bankOpId && (!v.bankCompte || !compte || v.bankCompte === compte)
    && Math.abs(invTTC(v) - Math.abs(op.montant)) < 0.005 && (v.direction === "recette") === (op.montant >= 0) && daysBetween(v.paymentDate || v.startDate, op.date) <= ALERTE_JOURS) || null;
}
// Importe les opérations nouvelles d'un relevé (ni déjà importées, ni ignorées) en écritures payées.
function importReleve(r) {
  const cid = bankCompanyFor(r.compte, r.titulaire);
  if (!cid) return { added: 0, error: "Indique d'abord à quelle société correspond le compte " + r.compte + "." };
  if (!state.bankMap[r.compte]) state.bankMap[r.compte] = cid;
  const acc = companyAccounts(cid)[0];
  let added = 0;
  const known = knownClientNumbers();
  (r.ops || []).forEach((op) => {
    if (state.bankSkip[op.id] || invoiceOfOp(op.id)) return;
    const full = Object.assign({ _compte: r.compte, _titulaire: r.titulaire }, op);
    // Virement reçu qui cite une facture client : c'est son encaissement, pas une nouvelle recette.
    const num = numRemplacant(bankOpClientNumber(full, known));   // le numéro d'une facture remplacée renvoie à la nouvelle
    if (num) {
      let v = clientInvoiceByNumber(num);
      if (!v) { const f = banqueFacturesClients().find((x) => x.client.numero === num); if (f) v = importClientFacture(f).v; }
      if (v) { if (!v.bankOpId) markClientInvoicePaid(v, full); added++; return; }
    } else if (op.montant > 0) {
      const f = clientFactureForOp(full);
      if (f) { const v = importClientFacture(f).v; if (!v.bankOpId) markClientInvoicePaid(v, full); added++; return; }
      // La facture émise est déjà dans l'app, pas encore encaissée : ce virement la règle.
      const v = clientInvoiceForOp(full);
      if (v) { markClientInvoicePaid(v, full); added++; return; }
    }
    // Débit qui règle une facture fournisseur déjà comptée « à payer » : elle devient payée (l'écriture provisoire
    // d'une alerte qui l'annonçait n'a plus lieu d'être).
    const sup = supplierInvoiceForOp(full);
    if (sup) { const pv = provisionalFor(op, r.compte); if (pv) state.invoices = state.invoices.filter((x) => x !== pv); markSupplierPaid(sup, full); added++; return; }
    const prov = provisionalFor(op, r.compte);
    if (prov) {   // l'alerte l'avait annoncée : on rattache l'écriture provisoire à l'opération réelle
      prov.bankOpId = op.id; prov.provisoire = false; prov.bankCompte = r.compte; prov.paymentDate = op.date; prov.startDate = op.date;
      prov.title = bankOpLabel(full); prov.bankDetail = (op.detail || "").slice(0, 200);
      added++; return;
    }
    const rule = bankRuleFor(full), mt = htAuTaux(Math.abs(op.montant), rule.vatRate);   // la règle peut porter un taux de TVA
    if (rule.categoryName) ensureCategory(rule.categoryName, rule.nature || (op.montant >= 0 ? "produit" : "charge"));
    state.invoices.push({ id: uid(), title: bankOpLabel(full), reference: "", direction: op.montant >= 0 ? "recette" : "depense", status: "payee",
      amount: mt.amount, vatRate: mt.vatRate, startDate: op.date, hasDueDate: false, dueDate: "", paymentDate: op.date,
      companyId: cid, contactId: null, categoryName: rule.categoryName, payMode: "compte", accountId: acc ? acc.id : null, associateId: null,
      receiptUrl: "", noReceipt: !!rule.noReceipt, bankOpId: op.id, bankCompte: r.compte, bankDetail: (op.detail || "").slice(0, 200) });
    added++;
  });
  if (added) save();
  return { added, error: "" };
}
// Factures candidates pour une opération : même montant (exact au centime, obligatoire), date proche, nom du fournisseur dans le libellé.
// Le montant retenu est le total du document (« Total TTC », « Net à payer »…), pas un montant
// intermédiaire qui y figurerait (TVA, ligne, autre facture) ; un document daté hors de la fenêtre
// FACTURE_AVANT_J avant / FACTURE_APRES_J après le paiement n'est pas proposé.
const FACTURE_AVANT_J = 120, FACTURE_APRES_J = 30;
function factureCandidates(op) {
  const amt = Math.abs(op.montant), hay = bankHaystack(op);
  const used = new Set(state.invoices.map((v) => v.bankFactureId).filter(Boolean));
  return banqueFactures().map((f) => {
    if (used.has(f.fileId) || f.client) return null;   // une facture client n'est pas le justificatif d'une dépense
    if (f.montant == null || Math.abs(f.montant - amt) >= 0.005) return null;
    let score = 3;
    if (f.date && op.date) {
      const days = (new Date(op.date) - new Date(f.date)) / 86400000;   // > 0 : document antérieur au paiement
      if (days > FACTURE_AVANT_J || days < -FACTURE_APRES_J) return null;
      if (Math.abs(days) <= 45) score += 1;
    }
    const words = normName((f.fournisseur || "") + " " + (f.nom || "")).split(" ").filter((w) => w.length >= 4 && !/^(INVOICE|FACTURE|RECU|PDF|\d+)$/.test(w));
    if (words.some((w) => hay.indexOf(w) > -1)) score += 2;
    return { f, score };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 3);
}
function applyFacture(inv, f) { inv.receiptUrl = f.url; inv.bankFactureId = f.fileId; inv.noReceipt = false; save(); }
// Factures du Drive dont aucun paiement n'est repéré (ni rapprochées, ni un montant identique parmi les opérations).
function facturesSansPaiement() {
  const used = new Set(state.invoices.map((v) => v.bankFactureId).filter(Boolean));
  const urls = new Set(state.invoices.map((v) => v.receiptUrl).filter(Boolean));
  const amounts = banqueOps().map((o) => Math.abs(o.montant));
  return banqueFactures().filter((f) => !f.client && f.montant != null && f.montant > 0 && !used.has(f.fileId) && !urls.has(f.url)
    && !amounts.some((a) => Math.abs(a - f.montant) < 0.005));
}
// Règle personnelle créée quand Grégory classe une opération : la contrepartie devient le motif.
// Une règle vaut pour un sens (débit ou crédit) : classer un paiement ne classe jamais un encaissement, ni l'inverse.
// Pas de règle sur un mot que portent toutes les opérations d'un type (« PAIEMENT », « VIR »…), sur un libellé
// qui contient un identifiant unique, ni sur le nom de la société elle-même : elle classerait des opérations sans rapport.
const MOTIF_GENERIQUE = /^(PAIEMENT|CARTE|CB|PRELEVEMENT|PRLV|VIR|VIREMENT|REMISE|CHEQUE|CHQ|FACT|FRAIS|RETRAIT|ECHEANCE|ECHEANCEPRET|COTISATION|COMMISSION|CION)$/;
const motifInutilisable = (motif) => MOTIF_GENERIQUE.test(motif) || /\d{4,}/.test(motif) || cdrMiens().indexOf(normName(motif)) > -1;
const sensOp = (op) => (op.montant >= 0 ? "credit" : "debit");
function learnBankRule(op, categoryName) {
  const motif = (bankCounterparty(op) || (op.nature || "").split(" ")[0] || "").toUpperCase().trim();
  if (!motif || motif.length < 3 || motifInutilisable(motif)) return null;
  const sens = sensOp(op);
  const ex = state.bankRules.find((r) => String(r.motif).toUpperCase() === motif && (!r.sens || r.sens === sens));
  if (ex) { ex.categoryName = categoryName; ex.sens = sens; return ex; }
  const r = { id: uid(), motif, categoryName, noReceipt: false, sens, createdAt: Date.now() };
  state.bankRules.push(r);
  // Les autres écritures importées sans catégorie, de même contrepartie et de même sens, suivent.
  banqueOps().forEach((o) => { if (sensOp(o) !== sens) return; const v = invoiceOfOp(o.id); if (v && !v.categoryName && bankHaystack(o).indexOf(motif) > -1) v.categoryName = categoryName; });
  return r;
}
// ---- Justificatifs à retrouver dans les mails ----
// Pour une écriture importée du relevé et sans justificatif, l'app cherche dans la boîte
// Gmail les messages avec pièce jointe qui mentionnent le montant (puis, à défaut, le nom du
// tiers) autour de la date de l'opération. Un clic dépose la pièce jointe dans le dossier
// « Justificatifs choice » du Drive et la rattache à l'écriture.
const JUSTIF_FOLDER = "Justificatifs choice";
const justifSearch = {};   // id d'écriture → { loading, results, error, done }
const gmailDay = (x) => `${x.getFullYear()}/${String(x.getMonth() + 1).padStart(2, "0")}/${String(x.getDate()).padStart(2, "0")}`;
function amountVariants(amount) {
  const s = Math.abs(Number(amount) || 0).toFixed(2), parts = s.split("."), ent = parts[0], dec = parts[1];
  const grp = (sep) => ent.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  return [...new Set([grp(" ") + "," + dec, ent + "," + dec, grp(".") + "," + dec, grp(",") + "." + dec, s])];
}
const JUSTIF_STOP = /^(CARTE|PAIEMENT|PAIEMENTS|VIREMENT|PRELEVEMENT|PRLV|FRAIS|VIR|EMIS|SEPA|POUR|DATE|MOTIF|CPTE|EUROPEEN|FACT|ECHEANCE|PRET|COTISATION|REMISE|CHEQUE|HELP|COM|PSC|\d+)$/;
function justifQueries(inv) {
  const amounts = amountVariants(inv.amount).map((x) => `"${x}"`).join(" OR ");
  const d = inv.paymentDate || inv.startDate || todayISO();
  const from = new Date(d + "T12:00:00"); from.setDate(from.getDate() - 60);
  const to = new Date(d + "T12:00:00"); to.setDate(to.getDate() + 15);
  const win = `after:${gmailDay(from)} before:${gmailDay(to)}`;
  const words = justifTiersWords(inv);
  // Gmail ne retrouve pas un montant écrit dans un PDF ou un mail : on cherche par le nom du tiers
  // (tous ses mots), dans la fenêtre de dates, puis chaque PDF est relu pour y vérifier le montant.
  void amounts;
  return words.length ? [`has:attachment ${words.map((w) => `"${w}"`).join(" ")} ${win}`] : [];
}
// Mots du tiers (commerçant ou contrepartie) : la partie avant « · » du détail bancaire, sinon le libellé.
function justifTiersWords(inv) {
  const tiers = String(inv.bankDetail || "").split(" · ")[0] || String(inv.title || "").replace(/^(Carte|Prélèvement|Virement (de|à)|Remise)\s+/i, "");
  return normName(tiers).split(" ").filter((w) => w.length >= 3 && !JUSTIF_STOP.test(w)).slice(0, 3);
}
// Relecture d'une pièce jointe : le montant de l'opération figure-t-il dans le document ?
// (texte du PDF, lu dans le navigateur ; à défaut, sujet et extrait du mail). Remplaçable dans les tests.
let justifReadPdf = async (bytes) => {
  const pdfjs = await needPdfJs();
  const src = await pdfjs.getDocument({ data: bytes.slice(0), standardFontDataUrl: "vendor/standard_fonts/" }).promise;
  let out = "";
  for (let i = 1; i <= Math.min(src.numPages, 6); i++) { const tc = await (await src.getPage(i)).getTextContent(); out += tc.items.map((it) => it.str).join(" ") + "\n"; }
  return out;
};
function textHasAmount(text, amount) {
  const t = String(text || "").replace(/[  ]/g, " ");
  return amountVariants(amount).some((v) => t.indexOf(v) > -1);
}
const JUSTIF_MAX_BYTES = 6 * 1024 * 1024;
async function verifyJustif(inv, m, a) {
  const words = justifTiersWords(inv);
  const mailText = `${(m.headers || {}).subject || ""} ${m.snippet || ""} ${(m.headers || {}).from || ""}`;
  a.check = { amount: textHasAmount(mailText, inv.amount) ? "mail" : "", name: words.some((w) => normName(mailText).indexOf(w) > -1) };
  const isPdf = /pdf/i.test(a.mime || "") || /\.pdf$/i.test(a.name || "");
  if (!isPdf || (a.size && a.size > JUSTIF_MAX_BYTES)) return a;
  try {
    const key = m.id + "|" + a.id;
    if (!justifBytes[key]) { const r = await DriveSync.readAttachment(m.id, a.id); justifBytes[key] = { bytes: r.bytes, url: null }; }
    const txt = await justifReadPdf(justifBytes[key].bytes);
    if (textHasAmount(txt, inv.amount)) a.check.amount = "document";
    if (!a.check.name && words.some((w) => normName(txt).indexOf(w) > -1)) a.check.name = true;
  } catch (e) { a.check.error = e.message || String(e); }
  return a;
}
const justifScore = (a) => (a.check ? (a.check.amount === "document" ? 3 : a.check.amount === "mail" ? 2 : 0) + (a.check.name ? 1 : 0) : 0);
const isReceiptFile = (a) => !!(a.id && !a.cid && (/\.(pdf|png|jpe?g)$/i.test(a.name || "") || /pdf|image\//i.test(a.mime || "")));
async function searchJustif(inv) {
  const s = justifSearch[inv.id] || (justifSearch[inv.id] = {});
  if (s.loading) return;
  s.loading = true; s.error = null; s.results = null;
  try {
    const found = [];
    const qs = justifQueries(inv);
    for (let qi = 0; qi < qs.length; qi++) {
      const r = await DriveSync.searchMails(qs[qi], 8);
      r.forEach((m) => { if (!found.some((x) => x.id === m.id)) { m.via = "nom"; found.push(m); } });
      if (found.some((m) => (m.attachments || []).some(isReceiptFile))) break;
    }
    s.results = found.filter((m) => (m.attachments || []).some(isReceiptFile)).sort((a, b) => (b.internalDate || 0) - (a.internalDate || 0)).slice(0, 6);
    // Relecture : chaque pièce jointe est vérifiée (montant dans le document, nom du tiers).
    let n = 0;
    for (const m of s.results) for (const a of (m.attachments || []).filter(isReceiptFile)) { if (n++ >= 8) break; await verifyJustif(inv, m, a); }
  } catch (e) { s.error = { code: e.code || calError(e).code, msg: e.message || String(e) }; }
  s.loading = false; s.done = true;
  if (view.section === "finances") render();
}
async function attachFromMail(inv, msgId, att, bytes) {
  const data = bytes || (await DriveSync.readAttachment(msgId, att.id)).bytes;
  const d = inv.paymentDate || inv.startDate || todayISO();
  const name = `${d} ${String(inv.title || "justificatif").replace(/[\/\\:*?"<>|]+/g, " ").trim().slice(0, 60)} - ${att.name || "piece-jointe"}`;
  const up = await DriveSync.uploadToFolder(name, data, att.mime || "application/pdf", JUSTIF_FOLDER);
  inv.receiptUrl = up.url; inv.receiptFileId = up.id; inv.bankFactureId = up.id; inv.receiptFrom = "mail:" + msgId; inv.noReceipt = false;
  save();
  return up;
}
// Aperçu d'une pièce jointe avant de la rapprocher : on la lit, on l'affiche (PDF ou image),
// et « Rapprocher » la dépose sur le Drive puis la rattache à l'écriture.
const justifBytes = {};   // "msgId|attId" → { bytes, url }
async function openJustifPreview(inv, m, att) {
  const key = m.id + "|" + att.id;
  const isImg = /^image\//i.test(att.mime || "") || /\.(png|jpe?g|gif|webp)$/i.test(att.name || "");
  const head = `<div class="modal-head"><strong class="grow">${esc(att.name || "Pièce jointe")}</strong><button class="btn ghost small" data-modal-close>${icon("x")}</button></div>
    <div class="muted" style="font-size:13px;margin-bottom:8px">${esc((m.headers || {}).from || "")} · ${esc((m.headers || {}).subject || "")} · ${esc(fmtDateTimeISO(new Date(m.internalDate || 0).toISOString()))}
      · trouvé par ${m.via === "nom" ? "le nom du tiers" : "le montant"} · pour <strong>${esc(inv.title || "")}</strong> ${euros(inv.amount)} du ${esc(fmtDate(inv.paymentDate || inv.startDate))}</div>`;
  showModal(head + `<div class="justif-preview muted" style="padding:40px;text-align:center">Lecture de la pièce jointe…</div>`);
  document.querySelectorAll("[data-modal-close]").forEach((b) => b.onclick = closeModal);
  let entry = justifBytes[key];
  try {
    if (!entry) { const r = await DriveSync.readAttachment(m.id, att.id); entry = justifBytes[key] = { bytes: r.bytes, url: null }; }
    if (!entry.url) entry.url = URL.createObjectURL(new Blob([entry.bytes], { type: att.mime || (isImg ? "image/*" : "application/pdf") }));
  } catch (e) {
    const box = document.querySelector(".justif-preview"); if (box) box.innerHTML = "Lecture impossible : " + esc(e.message);
    return;
  }
  const box = document.querySelector(".justif-preview"); if (!box) return;
  box.className = "justif-preview"; box.style.padding = "0"; box.style.textAlign = "left";
  box.innerHTML = apercuHtml("pj:" + key, { hauteur: "60vh", lien: false, octets: entry.bytes })
    + `<div class="inline" style="gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="btn small" data-justif-confirm>${icon("check")} Rapprocher</button>
        <a class="btn ghost small" href="${entry.url}" target="_blank" rel="noopener">${icon("external")} Ouvrir dans un onglet</a>
        <a class="btn ghost small" href="${esc(gmailMsgLink(m.id))}" target="_blank" rel="noopener">${icon("mail")} Ouvrir le mail</a>
        <span class="muted" style="font-size:12px">Rapprocher : le fichier est déposé sur ton Drive (dossier Justificatifs) et rattaché à l'écriture.</span></div>`;
  apercuHydrate(box);
  const ok = document.querySelector("[data-justif-confirm]");
  if (ok) ok.onclick = async () => {
    ok.disabled = true; ok.textContent = "Dépôt sur le Drive…";
    try { await attachFromMail(inv, m.id, att, entry.bytes); closeModal(); toast("Justificatif rapproché ✓"); render(); }
    catch (e) { ok.disabled = false; ok.textContent = "Rapprocher"; alert("Impossible de rapprocher ce justificatif : " + e.message); }
  };
}
// Aperçu d'un document du Drive (facture ou reçu de mail) avant rapprochement.
function openDrivePreview(inv, f) {
  const mail = f.mail || null;
  const dd = f.date && (inv.paymentDate || inv.startDate) ? Math.round((new Date(f.date) - new Date(inv.paymentDate || inv.startDate)) / 86400000) : null;
  showModal(`<div class="modal-head"><strong class="grow">${esc(f.fournisseur || f.nom || "Document")}</strong><button class="btn ghost small" data-modal-close>${icon("x")}</button></div>
    <div class="muted" style="font-size:13px;margin-bottom:8px">${esc(f.nom || "")}${mail ? ` · reçu par mail de ${esc(expediteurCourtApp(mail.de))} · ${esc(mail.sujet || "")}` : ` · ${esc(f.dossier || "Drive")}`}
      · montant lu <strong>${euros(f.montant)}</strong>${f.date ? ` · daté du ${esc(fmtDate(f.date))}${dd != null ? ` (${dd >= 0 ? "+" : ""}${dd} j par rapport au paiement)` : ""}` : ""}
      · pour <strong>${esc(inv.title || "")}</strong> ${euros(inv.amount)} du ${esc(fmtDate(inv.paymentDate || inv.startDate))}</div>
    ${apercuHtml(f.fileId, { hauteur: "60vh", lien: false })}
    <div class="inline" style="gap:8px;flex-wrap:wrap;margin-top:10px">
      <button class="btn small" data-drive-confirm>${icon("check")} Rapprocher</button>
      <a class="btn ghost small" href="${esc(f.url)}" target="_blank" rel="noopener">${icon("external")} Ouvrir dans Drive</a>
      ${mail && mail.mail ? `<a class="btn ghost small" href="${esc(gmailMsgLink(mail.mail))}" target="_blank" rel="noopener">${icon("mail")} Ouvrir le mail</a>` : ""}</div>`);
  apercuHydrate();
  document.querySelectorAll("[data-modal-close]").forEach((b) => b.onclick = closeModal);
  const ok = document.querySelector("[data-drive-confirm]");
  if (ok) ok.onclick = () => { applyFacture(inv, f); closeModal(); toast("Justificatif rapproché ✓"); render(); };
}
const expediteurCourtApp = (de) => { const m = /^\s*"?([^"<]+?)"?\s*<[^>]+>\s*$/.exec(String(de || "")); return (m ? m[1] : String(de || "")).trim(); };
// Écritures importées d'une lecture antérieure des relevés : leurs opérations n'existent plus
// sous le même identifiant. On les rattache à l'opération de même compte, date et montant ;
// celles qui restent orphelines (et sans justificatif) peuvent être supprimées d'un clic.
function reconcileBankOrphans() {
  const byCompte = {};
  banqueReleves().forEach((r) => { (byCompte[r.compte] = byCompte[r.compte] || []).push(r); });
  const known = new Set(banqueOps().map((o) => o.id));
  const linked = new Set(state.invoices.map((v) => v.bankOpId).filter((id) => id && known.has(id)));
  const orphans = [];
  let relinked = 0;
  state.invoices.forEach((v) => {
    if (!v.bankOpId || known.has(v.bankOpId) || !v.bankCompte || !byCompte[v.bankCompte]) return;
    const d = v.paymentDate || v.startDate;
    const rel = byCompte[v.bankCompte].find((r) => r.du && r.au && d >= r.du && d <= r.au);
    if (!rel) return;   // relevé de cette période pas (encore) lu : on ne touche à rien
    const op = (rel.ops || []).find((o) => !linked.has(o.id) && o.date === d && Math.abs(Math.abs(o.montant) - invTTC(v)) < 0.005);
    if (op) {
      const full = Object.assign({ _compte: rel.compte, _titulaire: rel.titulaire }, op);
      v.bankOpId = op.id; v.title = bankOpLabel(full); v.bankDetail = (op.detail || "").slice(0, 200); linked.add(op.id); relinked++;
    } else orphans.push(v);
  });
  if (relinked) save({ silent: true });
  return { relinked, orphans };
}
function purgeBankOrphans() {
  const { orphans } = reconcileBankOrphans();
  const ids = new Set(orphans.filter((v) => !v.receiptUrl).map((v) => v.id));
  state.invoices = state.invoices.filter((v) => !ids.has(v.id));
  save();
  return ids.size;
}
const gmailMsgLink = (id) => { const a = (window.DriveSync && DriveSync.account && DriveSync.account()) || ""; return `https://mail.google.com/mail/${a ? "?authuser=" + encodeURIComponent(a) : ""}#all/${encodeURIComponent(id)}`; };
// Documents du Drive (factures rangées, reçus des mails déposés par le script) au montant exact.
function driveCandidatesFor(inv) {
  const op = banqueOps().find((o) => o.id === inv.bankOpId);
  if (!op) return [];
  return factureCandidates(op);
}
function driveCandChip(inv, c) {
  const f = c.f, mail = f.mail || null;
  const who = f.fournisseur || f.nom || "";
  const dd = f.date && inv.paymentDate ? Math.round((new Date(f.date) - new Date(inv.paymentDate || inv.startDate)) / 86400000) : null;
  return `<button class="chip chip-ok" data-justif-drive="${inv.id}|${esc(f.fileId)}" title="${esc(f.nom)}${mail ? " · " + esc(mail.sujet || "") : ""}">${icon("check")} ${esc(who.slice(0, 30))} <span class="muted">· ${euros(f.montant)}${f.date ? " · " + esc(fmtDate(f.date)) + (dd != null ? ` (${dd >= 0 ? "+" : ""}${dd} j)` : "") : ""}${mail ? " · reçu par mail" : " · " + esc((f.dossier || "Drive").split("/")[0])}</span></button>`;
}
function justifBlock(sansJustif) {
  if (!sansJustif.length) return "";
  const items = sansJustif.slice(0, 40);
  const linked = gmailLinked();
  const pending = items.filter((v) => !(justifSearch[v.id] || {}).done && !driveCandidatesFor(v).length).length;
  const rows = items.map((v) => {
    const s = justifSearch[v.id] || {};
    const drive = driveCandidatesFor(v);
    let right;
    if (drive.length && !s.results && !s.loading) right = drive.map((c) => driveCandChip(v, c)).join(" ") + (linked ? ` <button class="btn ghost small" data-justif-search="${v.id}" title="Chercher aussi dans les mails">Mails</button>` : "");
    else if (!linked) right = drive.length ? drive.map((c) => driveCandChip(v, c)).join(" ") : "";
    else if (s.loading) right = `<span class="muted" style="font-size:12px">Recherche dans les mails…</span>`;
    else if (s.error) right = `<span class="muted" style="font-size:12px">${esc(s.error.msg)}</span> <button class="btn ghost small" data-justif-search="${v.id}">Réessayer</button>`;
    else if (s.results) {
      const cands = [];
      s.results.forEach((m) => (m.attachments || []).filter(isReceiptFile).forEach((a) => cands.push({ m, a, score: justifScore(a) })));
      cands.sort((x, y) => y.score - x.score || (y.m.internalDate || 0) - (x.m.internalDate || 0));
      const sure = cands.filter((c) => c.score >= 2), rest = cands.filter((c) => c.score < 2);
      const chip = (c) => `<button class="chip${c.score >= 3 ? " chip-ok" : ""}" data-justif-add="${v.id}|${esc(c.m.id)}|${esc(c.a.id)}" title="${esc(c.m.headers.subject || "")} · ${esc(c.m.headers.from || "")}">${c.score >= 2 ? icon("check") : icon("paperclip")} ${esc((c.a.name || "pièce jointe").slice(0, 34))} <span class="muted">· ${esc((c.m.headers.from || "").replace(/<.*/, "").trim().slice(0, 22))} · ${esc(fmtDateTimeISO(new Date(c.m.internalDate || 0).toISOString()).slice(0, 8))}${c.score >= 3 ? " · montant dans le document" : c.score === 2 ? " · montant dans le mail" : c.a.check && c.a.check.name ? " · nom seulement" : " · non vérifié"}</span></button> <a class="btn ghost small" href="${esc(gmailMsgLink(c.m.id))}" target="_blank" rel="noopener" title="Ouvrir le mail">↗</a>`;
      right = drive.map((c) => driveCandChip(v, c)).join(" ") + (drive.length ? " " : "") + (sure.length ? sure.map(chip).join(" ") : (drive.length ? "" : `<span class="muted" style="font-size:12px">Aucune pièce jointe ne porte ce montant</span>`))
        + (rest.length ? (s.showAll ? " " + rest.map(chip).join(" ") : ` <button class="btn ghost small" data-justif-more="${v.id}">Voir ${rest.length} autre(s)</button>`) : "")
        + (!sure.length && !drive.length ? ` <button class="btn ghost small" data-bank-noreceipt="${v.id}">Sans justificatif</button>` : "");
    }
    else right = `<button class="btn ghost small" data-justif-search="${v.id}">Chercher</button>`;
    return `<div class="inline justif-row" style="padding:6px 0;gap:10px;flex-wrap:wrap"><span class="muted" style="font-size:12px;white-space:nowrap">${fmtDate(v.paymentDate || v.startDate)}</span><span class="grow" style="min-width:160px">${esc(v.title || "")}</span><strong style="white-space:nowrap">${euros(v.amount)}</strong><span class="justif-right">${right}</span></div>`;
  }).join("");
  const headBtn = !linked
    ? `<button class="btn small" data-gmail-enable>Relier ma boîte Gmail</button>`
    : (pending ? `<button class="btn small" data-justif-all>Chercher dans les mails pour tout (${Math.min(pending, 15)})</button>` : "");
  return `<div class="section-h">${icon("mail")} Justificatifs à retrouver <span class="muted">(${sansJustif.length})</span></div>
    <div class="card" style="padding:8px 12px">
      <div class="inline" style="gap:8px;flex-wrap:wrap;margin-bottom:4px"><span class="grow muted" style="font-size:13px">Propositions : les documents du Drive (factures rangées, reçus joints à tes mails déposés par le script, factures papier numérisées) dont le <strong>total est exactement celui de l'opération</strong>, datés au plus ${FACTURE_AVANT_J} jours avant ou ${FACTURE_APRES_J} jours après le paiement, classés par date et par nom du tiers. Clic = aperçu, puis « Rapprocher ». ${linked ? "« Mails » lance en plus une recherche par le nom du tiers dans Gmail, chaque PDF étant relu pour y vérifier le montant." : "Relie ta boîte Gmail (lecture seule) pour chercher aussi dans les mails."}</span>${headBtn}</div>
      ${rows}${sansJustif.length > items.length ? `<div class="muted" style="font-size:12px;padding:6px 0">… et ${sansJustif.length - items.length} autre(s)</div>` : ""}</div>`;
}
function financeBanque() {
  if (!banqueStore && !banqueLoading && !banqueError) setTimeout(loadBanque, 0);
  const connected = window.DriveSync && DriveSync.isConnected();
  const st = banqueStore;
  const releves = banqueReleves(), factures = banqueFactures();
  const ops = banqueOps();
  const imported = ops.map((o) => invoiceOfOp(o.id)).filter(Boolean);
  const sansJustif = imported.filter(receiptMissing);
  const sansPaiement = facturesSansPaiement();
  const ecarts = releves.filter((r) => r.equilibre === false);
  const erreurs = (st && st.erreurs) || [];
  const nouvelles = ops.filter((o) => !invoiceOfOp(o.id) && !state.bankSkip[o.id]);
  const when = st && st.parcouruLe ? fmtDateTimeISO(st.parcouruLe) : null;
  let head = `<div class="card" style="margin-bottom:12px"><div class="inline" style="flex-wrap:wrap;gap:8px">
      <div class="grow"><div style="font-weight:600">Relevés et factures lus sur le Drive</div>
        <div class="muted" style="font-size:13px">${!connected ? "Connecte-toi à Google Drive pour activer cette rubrique."
          : banqueLoading ? "Lecture en cours…"
          : banqueError ? "Erreur : " + esc(banqueError)
          : !st || st._fresh || (!releves.length && !factures.length && !when) ? "Le script « Operations01 banque » n'a encore rien déposé. Installe-le (voir README, « Banque »), puis exécute « parcourir »."
          : `Dernier passage du script : ${esc(when)} · ${releves.length} relevé(s) · ${factures.length} facture(s)${st.restant ? ` · ${st.restant} fichier(s) encore à analyser (passage suivant)` : ""}${erreurs.length ? ` · ${erreurs.length} fichier(s) illisible(s)` : ""}`}</div></div>
      <button class="btn secondary small" data-banque-refresh ${banqueLoading ? "disabled" : ""}>${icon("refresh")} Actualiser</button>
      ${nouvelles.length ? `<button class="btn small" data-banque-import-all>Importer les ${nouvelles.length} nouvelles opérations</button>` : ""}
    </div></div>`;
  // Comptes → sociétés
  const comptes = (st && st.comptes) || [];
  const compOpts = (sel) => ['<option value="">— Société ? —</option>'].concat(state.companies.map((c) => `<option value="${c.id}" ${c.id === sel ? "selected" : ""}>${esc(c.name || "Sans nom")}</option>`)).join("");
  const comptesHtml = comptes.length ? `<div class="section-h">${icon("building")} Comptes</div><div class="card" style="padding:8px 12px">${comptes.map((c) => `<div class="inline" style="padding:6px 0;gap:10px"><span class="grow"><strong>${esc(c.titulaire || "?")}</strong> <span class="muted">· n° ${esc(c.compte)}</span></span><select data-bank-map="${esc(c.compte)}" style="width:auto">${compOpts(bankCompanyFor(c.compte, c.titulaire) || "")}</select></div>`).join("")}</div>` : "";
  // Alertes
  const alerts = [];
  const orph = releves.length ? reconcileBankOrphans() : { relinked: 0, orphans: [] };
  const orphDel = orph.orphans.filter((v) => !v.receiptUrl).length;
  if (orphDel) alerts.push(`<button class="chip" data-bank-purge-orphans="${orphDel}" title="Écritures importées d'une ancienne lecture des relevés, dont l'opération n'existe plus">🧹 ${orphDel} écriture(s) d'une ancienne lecture à supprimer</button>`);
  if (sansJustif.length) alerts.push(`<button class="chip" data-banque-alert="justif">⚠️ ${sansJustif.length} opération(s) sans justificatif</button>`);
  const provisoires = alertesProvisoires();
  if (provisoires.length) alerts.push(`<button class="chip" data-banque-alert="alertes">⚡ ${provisoires.length} opération(s) signalée(s) par alerte, en attente de relevé</button>`);
  const pendingClients = clientFacturesPending();
  if (pendingClients.length) alerts.push(`<button class="chip" data-banque-alert="clients">📥 ${pendingClients.length} facture(s) client(s) à importer</button>`);
  if (sansPaiement.length) alerts.push(`<span class="chip">📄 ${sansPaiement.length} facture(s) sans paiement repéré</span>`);
  if (ecarts.length) alerts.push(`<span class="chip">⚠️ ${ecarts.length} relevé(s) dont le solde ne tombe pas juste</span>`);
  if (erreurs.length) alerts.push(`<span class="chip" title="${esc(erreurs.map((e) => e.nom + " : " + e.erreur).join("\n"))}">⛔ ${erreurs.length} fichier(s) illisible(s)</span>`);
  const alertsHtml = alerts.length ? `<div class="section-h">${icon("bell")} Alertes</div><div class="chip-row" style="margin-bottom:12px">${alerts.join("")}</div>` : "";
  // Relevés
  const catOpts = (sel) => '<option value="">— Catégorie —</option>' + categoryOptions(sel);
  const relevesHtml = releves.map((r) => {
    const rops = r.ops || [];
    const nImp = rops.filter((o) => invoiceOfOp(o.id)).length, nSkip = rops.filter((o) => state.bankSkip[o.id]).length, nNew = rops.length - nImp - nSkip;
    const open = !!banqueOpen[r.fileId];
    const title = r.csv
      ? `Export du ${r.du ? fmtDate(r.du) : "?"} au ${r.au ? fmtDate(r.au) : "?"} — ${esc(r.titulaire || (bankCompanyFor(r.compte) ? companyName(bankCompanyFor(r.compte)) : r.compte) || "")} <span class="badge aPayer" title="Export CSV/OFX déposé à la main : opérations provisoires jusqu'au relevé">provisoire</span>`
      : `${r.au ? monthLabel(r.au.slice(0, 7)) : esc(r.nom)} — ${esc(r.titulaire || r.compte || "")}`;
    const sub = `${rops.length} opération(s) · ${nImp} importée(s)${nNew ? ` · <strong>${nNew} nouvelle(s)</strong>` : ""}${nSkip ? ` · ${nSkip} ignorée(s)` : ""}${r.csv ? (r.confirmees ? ` · ${r.confirmees} confirmée(s) par un relevé` : "") : ` · solde fin ${euros(r.soldeFin)}`}${r.equilibre === false ? ` · <span style="color:#d23c3c">écart ${euros(r.ecart)}</span>` : ""}`;
    let body = "";
    if (open) {
      body = `<div style="overflow-x:auto;margin-top:8px"><table class="bank-table"><thead><tr><th>Date</th><th>Opération</th><th style="text-align:right">Montant</th><th>Catégorie</th><th>Justificatif</th></tr></thead><tbody>` + rops.map((o) => {
        const full = Object.assign({ _compte: r.compte, _titulaire: r.titulaire }, o);
        const inv = invoiceOfOp(o.id);
        const skipped = !!state.bankSkip[o.id];
        const label = `<div>${esc(bankOpLabel(full))}${o.doute ? ' <span title="Montant ou sens à vérifier" style="color:#d23c3c">?</span>' : ""}</div><div class="muted" style="font-size:12px;white-space:normal">${esc((o.detail || o.nature || "").slice(0, 110))}</div>`;
        let cat = "", just = "";
        if (inv) {
          cat = `<select data-bank-cat="${inv.id}" style="width:auto;max-width:180px">${catOpts(inv.categoryName)}</select>`;
          if (inv.receiptUrl) just = `<a class="btn ghost small" href="${esc(inv.receiptUrl)}" target="_blank" rel="noopener">📎 Ouvrir</a> <button class="btn ghost small" data-bank-unmatch="${inv.id}" title="Retirer le justificatif">✕</button>`;
          else if (inv.noReceipt) just = `<span class="muted" style="font-size:12px">Sans justificatif</span> <button class="btn ghost small" data-bank-needreceipt="${inv.id}" title="Un justificatif est attendu">↺</button>`;
          else {
            const cands = factureCandidates(full);
            just = (cands.length ? cands.map((c) => `<button class="chip" data-bank-match="${inv.id}|${esc(c.f.fileId)}" title="${esc(c.f.nom)} · ${esc(c.f.dossier || "")}">${esc((c.f.fournisseur || c.f.nom || "").slice(0, 28))} · ${euros(c.f.montant)}${c.f.date ? " · " + fmtDate(c.f.date) : ""}</button>`).join(" ") : `<span class="muted" style="font-size:12px">Aucune facture trouvée</span>`)
              + ` <button class="btn ghost small" data-bank-noreceipt="${inv.id}" title="Aucun justificatif nécessaire">Sans</button> <button class="btn ghost small" data-open-invoice="${inv.id}" title="Ouvrir l'écriture">↗</button>`;
          }
        } else if (skipped) {
          cat = `<span class="muted" style="font-size:12px">Ignorée</span>`; just = `<button class="btn ghost small" data-bank-unskip="${esc(o.id)}">Rétablir</button>`;
        } else {
          cat = `<span class="muted" style="font-size:12px">${esc(bankRuleFor(full).categoryName || "—")}</span>`;
          just = `<button class="btn small" data-bank-import-one="${esc(r.fileId)}|${esc(o.id)}">Importer</button> <button class="btn ghost small" data-bank-skip="${esc(o.id)}">Ignorer</button>`;
        }
        return `<tr><td style="white-space:nowrap">${fmtDate(o.date)}</td><td>${label}</td><td style="text-align:right;white-space:nowrap;color:${o.montant >= 0 ? "var(--positive)" : "#d23c3c"}">${euros(o.montant)}</td><td>${cat}</td><td>${just}</td></tr>`;
      }).join("") + `</tbody></table></div>`;
    }
    return `<div class="card" style="margin-bottom:10px;padding:10px 14px">
      <div class="inline" style="gap:10px;flex-wrap:wrap"><div class="grow" style="cursor:pointer" data-bank-toggle="${esc(r.fileId)}"><div class="r-title">${title}</div><div class="r-sub">${sub}</div></div>
        ${nNew ? `<button class="btn small" data-bank-import="${esc(r.fileId)}">Importer ${nNew}</button>` : ""}
        <a class="btn ghost small" href="${esc(r.url)}" target="_blank" rel="noopener" title="Ouvrir le relevé PDF">📄</a>
        <button class="btn secondary small" data-bank-toggle="${esc(r.fileId)}">${open ? "Replier" : "Voir"}</button></div>${body}</div>`;
  }).join("");
  const relevesBlock = releves.length ? `<div class="section-h">${icon("file-text")} Relevés</div>${relevesHtml}` : "";
  // Opérations annoncées par les alertes bancaires (mails), pas encore sur un relevé
  const nbAlertes = ((st && st.alertes) || []).length;
  const alertesHtml = provisoires.length || nbAlertes ? `<div class="section-h" id="bank-alertes">⚡ Alertes bancaires <span class="muted">(${provisoires.length} opération(s) en attente de relevé)</span></div><div class="card" style="padding:8px 12px">
      <div class="inline" style="gap:8px;flex-wrap:wrap;margin-bottom:4px"><span class="grow muted" style="font-size:13px">Les mails d'alerte de SG et du Crédit Mutuel sont lus par le script. Chaque opération annoncée est proposée ici tant que le relevé ne l'a pas confirmée ; importée, elle compte dans la trésorerie et se rattache d'elle-même à l'opération du relevé quand il arrive.</span>${provisoires.length ? `<button class="btn small" data-bank-alertes-import-all>Importer les ${provisoires.length} opérations</button>` : ""}</div>
      ${provisoires.map((a) => `<div class="inline" style="padding:6px 0;gap:10px;flex-wrap:wrap"><span class="muted" style="font-size:12px;white-space:nowrap">${fmtDate(a.date)}</span><span class="grow" style="min-width:160px">${esc(a.libelle || a.sujet || "Opération")} <span class="muted" style="font-size:12px">· ${esc(a.banque || "?")}${a.compteFin ? " …" + esc(a.compteFin) : ""} · <a href="${esc(gmailMsgLink(a.mail))}" target="_blank" rel="noopener">mail</a></span></span><strong style="white-space:nowrap;color:${a.sens === "credit" ? "var(--positive)" : "inherit"}">${a.sens === "credit" ? "+" : "−"}${euros(a.montant)}</strong><button class="btn ghost small" data-bank-alerte-import="${esc(a.mail)}">Importer</button></div>`).join("") || `<div class="muted" style="font-size:13px;padding:6px 0">${nbAlertes} alerte(s) lue(s), toutes confirmées par un relevé ou déjà importées.</div>`}</div>` : "";
  // Factures clients lues sur le Drive et pas encore dans l'app
  const nbOld = clientsAll ? 0 : banqueFacturesClients().filter((f) => !state.invoices.some((v) => v.bankFactureId === f.fileId) && (f.client.date || f.date || "") < CLIENTS_DEPUIS).length;
  const clientsHtml = pendingClients.length || nbOld ? `<div class="section-h" id="bank-clients">${icon("euro")} Factures clients sur le Drive <span class="muted">(${pendingClients.length} à importer)</span></div><div class="card" style="padding:8px 12px">
      <div class="inline" style="gap:8px;flex-wrap:wrap;margin-bottom:4px"><span class="grow muted" style="font-size:13px">Factures émises par CHOICE, lues dans les dossiers FACTURATION du Drive. L'import les ajoute en produits (montant HT, TVA, échéance, client), rattache le virement reçu qui cite le numéro et fusionne l'écriture que ce virement avait créée.</span>${pendingClients.length ? `<button class="btn small" data-bank-clients-import-all>Importer les ${pendingClients.length} factures clients</button>` : ""}</div>
      ${pendingClients.map((f) => { const c = f.client, op = clientPaymentOp(c), ex = clientInvoiceByNumber(c.numero);
        return `<div class="inline" style="padding:6px 0;gap:10px;flex-wrap:wrap"><span class="muted" style="font-size:12px;white-space:nowrap">${fmtDate(c.date || f.date)}</span><span class="grow" style="min-width:160px"><a href="${esc(f.url)}" target="_blank" rel="noopener">n° ${esc(c.numero)}</a> · ${esc(c.client || f.fournisseur || f.nom)}${ex ? ` <span class="muted" style="font-size:12px">· complète « ${esc(ex.title)} »</span>` : ""}</span><span style="white-space:nowrap"><strong>${euros(c.ht != null ? c.ht : f.montant)}</strong> <span class="muted" style="font-size:12px">HT${c.ttc != null ? " · " + euros(c.ttc) + " TTC" : ""}</span></span><span class="muted" style="font-size:12px;white-space:nowrap">${op ? "encaissée le " + fmtDate(op.date) : c.echeance ? "échéance " + fmtDate(c.echeance) : "à encaisser"}</span><button class="btn ghost small" data-bank-client-import="${esc(f.fileId)}">Importer</button></div>`; }).join("")}
      ${nbOld ? `<button class="btn ghost small" data-bank-clients-all style="margin-top:6px">Voir aussi les ${nbOld} facture(s) d'avant 2026</button>` : ""}</div>` : "";
  // Factures sans paiement repéré
  const spHtml = sansPaiement.length ? `<div class="section-h">${icon("euro")} Factures du Drive sans paiement repéré</div><div class="card" style="padding:6px 12px">` + sansPaiement.slice(0, 20).map((f) => `<div class="inline" style="padding:6px 0;gap:10px;flex-wrap:wrap"><span class="grow"><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.fournisseur || f.nom)}</a> <span class="muted" style="font-size:12px">· ${esc(f.dossier || "")} · ${f.date ? fmtDate(f.date) : "date ?"}</span></span><strong>${f.devise && f.devise !== "EUR" ? f.montant + " " + f.devise : euros(f.montant)}</strong><button class="btn ghost small" data-bank-facture-inv="${esc(f.fileId)}" title="Créer une écriture « à payer » avec ce justificatif">+ Écriture</button></div>`).join("") + (sansPaiement.length > 20 ? `<div class="muted" style="font-size:12px;padding:6px 0">… et ${sansPaiement.length - 20} autre(s)</div>` : "") + `</div>` : "";
  // Règles
  const rulesHtml = `<details style="margin-top:14px"><summary class="muted" style="cursor:pointer;font-size:13px">Règles de catégorisation (${state.bankRules.length})</summary><div class="card" style="margin-top:8px;padding:6px 12px">${state.bankRules.length ? state.bankRules.map((ru) => `<div class="inline" style="padding:4px 0;gap:8px"><span class="grow"><code>${esc(ru.motif)}</code> → ${esc(ru.categoryName || "—")}${Number(ru.vatRate) > 0 ? ` <span class="muted" style="font-size:12px">· TVA ${esc(String(Math.round(Number(ru.vatRate) * 100) / 100).replace(".", ","))} %</span>` : ""}${ru.sens ? ` <span class="muted" style="font-size:12px">· ${ru.sens === "credit" ? "encaissements" : "paiements"}</span>` : ""}${ru.noReceipt ? ' <span class="muted" style="font-size:12px">(sans justificatif)</span>' : ""}</span><button class="btn ghost small" data-bank-rule-del="${ru.id}">✕</button></div>`).join("") : '<div class="muted" style="font-size:13px">Aucune règle personnelle. Choisis une catégorie sur une opération importée : la règle se crée toute seule.</div>'}<div class="muted" style="font-size:12px;margin-top:6px">Règles automatiques : emprunts, frais bancaires, URSSAF, TVA, impôts, retraite, assurances, télécom, énergie, déplacements, virements entre tes sociétés.</div></div></details>`;
  const manual = `<details style="margin-top:14px"><summary class="muted" style="cursor:pointer;font-size:13px">Import manuel d'un fichier CSV ou OFX</summary><div style="margin-top:8px">${financeImport()}</div></details>`;
  return head + comptesHtml + alertsHtml + alertesHtml + clientsHtml + justifBlock(sansJustif) + relevesBlock + spHtml + rulesHtml + manual;
}
// ============================ Transactions (vue façon Pennylane) ============================
// La vue principale des Finances : chaque ligne est une opération bancaire des relevés lus sur le Drive,
// avec sa catégorie et l'état de son justificatif. Un clic ouvre un volet : l'écriture, le justificatif
// (aperçu de la facture), et, s'il manque, des rapprochements proposés (factures du Drive au même montant,
// pièces jointes des mails, dépôt d'un fichier). L'autre face : les factures du Drive sans transaction,
// avec les opérations qui pourraient leur correspondre.
const TX_FILTER_KEY = "op01_tx_filter";
let txFilter = (() => { try { return Object.assign({ compte: "", statut: "tous", sens: "", q: "", mois: "" }, JSON.parse(localStorage.getItem(TX_FILTER_KEY) || "{}")); } catch (e) { return { compte: "", statut: "tous", sens: "", q: "", mois: "" }; } })();
let txOpen = null;         // opération ouverte dans le volet (id) ; "f:<fileId>" pour une facture sans transaction
let txPreview = null;      // fichier Drive dont l'aperçu est affiché dans le volet
let txEcartes = false;     // « Factures sans transaction » : afficher les documents écartés (« rien à comptabiliser »)
function saveTxFilter() { try { localStorage.setItem(TX_FILTER_KEY, JSON.stringify(txFilter)); } catch (e) {} }
function txStateOf(op) {
  const inv = invoiceOfOp(op.id);
  if (inv) return inv.receiptUrl ? "justifiee" : inv.noReceipt ? "nonrequis" : "ajustifier";
  return state.bankSkip[op.id] ? "ignoree" : "aimporter";
}
const TX_STATES = { justifiee: ["✓ Justifiée", "ok"], ajustifier: ["À justifier", "warn"], nonrequis: ["Sans justificatif", "muted"], aimporter: ["À importer", "info"], ignoree: ["Ignorée", "muted"] };
function txRows() {
  const q = normName(txFilter.q);
  return banqueOps().filter((op) => {
    if (txFilter.compte && op._compte !== txFilter.compte) return false;
    if (txFilter.mois && String(op.date || "").slice(0, 7) !== txFilter.mois) return false;
    if (txFilter.sens === "credit" && !(op.montant > 0)) return false;
    if (txFilter.sens === "debit" && !(op.montant < 0)) return false;
    const st = txStateOf(op);
    if (txFilter.statut !== "tous" && txFilter.statut !== "factures" && st !== txFilter.statut) return false;
    if (q) { const inv = invoiceOfOp(op.id); const hay = normName(bankOpLabel(op) + " " + (op.detail || "") + " " + (inv ? inv.title + " " + (inv.categoryName || "") : "") + " " + Math.abs(op.montant).toFixed(2)); if (hay.indexOf(q) < 0) return false; }
    return true;
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)));
}
const driveIdOf = (url) => { const m = /\/d\/([A-Za-z0-9_-]{15,})/.exec(String(url || "")) || /[?&]id=([A-Za-z0-9_-]{15,})/.exec(String(url || "")); return m ? m[1] : ""; };
const releveOfOp = (opId) => banqueReleves().find((r) => (r.ops || []).some((o) => o.id === opId)) || null;
// Rapprochements proposés pour une opération : même montant (factureCandidates), puis montant proche (± 2 %) ou même tiers dans les 90 jours.
function txCandidates(op) {
  const exact = factureCandidates(op), seen = new Set(exact.map((c) => c.f.fileId));
  const used = new Set(state.invoices.map((v) => v.bankFactureId).filter(Boolean));
  const amt = Math.abs(op.montant), hay = bankHaystack(op);
  const loose = banqueFactures().filter((f) => !f.client && !used.has(f.fileId) && !seen.has(f.fileId) && f.montant != null).map((f) => {
    const dAmt = Math.abs(f.montant - amt), days = f.date && op.date ? Math.abs((new Date(op.date) - new Date(f.date)) / 86400000) : 999;
    const words = normName((f.fournisseur || "") + " " + (f.nom || "")).split(" ").filter((w) => w.length >= 4 && !/^(INVOICE|FACTURE|RECU|PDF|\d+)$/.test(w));
    const name = words.some((w) => hay.indexOf(w) > -1);
    let score = 0; if (dAmt <= Math.max(0.5, amt * 0.02)) score += 2; if (name) score += 2; if (days <= 90) score += 1;
    return score >= 3 ? { f, score, loose: true } : null;
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 4);
  return exact.concat(loose);
}
// Opérations qui pourraient payer une facture du Drive : montant égal ou proche, dans les 120 jours, pas déjà justifiées.
function txOpsForFacture(f, montant) {
  const mt = montant != null ? montant : f.montant;   // de préférence le montant de la lecture vérifiée, en euros
  if (mt == null) return [];
  const fd = factureDate(f);
  const words = normName((f.fournisseur || "") + " " + (f.nom || "")).split(" ").filter((w) => w.length >= 4 && !/^(INVOICE|FACTURE|RECU|PDF|\d+)$/.test(w));
  return banqueOps().filter((op) => { const st = txStateOf(op); return st !== "justifiee" && st !== "ignoree"; }).map((op) => {
    const dAmt = Math.abs(Math.abs(op.montant) - mt), days = fd && op.date ? (new Date(op.date) - new Date(fd)) / 86400000 : null;
    let score = 0; if (dAmt < 0.005) score += 3; else if (dAmt <= Math.max(0.5, mt * 0.02)) score += 2;
    if (words.some((w) => bankHaystack(op).indexOf(w) > -1)) score += 2;
    if (days != null && days >= -10 && days <= 120) score += 1;
    return score >= 3 ? { op, score } : null;
  }).filter(Boolean).sort((a, b) => b.score - a.score || String(b.op.date).localeCompare(String(a.op.date))).slice(0, 6);
}
// Date d'une facture du Drive : celle de la lecture vérifiée de la pièce quand elle existe (le script,
// lui, se trompe parfois d'année), sinon celle du script si elle est plausible. Un fichier qui réunit
// plusieurs achats porte plusieurs dates.
function factureDates(f) {
  const q = (banqueStore && banqueStore.qualifs) || {}, l = q[f.fileId] || (f.mail && f.mail.corps && q["mail:" + f.mail.mail]) || null;
  const ok = (d) => { const y = /^(\d{4})-\d{2}-\d{2}/.exec(String(d || "")); return !!y && +y[1] >= 2000 && +y[1] <= thisYear() + 1; };
  const lues = l ? [l.date].concat((l.pieces || []).map((p) => p && p.date)).filter(ok) : [];
  return lues.length ? lues : ok(f.date) ? [f.date] : [];
}
const factureDate = (f) => factureDates(f)[0] || "";
// Années de la facture ; à défaut de toute date, celle du dossier où elle est rangée (« FACTURES/2026 »).
// Vide = année inconnue : la facture n'est alors écartée d'aucun exercice.
function factureAnnees(f) {
  const ys = factureDates(f).map((d) => +String(d).slice(0, 4));
  if (ys.length) return ys;
  const m = /(?:^|\/)(20\d{2})(?:\/|$)/.exec(String(f.dossier || ""));
  return m ? [+m[1]] : [];
}
// Exercices (années civiles) couverts par les relevés lus. Une facture d'une autre année ne peut
// correspondre à aucune opération lue : elle n'a pas sa place dans « Factures sans transaction ».
function txExercices() {
  const ys = new Set();
  banqueReleves().forEach((r) => { const a = +String(r.du || "").slice(0, 4), b = +String(r.au || "").slice(0, 4); if (a >= 2000 && b >= a && b - a < 20) for (let y = a; y <= b; y++) ys.add(y); });
  if (!ys.size) banqueOps().forEach((op) => { const y = +String(op.date || "").slice(0, 4); if (y >= 2000) ys.add(y); });
  if (!ys.size) ys.add(thisYear());
  return [...ys].sort();
}
// Exercice affiché : celui choisi s'il est couvert, sinon le plus récent.
function txExercice() { const ys = txExercices(), y = +txFilter.exercice; return ys.indexOf(y) > -1 ? y : ys[ys.length - 1]; }
// Factures du Drive qu'aucune écriture n'utilise — pièce principale, pièce d'un paiement groupé ou
// justificatif joint. `exercice` (une année) ne garde que les factures de cette année ; les autres ne
// sont que masquées ici : rien n'est déplacé ni supprimé sur le Drive.
// `ecartes` : à la place, les documents que l'utilisateur a retirés de la liste (« rien à comptabiliser »).
function txFacturesSansTransaction(exercice, ecartes) {
  const used = new Set(), urls = new Set();
  state.invoices.forEach((v) => {
    [v.bankFactureId, v.receiptFileId, driveIdOf(v.receiptUrl)].concat(v.bankFactureIds || []).forEach((id) => { if (id) used.add(id); });
    if (v.receiptUrl) urls.add(v.receiptUrl);
  });
  return banqueFactures().filter((f) => {
    if (f.client || f.montant == null || !(f.montant > 0)) return false;
    // Un fichier qui réunit plusieurs achats reste listé tant que l'un d'eux n'a pas son écriture ; à l'inverse,
    // l'autre exemplaire d'un achat déjà comptabilisé (facture et reçu de carte) n'a plus rien à faire ici.
    const us = txUnites(f.fileId), faits = us.length > 0 && us.every((u) => u.statut === "relie" || u.statut === "ecarte"), utilise = used.has(f.fileId) || urls.has(f.url);
    const ecarte = txEstEcarte(f, utilise);
    if (ecartes ? !ecarte || utilise : ecarte || (utilise ? us.length < 2 || faits : faits)) return false;
    if (!exercice) return true;
    const ys = factureAnnees(f); return !ys.length || ys.indexOf(exercice) > -1;
  }).sort((a, b) => String(factureDate(b)).localeCompare(String(factureDate(a))));
}
// Unités d'achat (calcul du rapprochement) auxquelles appartient un fichier du Drive : une d'ordinaire, plusieurs
// quand il réunit plusieurs tickets. Aucune si la pièce n'a pas été lue ou n'est pas un justificatif d'achat.
function txUnites(fileId) {
  const R = typeof rapCalcul === "function" ? rapCalcul() : null; if (!R || !R.res) return [];
  if (!R.parFichier) { R.parFichier = {}; R.res.unites.forEach((u) => (u.fichiers || []).forEach((id) => (R.parFichier[id] = R.parFichier[id] || []).push(u))); }
  return R.parFichier[fileId] || [];
}
const txATraiter = (fileId) => txUnites(fileId).filter((u) => u.statut !== "relie" && u.statut !== "ecarte");
// Document écarté : l'utilisateur a dit « rien à comptabiliser » ici, ou « dépense personnelle » dans le rapprochement.
function txEstEcarte(f, utilise) {
  const us = txUnites(f.fileId);
  return !!(state.rapDecisions || {})["hc:" + f.fileId] || (!utilise && us.some((u) => u.statut === "ecarte") && us.every((u) => u.statut === "relie" || u.statut === "ecarte"));
}
// Montant d'une facture du Drive : celui de la lecture vérifiée de la pièce, dans sa devise (le script, lui,
// retient parfois le hors taxes ou une ligne). `n` : nombre d'achats que réunit le fichier.
function factureTotal(f) {
  const R = typeof rapCalcul === "function" ? rapCalcul() : null, P = (R && R.P) || {}, p = P[f.fileId];
  if (!p || p.justificatif === false || p.ttc == null) return { montant: f.montant, devise: "EUR", n: 1 };
  let c = Math.round(p.ttc * 100), n = 1;
  for (let i = 2; P[f.fileId + "#" + i]; i++) { const s = P[f.fileId + "#" + i]; if (s.ttc != null) { c += Math.round(s.ttc * 100); n++; } }
  return { montant: c / 100, devise: p.devise || "EUR", n };
}
// Nom affiché d'une facture du Drive : l'émetteur de la lecture vérifiée de la pièce quand elle existe (le
// script, lui, prend parfois une ligne du reçu — « Séquence : … », un numéro de téléphone — pour un nom).
function factureEmetteur(f) {
  const R = typeof rapCalcul === "function" ? rapCalcul() : null, p = R && R.P ? R.P[f.fileId] : null;
  return (p && p.emetteur) || f.fournisseur || f.nom || "Facture";
}
// Ce que le rapprochement sait du paiement d'une facture, en trois mots (colonne « Rapprochement » de la liste).
const TX_VERDICTS = { certain: ["Débit trouvé sur le relevé", "ok"], propose: ["Débit possible sur le relevé", "info"], attente: ["En attente du relevé", "muted"], sans_paiement: ["Aucun paiement repéré", "warn"],
  introuvable: ["Carte de la société, débit introuvable", "warn"], tiers: ["Au nom d'un tiers", "muted"], deja: ["Débit déjà justifié", "muted"], illisible: ["À saisir à la main", "warn"], sans_objet: ["Montant nul", "muted"], anterieur: ["Antérieure aux relevés", "muted"] };
const TX_DOCS = { fiscal_social: "Document fiscal ou social", releve: "Relevé", contrat: "Contrat", devis: "Devis", bulletin_paie: "Bulletin de paie", autre: "Autre document" };
function txVerdict(f) {
  const us = txATraiter(f.fileId), u = us[0];
  if (!u) { const q = (banqueStore && banqueStore.qualifs) || {}, l = q[f.fileId] || (f.mail && f.mail.corps && q["mail:" + f.mail.mail]) || null; return l && l.justificatif === false ? [TX_DOCS[l.nature] || "Autre document", "muted"] : ["Pièce non lue", "muted"]; }
  if (u.statut === "cca") return u.sur ? ["Payée personnellement", "info"] : ["À vérifier", "warn"];
  return TX_VERDICTS[u.statut] || ["À traiter", "muted"];
}
function txImportOp(op) {
  if (invoiceOfOp(op.id)) return invoiceOfOp(op.id);
  const r = releveOfOp(op.id); if (!r) return null;
  delete state.bankSkip[op.id];
  const res = importReleve(Object.assign({}, r, { ops: (r.ops || []).filter((o) => o.id === op.id) }));
  if (res.error) { alert(res.error); return null; }
  return invoiceOfOp(op.id);
}
function txLink(op, f) { const inv = txImportOp(op); if (!inv) return false; applyFacture(inv, f); toast("Justificatif rapproché ✓"); return true; }
// Factures sans transaction que la liste affiche : exercice, documents écartés ou non, recherche et mois de la barre
// d'outils (la recherche porte aussi sur le texte lu dans le PDF). `lot` : celles qu'on peut comptabiliser ensemble,
// quand une recherche ou un mois restreint la liste ; des factures lues d'émetteurs différents n'y vont pas ensemble.
function txFacturesAffichees() {
  const toutes = txFacturesSansTransaction(txExercice(), txEcartes), q = normName(txFilter.q || "");
  const list = toutes.filter((f) => (!txFilter.mois || String(factureDate(f)).slice(0, 7) === txFilter.mois)
    && (!q || normName([factureEmetteur(f), f.fournisseur, f.nom, f.dossier, String(factureTotal(f).montant).replace(".", ","), txVerdict(f)[0], f.extrait].join(" ")).indexOf(q) > -1));
  let lot = [];
  if (!txEcartes && (q || txFilter.mois)) {
    const R = rapCalcul(); lot = list.map((f) => txLotItem(f, R)).filter(Boolean);
    if (new Set(lot.filter((x) => x.p).map((x) => normName(x.p.emetteur || ""))).size > 1) lot = lot.filter((x) => !x.p);
    lot.sort(txLotTri);
  }
  return { toutes, list, lot };
}
// Fournisseur à proposer pour un lot trouvé par une recherche : le texte cherché, tel qu'il est écrit dans chacune des
// factures (majuscules comprises). Rien s'il manque dans l'une d'elles, ou s'il n'a pas deux lettres de suite.
function txFourDeRecherche(q, lot) {
  const t = String(q || "").trim().replace(/\s+/g, " ");
  if (!/\p{L}{2}/u.test(t) || !lot.length) return "";
  const re = new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"), "i");
  const vus = lot.map((x) => re.exec(String(x.f.extrait || "")) || re.exec(String((x.p && x.p.emetteur) || "")));
  return vus.every(Boolean) ? vus[0][0].replace(/\s+/g, " ") : "";
}
function financeTransactions() {
  if (!banqueStore && !banqueLoading && !banqueError) setTimeout(loadBanque, 0);
  const all = banqueOps(), comptes = (banqueStore && banqueStore.comptes) || [];
  if (!all.length) return `<div class="card"><div style="font-weight:600">Aucune transaction pour l'instant</div><div class="muted" style="font-size:13px;margin-top:4px">${banqueLoading ? "Lecture du Drive en cours…" : banqueError ? "Erreur : " + esc(banqueError) : "Les relevés sont lus par le script « Operations01 banque » (onglet Banque pour l'installation)."}</div></div>`;
  const counts = {}; all.forEach((op) => { const s = txStateOf(op); counts[s] = (counts[s] || 0) + 1; });
  const exercice = txExercice(), nFact = txFacturesSansTransaction(exercice).length;
  const months =[...new Set(all.map((op) => String(op.date || "").slice(0, 7)).filter(Boolean))].sort().reverse().slice(0, 14);
  const rows = txRows();
  const credits = rows.filter((o) => o.montant > 0).reduce((a, o) => a + o.montant, 0), debits = rows.filter((o) => o.montant < 0).reduce((a, o) => a + o.montant, 0);
  const soldeOf = (compte) => { const rs = banqueReleves().filter((r) => r.compte === compte && r.soldeFin != null).sort((a, b) => String(b.au || "").localeCompare(String(a.au || ""))); return rs.length ? rs[0] : null; };
  const compteChips = [`<button class="chip ${!txFilter.compte ? "active" : ""}" data-tx-compte="">Tous les comptes</button>`].concat(comptes.map((c) => { const s = soldeOf(c.compte); return `<button class="chip ${txFilter.compte === c.compte ? "active" : ""}" data-tx-compte="${esc(c.compte)}" title="${esc(c.compte)}">${esc((c.titulaire || c.compte || "").slice(0, 26))}${s ? ` <span class="muted">· ${euros(s.soldeFin)} au ${esc(fmtDate(s.au))}</span>` : ""}</button>`; })).join("");
  const stChips = [["tous", `Toutes <span class="pm-tag">${all.length}</span>`], ["ajustifier", `À justifier <span class="pm-tag">${counts.ajustifier || 0}</span>`], ["justifiee", `Justifiées <span class="pm-tag">${counts.justifiee || 0}</span>`], ["aimporter", `À importer <span class="pm-tag">${counts.aimporter || 0}</span>`], ["nonrequis", `Sans justificatif <span class="pm-tag">${counts.nonrequis || 0}</span>`], ["ignoree", `Ignorées <span class="pm-tag">${counts.ignoree || 0}</span>`], ["factures", `📄 Factures ${exercice} sans transaction <span class="pm-tag">${nFact}</span>`]]
    .map(([id, lbl]) => `<button class="chip ${txFilter.statut === id ? "active" : ""}" data-tx-statut="${id}">${lbl}</button>`).join("");
  const toolbar = `<div class="tx-toolbar"><input data-tx-q placeholder="Rechercher un libellé, un tiers, un montant…" value="${esc(txFilter.q)}" style="min-width:220px"/>
      <select data-tx-mois style="width:auto"><option value="">Toute la période</option>${months.map((m) => `<option value="${m}" ${txFilter.mois === m ? "selected" : ""}>${esc(monthLabel(m))}</option>`).join("")}</select>
      <select data-tx-sens style="width:auto"><option value="">Entrées et sorties</option><option value="credit" ${txFilter.sens === "credit" ? "selected" : ""}>Encaissements</option><option value="debit" ${txFilter.sens === "debit" ? "selected" : ""}>Décaissements</option></select>
      <span class="grow"></span><button class="btn ghost small" data-banque-refresh ${banqueLoading ? "disabled" : ""}>${icon("refresh")} Actualiser</button></div>`;
  let body;
  if (txFilter.statut === "factures") {
    const nEcartes = txFacturesSansTransaction(exercice, true).length;
    if (!nEcartes) txEcartes = false;   // plus rien d'écarté : on revient pour de bon à la liste des factures
    const vueEcartes = txEcartes;
    const { toutes, list, lot } = txFacturesAffichees(), ailleurs = txFacturesSansTransaction().length - nFact, exs = txExercices();
    const lotBtn = lot.length >= 2 ? `<button class="btn secondary small" data-tx-lot>${lot.length === list.length ? `Comptabiliser les ${lot.length} factures affichées…` : `Comptabiliser ${lot.length} des ${list.length} documents affichés…`}</button>` : "";
    // Seules les factures de l'exercice sont listées. Les autres ne sont que masquées : elles restent sur le Drive.
    const note = `<div class="rap-bar"><span class="grow muted">${vueEcartes ? `Documents de ${exercice} que tu as écartés : rien à comptabiliser. Ils restent à leur place sur le Drive.` : `Factures datées de ${exercice} que rien ne relie encore à une transaction ou à une écriture : ouvre-les pour les comptabiliser.${ailleurs ? ` ${ailleurs} pièce${ailleurs > 1 ? "s" : ""} d'autres années ${ailleurs > 1 ? "ne sont pas listées : elles restent" : "n'est pas listée : elle reste"} à ${ailleurs > 1 ? "leur" : "sa"} place sur le Drive.` : ""}`}</span>${lotBtn}${nEcartes ? `<button class="btn ghost small" data-tx-ecartes>${vueEcartes ? "Revenir aux factures" : `${nEcartes} écarté${nEcartes > 1 ? "s" : ""}`}</button>` : ""}${exs.length > 1 ? `<label class="md-ctl sort-ctl"><span>Exercice</span><select data-tx-exercice>${exs.map((y) => `<option value="${y}" ${y === exercice ? "selected" : ""}>${y}</option>`).join("")}</select></label>` : ""}</div>`;
    // Sur téléphone, la colonne « Rapprochement » passe sous le nom de la facture (classe tx-factures) : le montant reste visible.
    body = `${note}<div class="card tx-card"><table class="tx-table tx-factures"><thead><tr><th>Date</th><th>Facture</th><th style="text-align:right">Montant</th><th>Rapprochement</th></tr></thead><tbody>${list.map((f) => { const fd = factureDate(f), t = factureTotal(f), [lbl, cls] = txVerdict(f); const open = txOpen === "f:" + f.fileId;
      const badge = `<span class="tx-badge ${cls}">${esc(lbl)}</span>${t.n > 1 ? ` <span class="pm-tag">${t.n} achats</span>` : ""}`;
      return `<tr class="tx-row ${open ? "open" : ""}" data-tx-open="f:${esc(f.fileId)}"><td class="tx-date">${esc(fd ? fmtDate(fd) : "—")}</td><td><div class="tx-label">${esc(factureEmetteur(f))}</div><div class="tx-sub">${esc(f.nom || "")}${f.dossier ? " · " + esc(f.dossier) : ""}</div><div class="tx-fact-m">${badge}</div></td><td class="tx-amount">${esc(rapMontant(t.montant, t.devise))}</td><td>${badge}</td></tr>`; }).join("") || `<tr><td colspan="4" class="muted" style="text-align:center;padding:18px">${toutes.length ? "Aucune facture pour cette recherche." : vueEcartes ? "Aucun document écarté." : `Toutes les factures ${exercice} du Drive sont reliées à une transaction ou comptabilisées.`}</td></tr>`}</tbody></table></div>`;
  } else {
    const catOpts = (sel) => '<option value="">— Catégorie —</option>' + categoryOptions(sel);
    let html = "", lastMonth = null;
    rows.forEach((op) => {
      const m = String(op.date || "").slice(0, 7);
      if (m !== lastMonth) { lastMonth = m; html += `<tr class="tx-month"><td colspan="5">${esc(monthLabel(m))}</td></tr>`; }
      const inv = invoiceOfOp(op.id), st = txStateOf(op), [lbl, cls] = TX_STATES[st];
      const cat = inv ? `<select class="tx-cat" data-tx-cat="${inv.id}" title="Catégorie">${catOpts(inv.categoryName)}</select>` : `<span class="muted" style="font-size:12px">${esc(bankRuleFor(op).categoryName || "—")}</span>`;
      html += `<tr class="tx-row ${txOpen === op.id ? "open" : ""}" data-tx-open="${esc(op.id)}"><td class="tx-date">${esc(fmtDate(op.date))}</td>
        <td><div class="tx-label">${esc(bankOpLabel(op))}${op.doute ? ' <span title="Montant ou sens à vérifier" style="color:#d23c3c">?</span>' : ""}</div><div class="tx-sub">${esc((op.detail || op.nature || "").slice(0, 90))}${comptes.length > 1 && !txFilter.compte ? ` · ${esc((op._titulaire || op._compte || "").slice(0, 20))}` : ""}</div></td>
        <td class="tx-catcell">${cat}</td><td class="tx-amount ${op.montant >= 0 ? "pos" : "neg"}">${euros(op.montant)}</td>
        <td><span class="tx-badge ${cls}">${st === "justifiee" ? "📎 " : ""}${lbl}</span></td></tr>`;
    });
    body = `<div class="card tx-card"><table class="tx-table"><thead><tr><th>Date</th><th>Transaction</th><th>Catégorie</th><th style="text-align:right">Montant</th><th>Justificatif</th></tr></thead><tbody>${html || `<tr><td colspan="5" class="muted" style="text-align:center;padding:18px">Aucune transaction pour ce filtre.</td></tr>`}</tbody></table></div>`;
  }
  const totals = txFilter.statut === "factures" ? "" : `<div class="tx-totals"><span>${rows.length} transaction${rows.length > 1 ? "s" : ""}</span><span class="pos">+ ${euros(credits)}</span><span class="neg">${euros(debits)}</span><span><strong>${euros(credits + debits)}</strong> net</span></div>`;
  return `<div class="chip-row" style="margin-bottom:8px">${compteChips}</div><div class="chip-row" style="margin-bottom:10px">${stChips}</div>${toolbar}${totals}${body}${txOpen ? txDrawerHtml() : ""}`;
}
// ---- Comptabiliser une facture sans transaction ----
// Le volet d'une facture permet de la caractériser (intitulé, date, montant, TVA récupérable, catégorie, société,
// règlement) puis de créer son écriture : charge de l'exercice, ou immobilisation amortie sur plusieurs années.
// Les valeurs proposées viennent de la lecture vérifiée de la pièce et du rapprochement ; rien n'est écrit avant
// « Comptabiliser », et la TVA n'est récupérée que si l'utilisateur le demande. Le brouillon ne retient que ce
// qu'il a modifié : { fileId, unite (achat choisi dans un fichier qui en réunit plusieurs), o: { champ: saisie } }.
let txCompta = null;
const numFr = (s) => { const n = parseFloat(String(s == null ? "" : s).replace(/\s/g, "").replace(",", ".")); return isFinite(n) ? n : null; };
// Montant HT et taux d'une écriture à partir du TTC payé et de la TVA récupérable, en centimes : le TTC de
// l'écriture reste exactement le montant payé, et sa TVA exactement celle qui a été saisie.
function htEtTaux(ttc, tva) {
  const T = Math.round((ttc || 0) * 100), V = Math.max(0, Math.min(Math.round((tva || 0) * 100), T - 1)), H = T - V;
  return { amount: H / 100, vatRate: V > 0 && H > 0 ? Math.round((V / H) * 1e12) / 1e10 : 0 };
}
// Même chose à partir d'un taux (20 %…) : la TVA est arrondie au centime, le TTC reste exactement le montant payé.
function htAuTaux(ttc, taux) {
  const T = Math.round((ttc || 0) * 100), t = Number(taux) || 0;
  if (!(t > 0)) return { amount: T / 100, vatRate: 0 };
  const H = Math.round(T / (1 + t / 100));
  return htEtTaux(T / 100, (T - H) / 100);
}
// Catégorie la plus fréquente parmi les écritures déjà justifiées par une pièce du même émetteur.
function txCategorieDe(emetteur) {
  const R = typeof rapCalcul === "function" ? rapCalcul() : null, n = normName(emetteur || ""); if (!R || !R.P || !n) return "";
  const c = {}; state.invoices.forEach((v) => { const p = v.bankFactureId && R.P[v.bankFactureId], e = v.categoryName && ((p && p.emetteur) || v.fournisseur); if (e && normName(e) === n) c[v.categoryName] = (c[v.categoryName] || 0) + 1; });
  return Object.keys(c).sort((a, b) => c[b] - c[a])[0] || "";
}
// Tout ce que le formulaire affiche et ce que « Comptabiliser » écrira, pour la facture f.
function txComptaCtx(f) {
  if (!txCompta || txCompta.fileId !== f.fileId) txCompta = { fileId: f.fileId, unite: "", o: {} };
  const o = txCompta.o, R = typeof rapCalcul === "function" ? rapCalcul() : null;
  const us = txATraiter(f.fileId), u = us.find((x) => x.id === txCompta.unite) || us[0] || null;
  const p = (u && R.P[u.principal]) || null, fp = (p && R.F[p.fileId]) || f;      // pièce lue, et fichier qui la porte
  const avoir = !!(u && u.avoir), simple = !(u && ((u.groupe || []).length > 1 || (u.opsPlus || []).length));
  const devise = (u && u.total && u.total.devise) || "EUR", origine = u && u.total ? u.total.montant : null;
  // Montant en euros : celui de la pièce, ou sa conversion au cours de la BCE du jour de l'achat.
  const eurLu = !u ? f.montant : u.eur != null ? u.eur : devise === "EUR" ? origine : u.conversion ? u.conversion.eur : null;
  // Opérations des relevés qui peuvent régler la pièce : celle que le rapprochement tient pour certaine d'abord.
  const ops = [], addOp = (op, sur) => { if (op && (avoir ? op.montant > 0 : op.montant < 0) && !ops.some((x) => x.op.id === op.id)) ops.push({ op, sur }); };
  if (u && R) { if (u.statut === "certain") addOp(R.O[u.opId], true); (u.candidats || []).forEach((c) => addOp(R.O[c.opId], false)); if (u.voisine) addOp(R.O[u.voisine], false); }
  txOpsForFacture(f, eurLu != null ? eurLu : undefined).forEach((c) => addOp(c.op, false));
  ops.splice(6);
  const L = avoir ? ["Crédit du relevé", "Crédit possible", "Remboursée sur un compte personnel — compte courant d'associé", "Remboursée à la société — pas encore sur un relevé", "Pas encore remboursée — à encaisser"]
    : ["Débit du relevé", "Débit possible", "Payée personnellement — compte courant d'associé", "Payée par la société — pas encore sur un relevé", "Pas encore payée — à payer"];
  const modes = ops.map((x) => ["op:" + x.op.id, `${x.sur ? L[0] : L[1]} · ${fmtDate(x.op.date)} · ${euros(Math.abs(x.op.montant))} · ${bankOpLabel(x.op).slice(0, 36)}`]).concat([["associe", L[2]], ["societe", L[3]], ["apayer", L[4]]]);
  const defMode = u && u.statut === "certain" && ops[0] && ops[0].sur ? "op:" + ops[0].op.id : u && u.statut === "cca" && u.sur ? "associe" : "";
  const mode = o.mode != null && modes.some((m) => m[0] === o.mode) ? o.mode : defMode;
  const choix = mode.indexOf("op:") === 0 ? ops.find((x) => "op:" + x.op.id === mode) : null, op = choix ? choix.op : null, invOp = op ? invoiceOfOp(op.id) : null;
  const existe = (n) => (n && state.categories.some((c) => c.name === n) ? n : "");
  const titreDef = op ? (invOp ? invOp.title : bankOpLabel(op)) : ((avoir ? "Remboursement " : "") + ((p && p.emetteur) || factureEmetteur(f)) + (p && p.objet ? " — " + String(p.objet).slice(0, 70) : "")).trim();
  const title = o.title != null ? o.title : titreDef;
  const date = op ? op.date : o.date != null ? o.date : (u && u.date) || factureDate(f) || todayISO();
  const ttc = op ? Math.abs(op.montant) : o.ttc != null ? numFr(o.ttc) : eurLu;
  // TVA lue sur la pièce : proposée d'un geste, jamais récupérée d'office (transport de personnes, hôtel, TVA étrangère… ne se récupèrent pas).
  const tvaLue = p && simple && !avoir && p.devise === "EUR" && p.tva > 0 && p.ttc > 0 && p.tva < p.ttc && ttc != null && Math.abs(ttc - p.ttc) < 0.005 ? Math.round(p.tva * 100) / 100 : null;
  const tvaDef = invOp && Number(invOp.vatRate) ? Math.round((invTTC(invOp) - (invOp.amount || 0)) * 100) / 100 : 0;
  const tva = avoir ? 0 : o.tva != null ? numFr(o.tva) || 0 : tvaDef;
  const catHist = existe(txCategorieDe(p && p.emetteur));
  const catDef = op ? existe(invOp ? invOp.categoryName : bankRuleFor(op).categoryName) || catHist : catHist;
  const cat = o.cat != null ? o.cat : catDef;
  const soc = op ? (invOp ? invOp.companyId : state.bankMap[op._compte]) || "" : o.soc != null ? o.soc : rapSociete() || (state.companies[0] ? state.companies[0].id : "");
  const assos = associates(), asso = o.asso != null ? o.asso : (rapAssocie() || (assos.length === 1 ? assos[0] : {})).id || "";
  const immo = avoir ? false : o.immo != null ? !!o.immo : !!(invOp && invOp.amort);
  const years = o.years != null ? numFr(o.years) : invOp && invOp.amort ? Number(invOp.amort.years) : 3;
  const start = o.start != null ? o.start : (invOp && invOp.amort && invOp.amort.start) || "";
  const jour = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ""));
  const erreur = !mode ? "Choisis le règlement." : !(ttc > 0) ? "Indique le montant TTC, en euros." : !jour(date) ? "Indique la date." : tva < 0 || tva >= ttc ? "La TVA récupérable doit rester inférieure au montant TTC."
    : !op && !soc ? "Choisis la société." : mode === "associe" && !asso ? "Choisis l'associé qui a payé." : immo && !(years >= 1 && years <= 50) ? "Indique une durée d'amortissement, de 1 à 50 ans." : immo && start && !jour(start) ? "Indique la date de mise en service." : "";
  const catC = state.categories.find((c) => c.name === cat), nature = catC && (catC.nature || normName(catC.name) === "TVA") ? catNature(catC) : (avoir ? "produit" : "charge");
  // Catégorie sans TVA récupérable : la TVA n'est ni proposée ni déduite, la charge est le TTC.
  const nonRecup = !avoir && !!cat && nature === "charge" && !tvaRecuperable(cat), tvaF = nonRecup ? 0 : tva;
  return { f, fp, u, us, p, R, avoir, simple, devise, origine, eurLu, ops, modes, mode, op, sur: !!(choix && choix.sur), invOp, title, date, ttc, tva: tvaF, tvaLue, nonRecup, cat, catProposee: o.cat == null && !invOp && !!catDef, soc, assos, asso, immo, years, start, erreur, nature, h: htEtTaux(ttc, tvaF) };
}
// Bas du formulaire, recalculé à chaque frappe : plan d'amortissement, résumé de l'écriture, bouton.
function txComptaDyn(x) {
  const plan = x.immo && !x.erreur ? amortPlan({ direction: "depense", amount: x.h.amount, startDate: x.date, amort: { years: x.years, start: x.start } }) : [];
  const an = String(x.date || "").slice(0, 4);
  const resume = x.erreur ? x.erreur : plan.length ? `Hors compte de résultat : ${euros(x.h.amount)} amortis sur ${ansLabel(x.years)} — dotation ${plan[0].year} : ${euros(plan[0].dotation)}.`
    : `${x.nature === "bilan" ? "Hors résultat" : (x.nature === "produit" ? "Produit " : "Charge ") + an} : ${euros(x.h.amount)}${x.tva ? " HT · TVA récupérable " + euros(x.tva) : ""}.`;
  return `${plan.length ? amortPlanHtml(plan) + `<div class="muted compta-aide">${AMORT_AIDE}${x.h.amount < 500 ? " En dessous de 500 € HT, un bien peut rester en charge de l'exercice." : ""}</div>` : ""}
    <div class="compta-action"><button class="btn" data-cf-ok ${x.erreur ? "disabled" : ""}>${icon("check")} Comptabiliser</button><span class="muted">${esc(resume)}</span></div>`;
}
function txComptaHtml(f) {
  const x = txComptaCtx(f), o = txCompta.o, u = x.u;
  const sel = (name, opts, val) => `<select data-cf="${name}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === val ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  const achats = x.us.length > 1 ? `<div class="chip-row" style="margin-bottom:10px">${x.us.map((a, i) => `<button class="chip ${a === u ? "active" : ""}" data-cf-unite="${esc(a.id)}">Achat ${i + 1}${a.total ? " · " + esc(rapMontant(a.total.montant, a.total.devise)) : ""}</button>`).join("")}</div>` : "";
  const q = (banqueStore && banqueStore.qualifs) || {}, lu = q[f.fileId] || (f.mail && f.mail.corps && q["mail:" + f.mail.mail]) || null;
  const note = u ? [u.raison ? "Rapprochement : " + u.raison + (/[.?!]$/.test(u.raison) ? "" : ".") : "", (u.fichiers || []).length > 1 ? `Cet achat réunit ${u.fichiers.length} pièces du Drive (facture, reçu de carte…) : toutes seront rattachées à l'écriture.` : "", x.us.length > 1 ? `Ce fichier réunit ${x.us.length} achats : chacun a son écriture.` : ""].filter(Boolean).join(" ")
    : lu && lu.justificatif === false ? `Ce document n'a pas été lu comme un justificatif d'achat (${(TX_DOCS[lu.nature] || "autre document").toLowerCase()}) : vérifie le montant et la date avant de le comptabiliser.`
    : "Pièce pas encore lue : le montant et la date viennent du nom et du texte du fichier, vérifie-les.";
  const cv = u && u.conversion && x.devise !== "EUR" ? u.conversion : null;
  const origine = x.devise !== "EUR" && x.origine != null ? `<div class="muted compta-aide">Montant d'origine : ${esc(rapMontant(x.origine, x.devise))}${x.op ? "" : cv && o.ttc == null ? `, converti au cours de la BCE${cv.dateTaux ? " du " + esc(fmtDate(cv.dateTaux)) : ""} (1 € = ${esc(String(cv.taux).replace(".", ","))} ${esc(x.devise)})` : ""}.${x.op ? "" : " Si tu connais le montant réellement débité en euros, saisis-le."}</div>` : "";
  const lot = x.p ? txLot(f) : [], dansLot = lot.length >= 2 && lot.some((l) => l.f.fileId === f.fileId);
  const lotHtml = dansLot ? `<div class="compta-lot"><span>${lot.length} factures de ${esc(lot[0].p.emetteur)} attendent leur écriture.</span><button class="btn secondary small" data-cf-lot>Les comptabiliser ensemble…</button></div>` : "";
  return `<div class="section-h" style="margin-top:6px">Comptabiliser</div>${lotHtml}${achats}<div class="compta-note">${esc(note)}</div>
    <label class="field"><span>Intitulé</span><input data-cf="title" value="${esc(x.title)}"/></label>
    <div class="compta-2"><label class="field"><span>Date</span><input type="date" data-cf="date" value="${esc(x.date || "")}" ${x.op ? "disabled" : ""}/></label>
      <label class="field"><span>Montant TTC (€)</span><input type="number" step="0.01" min="0" inputmode="decimal" data-cf="ttc" value="${x.ttc != null ? x.ttc : ""}" ${x.op ? "disabled" : ""}/></label></div>${origine}
    ${x.avoir ? "" : x.nonRecup ? `<div class="muted compta-aide">Catégorie « ${esc(x.cat)} » : TVA non récupérable, la charge est le montant TTC.</div>` : `<div class="compta-2"><label class="field"><span>TVA récupérable (€)</span><input type="number" step="0.01" min="0" inputmode="decimal" data-cf="tva" value="${x.tva || ""}" placeholder="0"/></label>
      <div class="field"><span>Montant HT</span><div class="compta-val" data-cf-ht>${euros(x.h.amount)}</div></div></div>
    ${x.tvaLue != null && Math.abs(x.tvaLue - x.tva) > 0.004 ? `<button class="chip compta-chip" data-cf-tva="${x.tvaLue}">TVA lue sur la facture : ${euros(x.tvaLue)} · Récupérer</button>` : ""}`}
    <label class="field"><span>Catégorie</span><select data-cf="cat"><option value="">À catégoriser</option>${categoryOptions(x.cat)}</select></label>
    ${x.catProposee ? `<div class="muted compta-aide">Catégorie de tes précédentes écritures ${x.op ? "pour ce libellé ou ce fournisseur" : "de ce fournisseur"}.</div>` : ""}
    ${!x.op && state.companies.length > 1 ? `<label class="field"><span>Société</span>${sel("soc", (x.soc ? [] : [["", "— Choisir —"]]).concat(state.companies.map((c) => [c.id, c.name || "Sans nom"])), x.soc)}</label>` : ""}
    <label class="field"><span>Règlement</span>${sel("mode", [["", "— Choisir —"]].concat(x.modes), x.mode)}</label>
    ${x.mode === "associe" && x.assos.length !== 1 ? `<label class="field"><span>Associé</span>${sel("asso", [["", "— Choisir —"]].concat(x.assos.map((c) => [c.id, contactName(c)])), x.asso)}</label>` : ""}
    ${x.avoir ? "" : `<div class="field"><span>Traitement comptable</span><div class="chip-row"><button class="chip ${x.immo ? "" : "active"}" data-cf-immo="0">Charge de l'exercice</button><button class="chip ${x.immo ? "active" : ""}" data-cf-immo="1">Immobilisation à amortir</button></div></div>
    ${x.immo ? `<div class="compta-2"><label class="field"><span>Durée (années)</span><input type="number" min="1" max="50" step="1" inputmode="numeric" data-cf="years" value="${x.years != null ? x.years : ""}"/></label>
      <label class="field"><span>Mise en service</span><input type="date" data-cf="start" value="${esc(x.start || x.date || "")}"/></label></div>` : ""}`}
    <div data-cf-dyn>${txComptaDyn(x)}</div>`;
}
// Crée l'écriture de la facture (ou complète celle de l'opération du relevé choisie). Renvoie l'écriture, ou null si rien n'a été écrit.
function txComptabiliser(f) {
  const x = txComptaCtx(f), R = x.R;
  if (x.erreur) { toast(x.erreur); return null; }
  let inv;
  if (x.op) {
    const deja = invoiceOfOp(x.op.id);
    if (x.u) { if (!rapAppliquer(R, x.u, x.sur ? null : x.op.id)) { toast("Cette transaction porte déjà une autre pièce : rien n'a été modifié."); return null; } }
    else {
      if (deja && deja.receiptUrl && deja.bankFactureId !== f.fileId) { toast("Cette transaction porte déjà une autre pièce : rien n'a été modifié."); return null; }
      const i0 = txImportOp(x.op); if (!i0) return null;
      i0.receiptUrl = f.url; i0.bankFactureId = f.fileId; i0.noReceipt = false;
    }
    inv = invoiceOfOp(x.op.id); if (!inv) return null;
    if (x.title.trim()) inv.title = x.title.trim();
    if ((inv.categoryName || "") !== x.cat) { inv.categoryName = x.cat; if (x.cat) learnBankRule(x.op, x.cat); }
    // Le TTC de l'écriture reste le montant débité ; la TVA récupérable en sort. Un achat débité en plusieurs fois, ou payé avec d'autres, garde ses montants.
    if (x.simple) { const h = htEtTaux(Math.abs(x.op.montant), x.tva); inv.amount = h.amount; inv.vatRate = h.vatRate; }
  } else {
    const paye = x.mode !== "apayer";
    inv = { id: uid(), title: x.title.trim() || "Dépense", reference: (x.p && x.p.numero) || "", direction: x.avoir ? "recette" : "depense", status: paye ? "payee" : x.avoir ? "emise" : "aPayer",
      amount: x.h.amount, vatRate: x.h.vatRate, startDate: x.date, hasDueDate: false, dueDate: "", paymentDate: paye ? x.date : "", companyId: x.soc, contactId: null, categoryName: x.cat,
      payMode: x.mode === "associe" ? "associe" : "compte", accountId: null, associateId: x.mode === "associe" ? x.asso : null, receiptUrl: x.fp.url, noReceipt: false, bankFactureId: x.fp.fileId };
    if (x.u) {
      const autres = (x.u.fichiers || []).filter((id) => id !== x.fp.fileId); if (autres.length) inv.bankFactureIds = autres;
      const pieces = rapPiecesDe(R, [x.u]); if (pieces) inv.bankPieceIds = pieces;
      // Achat en devise : le cours de la BCE si le montant proposé est gardé, sinon celui que donne le montant saisi.
      if (x.devise !== "EUR" && x.origine) inv.fx = txCompta.o.ttc == null && x.u.conversion ? { devise: x.devise, montant: x.origine, taux: x.u.conversion.taux, dateTaux: x.u.conversion.dateTaux || x.u.conversion.date || "", source: "BCE" }
        : { devise: x.devise, montant: x.origine, taux: Math.round((x.origine / x.ttc) * 1e6) / 1e6, source: "banque" };
    }
    state.invoices.push(inv);
  }
  if (x.immo && inv.direction === "depense") inv.amort = { years: x.years, start: x.start && x.start !== inv.startDate ? x.start : "" }; else delete inv.amort;
  save();
  return inv;
}
// ---- Comptabiliser ensemble plusieurs factures ----
// Deux entrées : la fiche d'une facture lue (« Les comptabiliser ensemble… » : les factures du même émetteur) et la
// liste filtrée par une recherche ou un mois (« Comptabiliser les N factures affichées… »). Un même fournisseur, une
// même catégorie, la TVA lue récupérée si la case reste cochée — ou, pour des factures que la lecture vérifiée n'a
// pas encore vues, le taux choisi (le montant est alors celui du script, affiché dans la liste) — et une écriture
// « à payer » par facture, que le virement du relevé réglera ensuite (même TTC, nom du fournisseur) sans seconde
// charge. Un débit que le rapprochement tient pour certain est relié d'office. Les virements du fournisseur déjà sur
// les relevés, du même montant et de la même année, ne sont reliés que sur demande, dans l'ordre (la plus ancienne
// facture au plus ancien virement) : la date du paiement fixe la période de TVA de la facture.
const jourOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ""));
const nomCourt = (f) => String(f.nom || "").replace(/\.[a-z0-9]{2,4}$/i, "").replace(/^(facture|invoice|re[çc]u)\s*[-_:]?\s*/i, "").trim();
// Élément d'un lot, ou null pour une facture à comptabiliser seule : avoir, devise, plusieurs achats, payée
// personnellement, document qui n'est pas une facture, montant ou date inconnus.
function txLotItem(f, R) {
  const p = R && R.P ? R.P[f.fileId] || null : null, us = txATraiter(f.fileId), u = us[0] || null;
  if (p) {
    if (!(p.justificatif && p.sens === "achat" && p.nature !== "avoir" && p.devise === "EUR" && p.ttc > 0 && jourOk(p.date))) return null;
    if (R.P[f.fileId + "#2"] || us.length > 1 || (u && (u.statut === "cca" || (u.fichiers || []).length > 1))) return null;
    return { f, p, u, ttc: p.ttc, date: p.date, numero: p.numero || nomCourt(f) };
  }
  if (txUnites(f.fileId).length || !(f.montant > 0) || !jourOk(factureDate(f))) return null;
  return { f, p: null, u: null, ttc: Math.round(f.montant * 100) / 100, date: factureDate(f), numero: nomCourt(f) };
}
const txLotTri = (a, b) => String(a.date).localeCompare(String(b.date)) || String(a.numero || "").localeCompare(String(b.numero || ""), "fr", { numeric: true });
// Factures lues du même émetteur que f, sans écriture.
function txLot(f) {
  const R = typeof rapCalcul === "function" ? rapCalcul() : null, p0 = R && R.P ? R.P[f.fileId] : null;
  if (!p0 || !p0.emetteur) return [];
  const n = normName(p0.emetteur);
  return txFacturesSansTransaction(txExercice()).map((g) => txLotItem(g, R)).filter((x) => x && x.p && normName(x.p.emetteur || "") === n).sort(txLotTri);
}
// Règlement de chaque facture du lot : débit certain, virement du fournisseur proposé (relié si `relier`), sinon à payer.
function txLotPlan(lot, relier, fournisseur) {
  const R = rapCalcul(), pris = new Set();
  const plan = lot.map((x) => { const op = x.u && x.u.statut === "certain" && x.u.opId ? R.O[x.u.opId] || null : null; if (op) pris.add(op.id); return { x, op, sur: !!op, propose: null }; });
  if (normName(fournisseur || "").length < 3) return plan;
  const sansPiece = (o) => { const v = invoiceOfOp(o.id); return !(v && (v.bankFactureId || v.receiptUrl)); };
  const libres = banqueOps().filter((o) => o.montant < 0 && !pris.has(o.id) && txStateOf(o) !== "ignoree" && sansPiece(o) && nomDansLibelle(fournisseur, o))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  plan.forEach((l) => {
    if (l.op) return;
    const i = libres.findIndex((o) => Math.abs(Math.abs(o.montant) - l.x.ttc) < 0.005 && String(o.date).slice(0, 4) === String(l.x.date).slice(0, 4));
    if (i < 0) return;
    l.propose = libres.splice(i, 1)[0]; if (relier) l.op = l.propose;
  });
  return plan;
}
// TVA récupérable d'une facture du lot, pour un TTC donné : celle lue sur la facture (o.mode "lue", si o.tva), ou
// celle que contient le TTC au taux choisi (o.mode "taux").
function txLotTvaDe(x, ttc, o) {
  if (o.cat && cdrNatCat(o.cat) !== "produit" && !tvaRecuperable(o.cat)) return 0;   // catégorie sans TVA récupérable
  if (o.mode === "lue") return o.tva && x.p && x.p.tva > 0 && x.p.tva < x.p.ttc && Math.abs(ttc - x.p.ttc) < 0.005 ? Math.round(x.p.tva * 100) / 100 : 0;
  const h = htAuTaux(ttc, Number(o.taux) || 0); return Math.round((ttc - h.amount) * 100) / 100;
}
const txLotTitre = (x, four) => (four + (x.p && x.p.objet ? " — " + String(x.p.objet).slice(0, 60) : "") + (x.numero ? " (" + x.numero + ")" : "")).trim();
// Écriture d'une facture d'achat du Drive (élément x d'un lot) : réglée par le débit `op` du relevé (`sur` : celui que le
// rapprochement tient pour certain), ou payée par l'associé x.asso le x.payeLe (compte courant), sinon « à payer ».
// o : { fournisseur, cat, mode, tva, taux, soc }. Renvoie l'écriture, ou null.
function txAchatEcrire(x, op, sur, o, R) {
  const { f, u } = x;
  if (state.invoices.some((v) => v.bankFactureId === f.fileId)) return null;   // déjà comptabilisée entre-temps
  let inv;
  if (op) {
    if (u) { if (!rapAppliquer(R, u, sur ? null : op.id)) return null; }
    else { const i0 = txImportOp(op); if (!i0 || (i0.bankFactureId && i0.bankFactureId !== f.fileId)) return null; i0.receiptUrl = f.url; i0.bankFactureId = f.fileId; i0.noReceipt = false; }
    inv = invoiceOfOp(op.id); if (!inv) return null;
    const ttc = Math.abs(op.montant), h = htEtTaux(ttc, txLotTvaDe(x, ttc, o)); inv.amount = h.amount; inv.vatRate = h.vatRate;
  } else {
    const h = htEtTaux(x.ttc, txLotTvaDe(x, x.ttc, o)), asso = x.asso || null;
    inv = { id: uid(), title: "", reference: "", direction: "depense", status: asso ? "payee" : "aPayer", amount: h.amount, vatRate: h.vatRate, startDate: x.date, hasDueDate: false, dueDate: "",
      paymentDate: asso ? x.payeLe || x.date : "", companyId: o.soc, contactId: null, categoryName: "", payMode: asso ? "associe" : "compte", accountId: null, associateId: asso,
      receiptUrl: f.url, noReceipt: false, bankFactureId: f.fileId };
    const pieces = u ? rapPiecesDe(R, [u]) : null; if (pieces) inv.bankPieceIds = pieces;
    state.invoices.push(inv);
  }
  inv.title = txLotTitre(x, o.fournisseur); inv.categoryName = o.cat; inv.fournisseur = o.fournisseur; if (x.numero) inv.reference = x.numero;
  return inv;
}
// Crée les écritures du lot. o : { fournisseur, cat, mode, tva, taux, relier, soc }. Renvoie { n, payees }.
function txLotComptabiliser(lot, o) {
  const R = rapCalcul(), plan = txLotPlan(lot, o.relier, o.fournisseur);
  let n = 0, payees = 0;
  // Les débits d'abord : importer une opération ne doit pas régler l'une des écritures « à payer » créées ici.
  plan.filter((l) => l.op).concat(plan.filter((l) => !l.op)).forEach((l) => {
    if (!txAchatEcrire(l.x, l.op, l.sur, o, R)) return;
    if (l.op) payees++;
    n++;
  });
  return { n, payees };
}
// lot : éléments de txLotItem, triés. exclus : factures affichées qui ne s'y prêtent pas (à comptabiliser une à une).
// catInit : catégorie déjà choisie dans la fiche. four0 : fournisseur proposé quand aucune lecture ne le donne.
function ouvrirLot(lot, exclus, catInit, four0) {
  if (lot.length < 2) return;
  const lus = lot.filter((x) => x.p), nonLus = lot.length - lus.length;
  const ems = [...new Set(lus.map((x) => normName(x.p.emetteur || "")))];
  const emLu = lus.length && ems.length === 1 && ems[0] ? lus[0].p.emetteur : "";
  const ans = [...new Set(lot.map((x) => String(x.date).slice(0, 4)))], an = ans.length === 1 ? " " + ans[0] : "";
  const tvaLue = !nonLus && lot.every((x) => x.p.tva > 0 && x.p.tva < x.p.ttc);
  const st = { mode: tvaLue ? "lue" : "taux", tva: tvaLue && lot.every((x) => x.p.confiance !== "basse"), taux: "", relier: false, cle: null };
  const four = emLu || four0 || "", catDef = catInit || (four && txCategorieDe(four)) || "";
  const cents = (x) => Math.round(x * 100);
  const totTva = tvaLue ? lot.reduce((t, x) => t + cents(txLotTvaDe(x, x.ttc, { mode: "lue", tva: true })), 0) / 100 : 0;
  const tauxOpts = [["", "— Choisir —"], ["0", "Aucune TVA"], ["2.1", "2,1 %"], ["5.5", "5,5 %"], ["10", "10 %"], ["20", "20 %"]];
  showModal(`<div class="modal-head"><strong class="grow">Comptabiliser ${lot.length} factures${emLu ? " de " + esc(emLu) : ""}</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <div class="muted" style="font-size:13px;margin-bottom:10px">Une écriture par facture, dans la même catégorie. Une facture reste à payer jusqu'au virement qui la règle : à l'import du relevé, il la marque payée, sans compter une seconde charge.</div>
    ${nonLus ? `<div class="compta-lot"><span>${nonLus === lot.length ? `Ces factures n'ont pas encore de lecture vérifiée` : `${nonLus} de ces factures n'ont pas encore de lecture vérifiée`} : leur date et leur montant TTC sont ceux que le script a lus sur le Drive. Vérifiez-les dans la liste ci-dessous.</span></div>` : ""}
    ${exclus ? `<div class="muted" style="font-size:13px;margin-bottom:10px">${exclus === 1 ? "L'autre document affiché ne s'y prête pas" : `Les ${exclus} autres documents affichés ne s'y prêtent pas`} (document qui n'est pas une facture d'achat, avoir, devise étrangère, plusieurs achats, montant ou date inconnus) : ${exclus === 1 ? "il se traite" : "ils se traitent"} un à un.</div>` : ""}
    <label class="field"><span>Fournisseur</span><input data-lot-four autocomplete="off" value="${esc(four)}"/></label>
    <label class="field"><span>Catégorie</span><select data-lot-cat><option value="">— Choisir —</option>${categoryOptions(state.categories.some((c) => c.name === catDef) ? catDef : "")}<option value="__nouvelle">Nouvelle catégorie…</option></select></label>
    <label class="field" data-lot-neuve hidden><span>Nom de la nouvelle catégorie</span><input data-lot-nom autocomplete="off"/></label>
    ${tvaLue ? `<label class="cdr-rc-regle"><input type="checkbox" data-lot-tva ${st.tva ? "checked" : ""}/><span>Récupérer la TVA lue sur les factures : <strong>${euros(totTva)}</strong></span></label>`
      : `<label class="field"><span>TVA, sur le montant TTC de chaque facture</span><select data-lot-taux>${tauxOpts.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>`}
    <div data-lot-relier-box></div>
    <details class="cdr-rc-ops" ${nonLus ? "open" : ""}><summary>Les ${lot.length} factures</summary><div class="cdr-rc-liste" data-lot-liste></div></details>
    <div class="cdr-rc-res" data-lot-res></div>
    <div class="inline" style="justify-content:flex-end;margin-top:12px;gap:8px"><button class="btn secondary" data-lot-annuler>Annuler</button><button class="btn" data-lot-ok>Comptabiliser</button></div>`);
  const $ = (s) => document.querySelector(s), sel = $("[data-lot-cat]"), neuve = $("[data-lot-neuve]"), nom = $("[data-lot-nom]"), inFour = $("[data-lot-four]"), selTaux = $("[data-lot-taux]"), ok = $("[data-lot-ok]");
  const cat = () => (sel.value === "__nouvelle" ? nom.value.trim() : sel.value), fournisseur = () => inFour.value.trim().replace(/\s+/g, " ");
  const opts = () => ({ fournisseur: fournisseur(), cat: cat(), mode: st.mode, tva: st.tva, taux: st.taux, relier: st.relier });
  // Virements du fournisseur déjà sur les relevés : la case suit le nom saisi.
  const majRelier = () => {
    const proposes = txLotPlan(lot, false, fournisseur()).filter((l) => l.propose), cle = proposes.map((l) => l.propose.id).join(",");
    if (cle === st.cle) return; st.cle = cle; st.relier = false;
    const box = $("[data-lot-relier-box]"), f4 = esc(fournisseur()), dates = esc(proposes.map((l) => fmtDate(l.propose.date)).join(", "));
    box.innerHTML = proposes.length ? `<label class="cdr-rc-regle"><input type="checkbox" data-lot-relier/><span>${proposes.length === 1 ? `Un virement du même montant à ${f4} est déjà sur les relevés (${dates}) : le relier à la plus ancienne facture.` : `${proposes.length} virements du même montant à ${f4} sont déjà sur les relevés (${dates}) : les relier aux ${proposes.length} plus anciennes factures.`} <span class="muted">Leur TVA comptera alors dans la période de ces virements.</span></span></label>` : "";
    const cr = box.querySelector("[data-lot-relier]"); if (cr) cr.onchange = () => { st.relier = cr.checked; maj(); };
  };
  const manque = () => (fournisseur().length < 2 ? "Indiquez le fournisseur." : !cat() ? "Choisissez la catégorie." : st.mode === "taux" && st.taux === "" ? "Choisissez le taux de TVA." : "");
  const maj = () => {
    neuve.hidden = sel.value !== "__nouvelle";
    majRelier();
    const o = opts(), plan = txLotPlan(lot, st.relier, o.fournisseur), catC = state.categories.find((x) => x.name === o.cat), nat = catC ? catNature(catC) : "charge";
    let ht = 0, tva = 0, dus = 0, nDus = 0;
    plan.forEach((l) => { const ttc = l.op ? Math.abs(l.op.montant) : l.x.ttc, t = st.mode === "taux" && st.taux === "" ? 0 : txLotTvaDe(l.x, ttc, o), h = htEtTaux(ttc, t); ht += cents(h.amount); tva += cents(t); if (!l.op) { dus += cents(ttc); nDus++; } });
    $("[data-lot-liste]").innerHTML = plan.map((l) => `<div class="cdr-rc-l"><span class="cdr-date">${esc(fmtDate(l.x.date))}</span><span class="cdr-rc-cat">${esc(l.x.numero || l.x.f.nom || "Facture")} · ${l.op ? `réglée le ${esc(fmtDate(l.op.date))}` : "à payer"}</span><span class="cdr-mt">${euros(l.x.ttc)}</span></div>`).join("");
    const nPay = plan.length - nDus, m = manque();
    $("[data-lot-res]").textContent = m || `${nat === "bilan" ? "Hors résultat" : (nat === "produit" ? "Produits" : "Charges") + an} : ${euros(ht / 100)} HT${tva ? " · TVA récupérable " + euros(tva / 100) : ""}${nPay ? ` · ${nPay} réglée${nPay > 1 ? "s" : ""} par le relevé` : ""}${nDus ? ` · ${nDus} à payer : ${euros(dus / 100)}` : ""}.`;
    ok.disabled = !!m;
  };
  sel.onchange = () => { maj(); if (sel.value === "__nouvelle") nom.focus(); };
  nom.oninput = maj; inFour.oninput = maj;
  if (selTaux) selTaux.onchange = () => { st.taux = selTaux.value; maj(); };
  const ct = $("[data-lot-tva]"); if (ct) ct.onchange = () => { st.tva = ct.checked; maj(); };
  document.querySelectorAll("[data-modal-close], [data-lot-annuler]").forEach((b) => (b.onclick = closeModal));
  ok.onclick = () => {
    if (manque()) return;
    const o = opts();
    if (!state.categories.some((x) => x.name === o.cat)) ensureCategory(o.cat, "charge");
    o.soc = rapSociete() || (state.companies[0] ? state.companies[0].id : null);
    // Le lot tel qu'il est maintenant : une facture comptabilisée ailleurs entre-temps n'y est plus.
    const R = rapCalcul(), libres = new Set(txFacturesSansTransaction().map((g) => g.fileId));
    const frais = lot.filter((x) => libres.has(x.f.fileId)).map((x) => txLotItem(x.f, R)).filter(Boolean).sort(txLotTri);
    const r = txLotComptabiliser(frais, o);
    if (!r.n) { toast("Rien n'a été comptabilisé."); return; }
    save(); closeModal(); txCompta = null; txOpen = null; render();
    toast(`${r.n} facture${r.n > 1 ? "s" : ""} comptabilisée${r.n > 1 ? "s" : ""} dans « ${o.cat} » ✓`);
  };
  maj();
}
function wireCompta(box) {
  const f = banqueFactures().find((z) => z.fileId === box.dataset.compta); if (!f) return;
  const lotB = box.querySelector("[data-cf-lot]"); if (lotB) lotB.onclick = () => ouvrirLot(txLot(f), 0, txCompta && txCompta.fileId === f.fileId ? txCompta.o.cat : "");
  const tout = () => { box.innerHTML = txComptaHtml(f); wireCompta(box); };
  const ok = () => { const b = box.querySelector("[data-cf-ok]"); if (b) b.onclick = () => {
    const x = txComptaCtx(f), inv = txComptabiliser(f); if (!inv) return;
    txCompta = null; if (!txFacturesSansTransaction().some((z) => z.fileId === f.fileId)) txOpen = null;   // un fichier de plusieurs achats reste ouvert sur le suivant
    render(); toast(x.op ? "Facture reliée à la transaction et comptabilisée ✓" : inv.amort ? `Immobilisation enregistrée, amortie sur ${ansLabel(inv.amort.years)} ✓` : "Écriture créée ✓");
  }; };
  const dyn = () => { const x = txComptaCtx(f), d = box.querySelector("[data-cf-dyn]"), h = box.querySelector("[data-cf-ht]"), st = box.querySelector('[data-cf="start"]');
    if (h) h.textContent = euros(x.h.amount); if (st && txCompta.o.start == null && !x.start) st.value = x.date || ""; if (d) { d.innerHTML = txComptaDyn(x); ok(); } };
  box.querySelectorAll("[data-cf]").forEach((el) => {
    const k = el.dataset.cf, h = () => { txComptaCtx(f); txCompta.o[k] = el.value; if (k === "mode" || k === "cat") tout(); else dyn(); };
    el.addEventListener(el.tagName === "SELECT" ? "change" : "input", h);
  });
  box.querySelectorAll("[data-cf-immo]").forEach((b) => b.onclick = () => { txComptaCtx(f); txCompta.o.immo = b.dataset.cfImmo === "1"; tout(); });
  box.querySelectorAll("[data-cf-tva]").forEach((b) => b.onclick = () => { txComptaCtx(f); txCompta.o.tva = b.dataset.cfTva; tout(); });
  box.querySelectorAll("[data-cf-unite]").forEach((b) => b.onclick = () => { txCompta = { fileId: f.fileId, unite: b.dataset.cfUnite, o: {} }; tout(); });
  ok();
}
// ---- Prélèvements justifiés par un échéancier ----
// Un échéancier (énergie, abonnement, contrat) annonce les dates et montants des prélèvements à venir : il en est
// le justificatif. L'app lit le PDF depuis son lien Drive, retient chaque ligne « date, montants… » dont le dernier
// montant (TTC) est exactement la somme des autres (HT puis TVA, éventuellement à plusieurs taux), et retrouve sur
// les relevés le prélèvement du même créancier, du même TTC, quelques jours autour de la date annoncée. Chaque
// prélèvement retrouvé dans l'exercice prend le HT et la TVA de sa ligne ; son TTC reste celui du relevé.
const MOIS_FR = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12 };
function echeancierLignes(texte) {
  const t = String(texte || "").replace(/[  ]/g, " ").replace(/\s+/g, " ");
  const sansAccent = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const reDate = /\b(\d{1,2})(?:er)?\s+(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)\s+(20\d{2})\b|\b(\d{2})\/(\d{2})\/(20\d{2})\b/gi;
  const reMt = /^\s*(\d{1,3}(?:[ .]\d{3})*,\d{2})\s*(?:€|EUR)?/;
  const dates = []; let m;
  while ((m = reDate.exec(t))) {
    const j = +(m[1] || m[4]), mo = m[2] ? MOIS_FR[sansAccent(m[2])] : +m[5], a = m[3] || m[6];
    if (j >= 1 && j <= 31 && mo >= 1 && mo <= 12) dates.push({ i: m.index, fin: reDate.lastIndex, d: `${a}-${String(mo).padStart(2, "0")}-${String(j).padStart(2, "0")}` });
  }
  const out = [];
  dates.forEach((x, k) => {
    let reste = t.slice(x.fin, k + 1 < dates.length ? dates[k + 1].i : undefined), a;
    const mts = [];
    while (mts.length < 6 && (a = reMt.exec(reste))) { mts.push(Math.round(parseFloat(a[1].replace(/[ .]/g, "").replace(",", ".")) * 100)); reste = reste.slice(a[0].length); }
    if (mts.length < 3) return;
    const ttc = mts[mts.length - 1], parts = mts.slice(0, -1);
    if (!(ttc > 0) || parts.reduce((s, c) => s + c, 0) !== ttc) return;
    out.push({ date: x.d, ht: parts[0] / 100, tva: (ttc - parts[0]) / 100, ttc: ttc / 100 });
  });
  return out;
}
const echeancierNumero = (texte) => { const m = /[ée]ch[ée]ancier\s*n\s*[°o]\s*:?\s*([A-Z0-9][A-Z0-9-]{3,})/i.exec(String(texte || "").replace(/\s+/g, " ")); return m ? m[1] : ""; };
// Créancier d'un prélèvement : son identifiant SEPA (« ID: FRxx… »), à défaut le libellé de l'opération.
function prelevCle(op) { const m = /\bID:\s*([A-Z]{2}\d{2}[A-Z0-9]{3,})/.exec(String(op.detail || "") + " " + String(op.nature || "")); return m ? "id:" + m[1] : "nom:" + normName(bankOpLabel(op)); }
const estPrelevement = (op) => op.montant < 0 && /PRELEVEMENT|PRLV/i.test(String(op.nature || ""));
// Chaque ligne d'échéancier et son prélèvement : etat « ok » (à justifier), « absent » (pas sur les relevés),
// « exercice » (autre exercice), « autre » (déjà justifié par un autre document : on n'y touche pas).
function echeancierPlan(lignes, op0) {
  const cle = prelevCle(op0), an = String(txExercice()), pris = new Set();
  const ops = banqueOps().filter((o) => o.montant < 0 && prelevCle(o) === cle && txStateOf(o) !== "ignoree");
  return lignes.slice().sort((a, b) => a.date.localeCompare(b.date)).map((l) => {
    const c = Math.round(l.ttc * 100);
    const cands = ops.filter((o) => !pris.has(o.id) && Math.round(Math.abs(o.montant) * 100) === c).map((o) => ({ o, j: (new Date(o.date) - new Date(l.date)) / 86400000 }))
      .filter((x) => x.j >= -5 && x.j <= 12).sort((a, b) => Math.abs(a.j) - Math.abs(b.j));
    const op = cands.length ? cands[0].o : null; if (op) pris.add(op.id);
    const inv = op ? invoiceOfOp(op.id) : null, autre = !!(inv && (inv.bankFactureId || (inv.receiptUrl && driveIdOf(inv.receiptUrl) !== l.fichier.id)));
    return { l, op, etat: !op ? "absent" : String(op.date).slice(0, 4) !== an ? "exercice" : autre ? "autre" : "ok" };
  });
}
function echeancierAppliquer(plan, cat) {
  let n = 0;
  plan.filter((x) => x.etat === "ok").forEach((x) => {
    const inv = txImportOp(x.op); if (!inv || inv.bankFactureId) return;
    const h = htEtTaux(Math.abs(x.op.montant), x.l.tva);
    inv.amount = h.amount; inv.vatRate = h.vatRate; inv.receiptUrl = x.l.fichier.url; inv.receiptFileId = x.l.fichier.id; inv.noReceipt = false;
    if (cat) inv.categoryName = cat;
    n++;
  });
  return n;
}
// Lecture d'un échéancier du Drive : { id, url, numero, lignes } ou { id, erreur, refus }.
async function echeancierLire(id) {
  const url = "https://drive.google.com/file/d/" + id + "/view";
  try {
    if (!(window.DriveSync && DriveSync.readForPreview && DriveSync.isConnected())) throw new Error("Drive non connecté.");
    const texte = await justifReadPdf(await DriveSync.readForPreview(id));
    return { id, url, numero: echeancierNumero(texte), lignes: echeancierLignes(texte) };
  } catch (e) {
    const st = e && e.status, lit = !!(window.DriveSync && DriveSync.canReadDrive && DriveSync.canReadDrive());
    return { id, url, erreur: (st === 404 || st === 403) && !lit ? "L'app n'a pas encore l'accord pour lire ce fichier du Drive." : (st === 404 ? "Fichier introuvable sur le Drive." : "Lecture impossible : " + ((e && e.message) || e)), refus: (st === 404 || st === 403) && !lit };
  }
}
function ouvrirEcheancier(op0) {
  const cle = prelevCle(op0), tiers = bankCounterparty(op0) || bankOpLabel(op0).replace(/^Prélèvement\s+/, "");
  const memes = banqueOps().filter((o) => o.montant < 0 && prelevCle(o) === cle);
  // Échéanciers déjà joints à un prélèvement du même créancier : proposés d'office.
  const liens0 = [...new Set(memes.map((o) => invoiceOfOp(o.id)).filter((v) => v && v.receiptUrl && driveIdOf(v.receiptUrl)).map((v) => "https://drive.google.com/file/d/" + driveIdOf(v.receiptUrl) + "/view"))];
  const cats = {}; memes.forEach((o) => { const v = invoiceOfOp(o.id); if (v && v.categoryName) cats[v.categoryName] = (cats[v.categoryName] || 0) + 1; });
  const catDef = Object.keys(cats).sort((a, b) => cats[b] - cats[a])[0] || bankRuleFor(op0).categoryName || "";
  const st = { fichiers: [], plan: [], lecture: false };
  showModal(`<div class="modal-head"><strong class="grow">Échéancier de ${esc(tiers)}</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <div class="muted" style="font-size:13px;margin-bottom:10px">Un échéancier justifie chacun des prélèvements qu'il annonce. Collez le lien Drive de chaque échéancier, un par ligne : l'app le lit, retrouve ses prélèvements sur les relevés et reprend le montant HT et la TVA de chaque échéance. Le montant prélevé ne change pas.</div>
    <label class="field"><span>Liens des échéanciers</span><textarea data-ech-liens rows="3" placeholder="https://drive.google.com/file/d/…" style="resize:vertical">${esc(liens0.join("\n"))}</textarea></label>
    <div class="inline" style="gap:8px;margin-bottom:10px"><button class="btn secondary small" data-ech-lire>Lire</button><span class="muted" style="font-size:12px" data-ech-etat></span></div>
    <div data-ech-res></div>
    <label class="field" data-ech-catbox hidden><span>Catégorie</span><select data-ech-cat><option value="">— Choisir —</option>${categoryOptions(state.categories.some((c) => c.name === catDef) ? catDef : "")}</select></label>
    <div class="cdr-rc-res" data-ech-total></div>
    <div class="inline" style="justify-content:flex-end;margin-top:12px;gap:8px"><button class="btn secondary" data-ech-annuler>Annuler</button><button class="btn" data-ech-ok disabled>Justifier</button></div>`);
  const $ = (s) => document.querySelector(s), ok = $("[data-ech-ok]"), sel = $("[data-ech-cat]"), cents = (x) => Math.round(x * 100);
  const ETATS = { absent: "pas sur les relevés", exercice: "autre exercice", autre: "déjà justifié par un autre document" };
  const peindre = () => {
    const errs = st.fichiers.filter((f) => f.erreur), vides = st.fichiers.filter((f) => !f.erreur && !f.lignes.length), oks = st.plan.filter((x) => x.etat === "ok");
    $("[data-ech-res]").innerHTML = errs.map((f) => `<div class="compta-lot"><span>${esc(f.erreur)}</span>${f.refus ? `<button class="btn secondary small" data-ech-autoriser>Autoriser la lecture du Drive</button>` : ""}</div>`).join("")
      + vides.map(() => `<div class="compta-lot"><span>Aucune échéance lisible dans ce document : ce n'est peut-être pas un échéancier, ou ses montants ne sont pas présentés en lignes « date, HT, TVA, TTC ».</span></div>`).join("")
      + (st.plan.length ? `<div class="cdr-rc-liste" style="max-height:260px">${st.plan.map((x) => `<div class="cdr-rc-l"><span class="cdr-date">${esc(fmtDate(x.l.date))}</span><span class="cdr-rc-cat">${x.etat === "ok" ? `prélevé le ${esc(fmtDate(x.op.date))} · HT ${euros(x.l.ht)} · TVA ${euros(x.l.tva)}` : `<span class="muted">${ETATS[x.etat]}</span>`}</span><span class="cdr-mt">${euros(x.l.ttc)}</span></div>`).join("")}</div>` : "");
    const au = $("[data-ech-autoriser]"); if (au) au.onclick = () => { closeModal(); apercuAutoriser(); };
    $("[data-ech-catbox]").hidden = !oks.length;
    let ht = 0, tva = 0; oks.forEach((x) => { const h = htEtTaux(Math.abs(x.op.montant), x.l.tva); ht += cents(h.amount); tva += cents(x.l.tva); });
    const c = sel.value;
    $("[data-ech-total]").textContent = !st.fichiers.length ? "" : !oks.length ? (st.plan.length ? "Aucun prélèvement de l'exercice à justifier avec ces échéanciers." : "") : !c ? "Choisissez la catégorie." : `${oks.length} prélèvement${oks.length > 1 ? "s" : ""} justifié${oks.length > 1 ? "s" : ""} : ${euros(ht / 100)} HT · TVA récupérable ${euros(tva / 100)}.`;
    ok.textContent = oks.length ? `Justifier ${oks.length} prélèvement${oks.length > 1 ? "s" : ""}` : "Justifier";
    ok.disabled = !oks.length || !c || st.lecture;
  };
  const lire = async () => {
    const ids = [...new Set(String($("[data-ech-liens]").value || "").split(/[\s,;]+/).map((u) => driveIdOf(u) || (/^[A-Za-z0-9_-]{25,}$/.test(u) ? u : "")).filter(Boolean))];
    if (!ids.length) { $("[data-ech-etat]").textContent = "Collez au moins un lien du Drive."; return; }
    const seq = (st.seq = (st.seq || 0) + 1);
    st.lecture = true; $("[data-ech-etat]").textContent = "Lecture…"; peindre();
    const fichiers = await Promise.all(ids.map(echeancierLire));
    if (seq !== st.seq || ok !== document.querySelector("[data-ech-ok]")) return;   // relue entre-temps, ou fenêtre fermée : seule la dernière lecture compte
    st.fichiers = fichiers;
    const lignes = []; st.fichiers.forEach((f) => (f.lignes || []).forEach((l) => lignes.push(Object.assign({ fichier: f }, l))));
    st.plan = echeancierPlan(lignes, op0); st.lecture = false;
    const lus = st.fichiers.filter((f) => !f.erreur);
    $("[data-ech-etat]").textContent = lus.length ? lus.map((f) => `${f.numero ? "n° " + f.numero : "échéancier"} : ${f.lignes.length} échéance${f.lignes.length > 1 ? "s" : ""}`).join(" · ") : "";
    peindre();
  };
  $("[data-ech-lire]").onclick = lire;
  sel.onchange = peindre;
  document.querySelectorAll("[data-modal-close], [data-ech-annuler]").forEach((b) => (b.onclick = closeModal));
  ok.onclick = () => {
    const c = sel.value; if (!c || st.lecture) return;
    st.plan = echeancierPlan(st.plan.map((x) => x.l), op0);   // l'état du moment : rien n'a pu changer, mais on ne suppose rien
    const n = echeancierAppliquer(st.plan, c);
    if (!n) { toast("Rien n'a été justifié."); return; }
    save(); closeModal(); render();
    toast(`${n} prélèvement${n > 1 ? "s" : ""} justifié${n > 1 ? "s" : ""} par l'échéancier ✓`);
  };
  peindre();
  if (liens0.length) lire();
}
// ---- Corrections de classement reçues (lien ou code) ----
// Un lot de corrections préparé pour l'utilisateur arrive par un lien « …#corrections=CODE », ou par le code seul,
// à coller dans « Compte de résultat → Corrections… ». Rien n'est modifié avant « Appliquer » : la fenêtre montre
// chaque opération, sa catégorie actuelle et la nouvelle. Le code ne peut que : créer une catégorie (nom, nature),
// classer une opération des relevés (importée au besoin), retenir une règle pour les opérations à venir, réunir une
// saisie et l'opération du relevé qu'elle double, de même montant (à quelques centimes près : le relevé fait foi), retirer
// l'écriture d'une opération qui n'est plus sur le relevé de son compte, comptabiliser une facture d'achat du Drive pas encore
// comptabilisée (date, TTC et TVA lus sur la facture), réglée par le débit du relevé cité s'il a ce montant et aucun autre
// justificatif, ou payée par l'associé (compte courant) à la date dite, sinon à payer ; réunir deux saisies hors relevé
// du même achat ; fixer la TVA d'une écriture justifiée, le TTC restant le même. Les opérations gardent leur montant,
// rien n'est supprimé hors des doublons, rien n'est envoyé. Une opération ou une facture introuvable, ignorée ou vers une
// catégorie inconnue reste de côté.
// Format (JSON en base64url) : { v: 1, t: titre, k: [catégories citées], c: [[nom, nature]], o: [[opId ou écriture hors relevé, k]],
// r: [[motif, k, sens, taux de TVA des opérations à venir (facultatif)]], f: [[écriture, opId, 1 si sa pièce est un autre document du même paiement]],
// a: [[fileId, k, date de la charge, TTC, TVA, numéro, fournisseur, objet, opId du règlement ou "associe", date du paiement par l'associé]],
// d: [[écriture retirée, écriture gardée]], ct: [[catégorie, 1 si TVA récupérable, 0 sinon]],
// x: [[écriture d'une opération qui n'est plus sur le relevé de son compte couvrant sa date]] (lecture antérieure : retirée),
// tv: [[opId ou écriture, TVA, 1 (sur instruction, sans justificatif) ou fileId Drive de la pièce à joindre (facultatif)]],
// cc: [["solde" | "apport" | "remboursement", date, montant, libellé]] (compte courant de l'associé, société des relevés),
// im: [[opId ou écriture, durée en années, date de mise en service (facultatif), intitulé (facultatif)]] (achat immobilisé :
// hors résultat, amorti sur sa base HT, après la TVA du même lot) }.
let correctionsEnAttente = null;
function correctionsDecoder(texte) {
  const t = String(texte || "").trim(), m = /corrections=([A-Za-z0-9_-]+)/.exec(t), code = m ? m[1] : (/^[A-Za-z0-9_-]{20,}$/.test(t) ? t : "");
  if (!code || code.length > 400000) return null;
  try {
    const b64 = code.replace(/-/g, "+").replace(/_/g, "/"), bin = atob(b64 + "===".slice((b64.length + 3) % 4));
    const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
    if (!j || j.v !== 1) return null;
    const str = (x, n) => typeof x === "string" && !!x.trim() && x.length <= n, liste = (x) => (Array.isArray(x) ? x.filter(Array.isArray) : []);
    const k = Array.isArray(j.k) ? j.k.map((c) => (str(c, 80) ? c.trim() : "")) : [];
    return {
      titre: str(j.t, 120) ? j.t.trim() : "Corrections de classement",
      cats: liste(j.c).filter((c) => str(c[0], 80) && ["charge", "produit", "bilan"].indexOf(c[1]) > -1).map((c) => ({ name: c[0].trim(), nature: c[1] })),
      ops: liste(j.o).filter((o) => str(o[0], 120) && k[o[1]]).map((o) => ({ id: o[0], cat: k[o[1]] })),
      regles: liste(j.r).filter((r) => str(r[0], 60) && r[0].trim().length >= 3 && !motifInutilisable(r[0].toUpperCase().trim()) && k[r[1]] && (r[2] === "debit" || r[2] === "credit"))
        .map((r) => ({ motif: r[0].toUpperCase().trim(), cat: k[r[1]], sens: r[2], taux: Number.isFinite(r[3]) && r[3] >= 0 && r[3] <= 20 ? r[3] : null })),
      fusions: liste(j.f).filter((f) => str(f[0], 60) && str(f[1], 120)).map((f) => ({ ecr: f[0], op: f[1], autrePiece: f[2] === 1 })),
      achats: liste(j.a).filter((a) => str(a[0], 80) && k[a[1]] && jourOk(a[2]) && Number.isFinite(a[3]) && a[3] > 0 && Number.isFinite(a[4]) && a[4] >= 0 && a[4] < a[3] && str(a[6], 80))
        .map((a) => ({ fileId: a[0].trim(), cat: k[a[1]], date: a[2], ttc: Math.round(a[3] * 100) / 100, tva: Math.round(a[4] * 100) / 100, numero: str(a[5], 40) ? a[5].trim() : "",
          fournisseur: a[6].trim().replace(/\s+/g, " "), objet: str(a[7], 120) ? a[7].trim() : "", op: a[8] !== "associe" && str(a[8], 120) ? a[8] : "",
          associe: a[8] === "associe", payeLe: a[8] === "associe" && jourOk(a[9]) ? a[9] : "" })),
      doublons: liste(j.d).filter((x) => str(x[0], 60) && str(x[1], 60) && x[0] !== x[1]).map((x) => ({ retirer: x[0], garder: x[1] })),
      retraits: liste(j.x).filter((x) => str(x[0], 60)).map((x) => ({ ecr: x[0] })),
      tvaCats: liste(j.ct).filter((x) => str(x[0], 80) && (x[1] === 0 || x[1] === 1)).map((x) => ({ cat: x[0].trim(), recup: x[1] === 1 })),
      tvas: liste(j.tv).filter((x) => str(x[0], 120) && Number.isFinite(x[1]) && x[1] >= 0).map((x) => ({ id: x[0], tva: Math.round(x[1] * 100) / 100,
        instruction: x[2] === 1, piece: typeof x[2] === "string" && /^[A-Za-z0-9_-]{20,80}$/.test(x[2]) ? x[2] : "" })),
      ccas: liste(j.cc).filter((x) => ["solde", "apport", "remboursement"].indexOf(x[0]) > -1 && jourOk(x[1]) && Number.isFinite(x[2]) && (x[0] === "solde" || x[2] > 0) && Math.abs(x[2]) < 1e8)
        .map((x) => ({ kind: x[0], date: x[1], amount: Math.round(x[2] * 100) / 100, notes: str(x[3], 120) ? x[3].trim() : "" })),
      immos: liste(j.im).filter((x) => str(x[0], 120) && Number.isFinite(x[1]) && x[1] > 0 && x[1] <= 50 && (x[2] == null || x[2] === "" || jourOk(x[2])))
        .map((x) => ({ id: x[0], years: x[1], start: jourOk(x[2]) ? x[2] : "", titre: str(x[3], 120) ? x[3].trim() : "" })),
    };
  } catch (e) { return null; }
}
function correctionsPlan(c) {
  const R = rapCalcul(), O = (R && R.O) || {}, cents = (x) => Math.round(x * 100);
  const existe = (n) => state.categories.some((x) => x.name === n) || c.cats.some((x) => x.name === n);
  // Une écriture saisie hors relevé (payée par l'associé, par exemple) peut aussi être citée, par son identifiant.
  const ops = c.ops.map((x) => {
    const op = O[x.id] || null, ecr = op ? null : state.invoices.find((v) => v.id === x.id && !v.bankOpId) || null, inv = op ? invoiceOfOp(op.id) : ecr;
    const etat = !op && !ecr ? "absente" : !existe(x.cat) ? "categorie" : op && txStateOf(op) === "ignoree" ? "ignoree" : inv && inv.categoryName === x.cat ? "deja" : "ok";
    const date = op ? op.date : ecr ? ecr.paymentDate || ecr.startDate : "", libelle = op ? bankOpLabel(op) : ecr ? ecr.title || "Écriture" : "", montant = op ? op.montant : ecr ? (ecr.direction === "recette" ? 1 : -1) * invTTC(ecr) : 0;
    return { x, op, ecr, inv, de: inv ? inv.categoryName || "" : null, etat, date, libelle, montant };
  });
  // Une saisie sans pièce, ou dont la pièce est une autre copie du justificatif de l'opération (même fichier, même
  // montant), peut doubler une opération justifiée : rien à reprendre, la saisie disparaît. Une pièce différente l'arrête.
  const doc = (v) => { const id = v.bankFactureId || driveIdOf(v.receiptUrl) || v.receiptFileId; return id ? banqueFactures().find((x) => x.fileId === id) || null : null; };
  const memePiece = (a, b) => { if (a.receiptUrl === b.receiptUrl) return true; const x = doc(a), y = doc(b); return !!(x && y && x.nom === y.nom && x.montant != null && cents(x.montant) === cents(y.montant)); };
  // Le lot peut nommer un doublon dont la pièce est un autre document du même paiement (l'avis d'échéance d'un loyer
  // dont la quittance justifie déjà le prélèvement) : la saisie disparaît, sa pièce reste sur le Drive, écartée.
  const fus = c.fusions.map((f) => {
    const a = state.invoices.find((v) => v.id === f.ecr) || null, op = O[f.op] || null, b = op ? invoiceOfOp(op.id) : null;
    const autre = !!(a && b && b.receiptUrl && a.receiptUrl && !memePiece(a, b));
    // Montant : au centime, ou à quelques centimes près (cdrProche : 15 centimes ou 1 %) ; l'opération garde le sien.
    const ta = a ? cents(invTTC(a)) : 0, to = op ? cents(Math.abs(op.montant)) : 0;
    const etat = !a ? (b ? "deja" : "absente") : !op ? "absente" : a.bankOpId || a.direction !== "depense" || (b && b.direction === "recette") ? "absente"
      : ta !== to && !cdrProche(ta, to) ? "montant" : autre && !f.autrePiece ? "justifiee" : "ok";
    // La pièce de la saisie (autre document, ou autre exemplaire du même) ne justifie plus rien : elle quitte la liste des documents à traiter.
    const da = a && a.receiptUrl ? doc(a) : null, db = b && b.receiptUrl ? doc(b) : null;
    return { a, op, etat, ecart: etat === "ok" && ta !== to ? (ta - to) / 100 : 0, ecarter: etat === "ok" && da && b && b.receiptUrl && (!db || db.fileId !== da.fileId) ? da.fileId : "" };
  });
  // Écriture d'une opération lue dans une version antérieure d'un relevé, qui n'y est plus : le relevé actuel du même
  // compte, qui couvre sa date, compte déjà ce paiement (autrement découpé, ou à une autre date). Elle est retirée.
  const idsOps = new Set(banqueOps().map((o) => o.id));
  const retraits = (c.retraits || []).map((x) => {
    const v = state.invoices.find((y) => y.id === x.ecr) || null, j = v ? String(v.startDate || "").slice(0, 10) : "";
    const rel = v && v.bankOpId ? banqueReleves().find((r) => r.compte && r.compte === v.bankCompte && r.du && r.au && r.du <= j && j <= r.au) || null : null;
    const etat = !v ? "deja" : !v.bankOpId ? "incompatible" : idsOps.has(v.bankOpId) ? "presente" : !rel ? "hors" : "ok";
    return { x, v, rel, etat };
  });
  // Facture d'achat du Drive : réglée par le débit cité s'il a son montant, n'est pas ignoré et n'a aucun autre
  // justificatif ; sinon à payer, que le virement réglera à l'import du relevé. Déjà comptabilisée : rien à faire.
  const pris = new Set(), asso = typeof rapAssocie === "function" ? rapAssocie() : null;
  const achats = (c.achats || []).map((x) => {
    const f = banqueFactures().find((g) => g.fileId === x.fileId) || null, o = x.op ? O[x.op] || null : null, io = o ? invoiceOfOp(o.id) : null;
    const deja = state.invoices.some((v) => v.bankFactureId === x.fileId || (v.bankFactureIds || []).indexOf(x.fileId) > -1);
    const opOk = !!(o && !pris.has(o.id) && o.montant < 0 && cents(-o.montant) === cents(x.ttc) && txStateOf(o) !== "ignoree" && !(io && (io.bankFactureId || io.receiptUrl || (io.bankFactureIds || []).length)));
    const etat = deja ? "deja" : !f ? "absente" : !existe(x.cat) ? "categorie" : x.associe && !asso ? "associe" : "ok";
    if (etat === "ok" && opOk) pris.add(o.id);
    return { x, f, op: etat === "ok" && opOk ? o : null, opRefuse: etat === "ok" && !!x.op && !opOk, asso: etat === "ok" && x.associe ? asso : null, etat };
  });
  // Deux saisies hors relevé du même achat (deux documents d'un même paiement) : même sens, même mode de paiement, même
  // TTC au centime, à une semaine au plus. La première disparaît, sa pièce rejoint la seconde.
  const dbs = (c.doublons || []).map((x) => {
    const a = state.invoices.find((v) => v.id === x.retirer) || null, g = state.invoices.find((v) => v.id === x.garder) || null;
    const jours = a && g ? Math.abs((parseDate(a.startDate) - parseDate(g.startDate)) / 86400000) : NaN;
    const etat = !a ? (g ? "deja" : "absente") : !g ? "absente"
      : a.bankOpId || g.bankOpId || a.direction !== g.direction || (a.payMode || "") !== (g.payMode || "") || (a.associateId || "") !== (g.associateId || "") ? "incompatible"
      : cents(invTTC(a)) !== cents(invTTC(g)) ? "montant" : !(jours <= 7) ? "dates" : "ok";
    return { a, g, etat };
  });
  // Case « TVA récupérable » d'une catégorie (existante ou créée par le lot), réglée expressément.
  const tcats = (c.tvaCats || []).map((x) => {
    const k = state.categories.find((y) => y.name === x.cat) || null, avant = k ? tvaRecuperable(k.name) : tvaRecupDefaut(x.cat);
    const etat = !existe(x.cat) ? "categorie" : k && k.tvaRecup === x.recup ? "deja" : "ok";
    return { x, avant, etat };
  });
  const recupApres = (cat) => { const t = tcats.find((y) => y.etat === "ok" && y.x.cat === cat); return t ? t.x.recup : tvaRecuperable(cat); };
  // TVA d'une écriture justifiée (opération des relevés ou saisie) : le TTC ne change pas, seule la part de TVA. Une TVA
  // sur une écriture dont la catégorie (après le lot) ne la récupère pas ne serait pas déduite : elle reste de côté.
  // Sans justificatif, une TVA n'est fixée que sur instruction expresse (x.instruction) ou avec la pièce que le lot joint
  // (x.piece : un échéancier, par exemple) ; retirer la TVA (0) n'en demande pas. Une opération que le même lot importe
  // (ops) reçoit aussi sa TVA : son TTC est le montant du relevé.
  const tvas = (c.tvas || []).map((x) => {
    const op = O[x.id] || null, v = op ? invoiceOfOp(op.id) : state.invoices.find((y) => y.id === x.id && !y.bankOpId) || null;
    const imp = !v && op && op.montant < 0 ? ops.find((y) => y.etat === "ok" && y.op === op && !y.inv) || null : null;
    const ttc = v ? Math.round(invTTC(v) * 100) / 100 : imp ? Math.round(-op.montant * 100) / 100 : 0, avant = v ? Math.round((ttc - (v.amount || 0)) * 100) / 100 : 0;
    const re = v ? ops.find((y) => y.etat === "ok" && y.inv === v) : imp, cat = re ? re.x.cat : v ? v.categoryName : "";
    const justifiee = (w) => !!(w && (w.receiptUrl || w.bankFactureId || (w.bankFactureIds || []).length));
    const etat = !v && !imp ? "absente" : v && v.direction !== "depense" ? "incompatible" : !(x.tva === 0 || justifiee(v) || x.instruction || x.piece) ? "incompatible" : !(x.tva < ttc) ? "montant"
      : v && cents(avant) === cents(x.tva) && (!x.piece || justifiee(v)) ? "deja" : x.tva > 0 && cat && !recupApres(cat) ? "nonrecup" : "ok";
    return { x, v, op, imp: !!imp, ttc, avant, etat, date: op ? op.date : v ? v.paymentDate || v.startDate : "", libelle: v ? v.title || (op ? bankOpLabel(op) : "Écriture") : op ? bankOpLabel(op) : "" };
  });
  const cats = c.cats.filter((x) => !state.categories.some((y) => y.name === x.name));
  const regles = c.regles.filter((r) => !state.bankRules.some((y) => String(y.motif).toUpperCase() === r.motif && y.categoryName === r.cat && (!y.sens || y.sens === r.sens)
    && (r.taux == null || cents(Number(y.vatRate) || 0) === cents(r.taux))));
  // Compte courant de l'associé : un solde constaté (même date et montant : déjà là), un apport ou un remboursement (déjà
  // là s'il est saisi ou lu sur le relevé, même sens et même montant, à une semaine près).
  const socCca = typeof rapSociete === "function" ? rapSociete() || null : null;
  const ccas = (c.ccas || []).map((x) => {
    const t = parseDate(x.date).getTime(), mv = asso ? ccaMouvements().filter((m) => m.associateId === asso.id && m.kind === x.kind && cents(m.amount || 0) === cents(x.amount)) : [];
    const etat = !asso ? "associe" : mv.some((m) => (x.kind === "solde" ? m.date === x.date : m.date && Math.abs(parseDate(m.date).getTime() - t) <= 7 * 86400000)) ? "deja" : "ok";
    return { x, asso: etat === "ok" ? asso : null, soc: socCca, etat };
  });
  // Achat immobilisé : une dépense (écriture, ou opération que le même lot importe) sort du résultat ; seules ses dotations
  // y entrent, sur sa base HT, celle que la TVA du même lot lui laisse. Même durée, même mise en service, même intitulé : déjà là.
  const immos = (c.immos || []).map((x) => {
    const op = O[x.id] || null, v = op ? invoiceOfOp(op.id) : state.invoices.find((y) => y.id === x.id && !y.bankOpId) || null;
    const imp = !v && op && op.montant < 0 ? ops.find((y) => y.etat === "ok" && y.op === op && !y.inv) || null : null;
    const ttc = v ? Math.round(invTTC(v) * 100) / 100 : imp ? Math.round(-op.montant * 100) / 100 : 0;
    const tv = tvas.find((y) => y.etat === "ok" && (v ? y.v === v : y.op === op && y.imp));
    const base = tv ? htEtTaux(ttc, tv.x.tva).amount : v ? v.amount || 0 : ttc;
    const start = x.start || (v ? v.startDate : op ? op.date : ""), titre = x.titre || (v ? v.title || "" : op ? bankOpLabel(op) : "");
    const etat = !v && !imp ? "absente" : v && v.direction !== "depense" ? "incompatible" : !(base > 0) ? "montant"
      : v && v.amort && Number(v.amort.years) === x.years && amortStart(v) === start && (v.title || "") === titre && !tv ? "deja" : "ok";
    return { x, v, op, imp: !!imp, ttc, base, start, titre, etat, date: op ? op.date : v ? v.paymentDate || v.startDate : "" };
  });
  return { ops, fus, cats, regles, achats, dbs, tvas, tcats, ccas, immos, retraits };
}
// Mouvements du compte courant d'un lot, à appliquer (ou à simuler, pour montrer le solde qui en résulte).
const ccaDuLot = (P) => P.ccas.filter((x) => x.etat === "ok").map((x) => ({ id: uid(), date: x.x.date, associateId: x.asso.id, companyId: x.soc, kind: x.x.kind, amount: x.x.amount,
  notes: x.x.notes || (x.x.kind === "solde" ? "Solde au " + fmtDate(x.x.date) : x.x.kind === "remboursement" ? "Remboursement à l'associé" : "Apport de l'associé") }));
function correctionsAppliquer(c) {
  const P = correctionsPlan(c);
  let n = 0, f = 0, tc = 0;
  P.cats.forEach((x) => ensureCategory(x.name, x.nature));
  // Case « TVA récupérable » des catégories, avant les écritures qui en dépendent (factures comptabilisées, TVA).
  P.tcats.filter((x) => x.etat === "ok").forEach((x) => { const k = state.categories.find((y) => y.name === x.x.cat); if (k) { k.tvaRecup = x.x.recup; tc++; } });
  P.regles.forEach((r) => {
    const ex = state.bankRules.find((y) => String(y.motif).toUpperCase() === r.motif && (!y.sens || y.sens === r.sens));
    const nv = ex || { id: uid(), motif: r.motif, categoryName: r.cat, noReceipt: false, sens: r.sens, createdAt: Date.now() };
    nv.categoryName = r.cat; nv.sens = r.sens; if (r.taux != null) nv.vatRate = r.taux;
    if (!ex) state.bankRules.push(nv);
  });
  // Doublon : l'écriture de l'opération du relevé reste (sa date est celle du paiement) ; la pièce de la saisie en
  // devient le justificatif (ou s'ajoute aux siennes), et la saisie, qui la comptait une seconde fois, disparaît.
  // Le fichier reste sur le Drive.
  const piecesDe = (v) => [v.bankFactureId, v.receiptFileId, driveIdOf(v.receiptUrl || "")].concat(v.bankFactureIds || []).filter(Boolean);
  P.fus.filter((x) => x.etat === "ok").forEach((x) => {
    const b = invoiceOfOp(x.op.id) || txImportOp(x.op); if (!b || b.id === x.a.id) return;
    if (!b.receiptUrl && x.a.receiptUrl) { b.receiptUrl = x.a.receiptUrl; b.noReceipt = false; ["bankFactureId", "bankFactureIds", "bankPieceIds", "receiptFileId"].forEach((k) => { if (x.a[k]) b[k] = x.a[k]; }); }
    else { const garde = new Set(piecesDe(b)), plus = [...new Set(piecesDe(x.a))].filter((id) => !garde.has(id)); if (plus.length) b.bankFactureIds = (b.bankFactureIds || []).concat(plus); }
    ["categoryName", "contactId"].forEach((k) => { if (!b[k] && x.a[k]) b[k] = x.a[k]; });
    state.invoices = state.invoices.filter((v) => v.id !== x.a.id); f++;
    if (x.ecarter && !state.invoices.some((v) => [v.bankFactureId, v.receiptFileId, driveIdOf(v.receiptUrl)].concat(v.bankFactureIds || []).indexOf(x.ecarter) > -1)) rapDec()["hc:" + x.ecarter] = 1;
  });
  // Deux saisies du même achat : la gardée reçoit la pièce de l'autre (comme document du même paiement), l'autre disparaît.
  P.dbs.filter((x) => x.etat === "ok").forEach((x) => {
    if (!state.invoices.includes(x.a) || !state.invoices.includes(x.g)) return;
    const garde = new Set(piecesDe(x.g)), plus = [...new Set(piecesDe(x.a))].filter((id) => !garde.has(id));
    if (!x.g.receiptUrl && x.a.receiptUrl) { x.g.receiptUrl = x.a.receiptUrl; x.g.noReceipt = false; if (x.a.bankFactureId) x.g.bankFactureId = x.a.bankFactureId; }
    else if (plus.length) x.g.bankFactureIds = (x.g.bankFactureIds || []).concat(plus);
    ["categoryName", "contactId", "reference"].forEach((k) => { if (!x.g[k] && x.a[k]) x.g[k] = x.a[k]; });
    state.invoices = state.invoices.filter((v) => v.id !== x.a.id); f++;
  });
  // Opérations d'une lecture antérieure du relevé : retirées (le relevé actuel compte déjà ces paiements).
  P.retraits.filter((x) => x.etat === "ok").forEach((x) => { if (!state.invoices.includes(x.v)) return; state.invoices = state.invoices.filter((v) => v.id !== x.v.id); f++; });
  P.ops.filter((x) => x.etat === "ok" || (x.etat === "deja" && x.op)).forEach((x) => {
    if (x.ecr) { if (!state.invoices.includes(x.ecr)) return; x.ecr.categoryName = x.x.cat; n++; return; }
    const inv = invoiceOfOp(x.op.id) || (x.etat === "ok" ? txImportOp(x.op) : null); if (!inv) return;
    // Intitulé repris d'un ancien libellé de carte (montant et pays) : celui du commerçant, désormais lu.
    const lbl = bankOpLabel(x.op); if (/^Carte \d/.test(inv.title || "") && !/^Carte \d/.test(lbl)) inv.title = lbl;
    if (x.etat === "ok") { inv.categoryName = x.x.cat; n++; }
  });
  // Factures d'achat : comme « Comptabiliser ensemble », avec la TVA lue sur chacune (récupérable selon la catégorie).
  let a = 0, ap = 0;
  const achats = P.achats.filter((x) => x.etat === "ok");
  if (achats.length) {
    const R = rapCalcul(), soc = rapSociete() || (state.companies[0] ? state.companies[0].id : null);
    // Les débits d'abord : importer une opération ne doit pas régler l'une des écritures « à payer » créées ici.
    achats.filter((x) => x.op).concat(achats.filter((x) => !x.op)).forEach((x) => {
      const el = { f: x.f, p: { tva: x.x.tva, ttc: x.x.ttc, objet: x.x.objet, confiance: "haute" }, u: null, ttc: x.x.ttc, date: x.x.date, numero: x.x.numero,
        asso: x.asso ? x.asso.id : null, payeLe: x.x.payeLe };
      if (!txAchatEcrire(el, x.op, false, { fournisseur: x.x.fournisseur, cat: x.x.cat, mode: "lue", tva: true, soc }, R)) return;
      a++; if (x.op) ap++;
    });
  }
  // TVA des écritures : le TTC reste celui de l'écriture.
  let t = 0;
  const cents = (x) => Math.round(x * 100);
  P.tvas.filter((x) => x.etat === "ok").forEach((x) => {
    const v = x.v || (x.imp ? invoiceOfOp(x.op.id) : null);
    if (!v || !state.invoices.includes(v) || cents(invTTC(v)) !== cents(x.ttc)) return;
    const h = htEtTaux(x.ttc, x.x.tva); v.amount = h.amount; v.vatRate = h.vatRate; t++;
    if (x.x.piece && !v.receiptUrl && !v.bankFactureId) { v.receiptUrl = "https://drive.google.com/file/d/" + x.x.piece + "/view"; v.noReceipt = false; }
  });
  // Immobilisations : après la TVA, la base amortie est le HT final. Le montant payé ne change pas.
  let im = 0;
  P.immos.filter((x) => x.etat === "ok").forEach((x) => {
    const v = x.v || (x.imp ? invoiceOfOp(x.op.id) : null);
    if (!v || !state.invoices.includes(v) || v.direction !== "depense" || cents(invTTC(v)) !== cents(x.ttc)) return;
    v.amort = { years: x.x.years, start: x.start && x.start !== v.startDate ? x.start : "" };
    if (x.titre) v.title = x.titre;
    im++;
  });
  const cc = ccaDuLot(P); state.ccaMovements = state.ccaMovements.concat(cc);
  return { n, f, regles: P.regles.length, cats: P.cats.length, achats: a, achatsPayes: ap, tvas: t, tcats: tc, ccas: cc.length, immos: im };
}
// La case « TVA récupérable » cochée expressément sur une catégorie l'emporte sur la nature lue d'une location ou d'un
// entretien de voiture (véhicule utilitaire, ou choix de l'utilisateur).
function tvaVoitureAdmise(v, nature) {
  const k = /voiture/.test(nature || "") ? state.categories.find((c) => c.name === v.categoryName) : null;
  return !!(k && k.tvaRecup === true);
}
function ouvrirCorrections(c) {
  const P = correctionsPlan(c), ok = P.ops.filter((x) => x.etat === "ok"), fus = P.fus.filter((x) => x.etat === "ok");
  const dbs = P.dbs.filter((x) => x.etat === "ok"), tvas = P.tvas.filter((x) => x.etat === "ok"), rts = P.retraits.filter((x) => x.etat === "ok");
  const ETATS = { absente: "introuvable", categorie: "catégorie inconnue", ignoree: "opération ignorée", montant: "montants différents", justifiee: "l'opération a déjà un autre justificatif",
    incompatible: "écritures de nature différente", dates: "dates trop éloignées", associe: "aucun associé enregistré", nonrecup: "catégorie sans TVA récupérable",
    presente: "l'opération est toujours sur le relevé", hors: "aucun relevé de ce compte à cette date" };
  const tcats = P.tcats.filter((x) => x.etat === "ok");
  const restes = P.ops.filter((x) => ETATS[x.etat]).map((x) => (x.libelle ? fmtDate(x.date) + " " + x.libelle : "opération inconnue") + " : " + ETATS[x.etat])
    .concat(P.fus.filter((x) => ETATS[x.etat]).map((x) => (x.a ? x.a.title || "écriture" : "écriture inconnue") + " : " + ETATS[x.etat]))
    .concat(P.achats.filter((x) => ETATS[x.etat]).map((x) => (x.x.numero || x.x.fournisseur || "facture") + " : " + (x.etat === "absente" ? "facture introuvable sur le Drive" : ETATS[x.etat])))
    .concat(P.dbs.filter((x) => ETATS[x.etat]).map((x) => (x.a ? x.a.title || "écriture" : "écriture inconnue") + " : " + ETATS[x.etat]))
    .concat(P.retraits.filter((x) => ETATS[x.etat]).map((x) => (x.v ? fmtDate(x.v.startDate) + " " + (x.v.title || "écriture") : "écriture inconnue") + " : " + (x.etat === "incompatible" ? "pas une opération du relevé" : ETATS[x.etat])))
    .concat(P.tvas.filter((x) => ETATS[x.etat]).map((x) => (x.libelle ? fmtDate(x.date) + " " + x.libelle : "écriture inconnue") + " : " + (x.etat === "incompatible" ? "pas une dépense justifiée" : x.etat === "montant" ? "TVA supérieure au montant" : ETATS[x.etat])))
    .concat(P.tcats.filter((x) => ETATS[x.etat]).map((x) => x.x.cat + " : " + ETATS[x.etat]))
    .concat(P.ccas.filter((x) => ETATS[x.etat]).map((x) => "Compte courant, " + (CCA_KIND_LABELS[x.x.kind] || "mouvement").toLowerCase() + " du " + fmtDate(x.x.date) + " : " + ETATS[x.etat]))
    .concat(P.immos.filter((x) => ETATS[x.etat]).map((x) => (x.titre ? (x.date ? fmtDate(x.date) + " " : "") + x.titre : "écriture inconnue") + " : " + (x.etat === "incompatible" ? "pas une dépense" : x.etat === "montant" ? "montant nul" : ETATS[x.etat])));
  const achOk = P.achats.filter((x) => x.etat === "ok");
  const deja = [P.ops, P.fus, P.achats, P.dbs, P.tvas, P.tcats, P.ccas, P.immos, P.retraits].reduce((t, l) => t + l.filter((x) => x.etat === "deja").length, 0);
  // Compte courant : les mouvements du lot et le solde qui en résulte (calculé sur une copie, rien n'est enregistré).
  const ccOk = ccaDuLot(P);
  const blocCca = (() => {
    if (!ccOk.length) return "";
    const a = P.ccas.find((x) => x.etat === "ok").asso, avant = ccaBalance(a.id), garde = state.ccaMovements;
    let apres; try { state.ccaMovements = garde.concat(ccOk); apres = ccaBalance(a.id); } finally { state.ccaMovements = garde; }
    const l = ccOk.slice().sort((x, y) => x.date.localeCompare(y.date)).map((m) => `<div class="cdr-rc-l"><span class="cdr-date">${esc(fmtDate(m.date))}</span><span class="cdr-rc-cat">${esc(m.notes)} · <span class="muted">${m.kind === "solde" ? "solde constaté, tout compris à cette date : seuls les mouvements suivants s'y ajoutent" : esc(CCA_KIND_LABELS[m.kind])}</span></span><span class="cdr-mt">${m.kind === "solde" ? "= " : ""}${euros(m.kind === "remboursement" ? -m.amount : m.amount)}</span></div>`).join("");
    return `<details class="cdr-rc-ops" open><summary><strong>Compte courant de ${esc(contactName(a))}</strong> · ${ccOk.length} mouvement${ccOk.length > 1 ? "s" : ""}</summary><div class="cdr-rc-liste">${l}</div></details><div class="muted" style="font-size:13px;margin:4px 0 8px">Solde du compte courant : ${euros(avant)} → <strong>${euros(apres)}</strong>.</div>`;
  })();
  const groupes = {}; ok.forEach((x) => (groupes[x.x.cat] = groupes[x.x.cat] || []).push(x));
  const nat = (n) => ((NATURES.find((x) => x.code === n) || {}).label || n).toLowerCase();
  const ligne = (x) => `<div class="cdr-rc-l"><span class="cdr-date">${esc(fmtDate(x.date))}</span><span class="cdr-rc-cat">${esc(x.libelle)}${x.ecr ? " (hors relevé)" : ""} · <span class="muted">${x.inv ? (x.de ? "était « " + esc(x.de) + " »" : "sans catégorie") : "à importer"}</span></span><span class="cdr-mt">${euros(x.montant)}</span></div>`;
  // Factures d'achat, par catégorie : HT et TVA (récupérable selon la catégorie), réglées par le relevé ou à payer.
  const natDe = (cat) => { const k = state.categories.find((y) => y.name === cat) || c.cats.find((y) => y.name === cat); return k ? k.nature : "charge"; };
  const recupCat = (cat) => { const t = tcats.find((y) => y.x.cat === cat); return t ? t.x.recup : state.categories.some((y) => y.name === cat) ? tvaRecuperable(cat) : tvaRecupDefaut(cat); };
  const tvaAch = (x) => (natDe(x.x.cat) === "produit" || !recupCat(x.x.cat) ? 0 : x.x.tva);
  const gAch = {}; achOk.forEach((x) => (gAch[x.x.cat] = gAch[x.x.cat] || []).push(x));
  const blocAch = (k) => {
    const l = gAch[k].slice().sort((a, b) => String(a.x.date).localeCompare(String(b.x.date)) || String(a.x.numero).localeCompare(String(b.x.numero), "fr", { numeric: true }));
    const cs = (f) => l.reduce((t, x) => t + Math.round(f(x) * 100), 0) / 100, fours = [...new Set(l.map((x) => x.x.fournisseur))];
    const ttc = cs((x) => x.x.ttc), tva = cs(tvaAch), payes = l.filter((x) => x.op), assos = l.filter((x) => x.asso), dus = l.filter((x) => !x.op && !x.asso), nat0 = natDe(k);
    const res = `${nat0 === "bilan" ? "Hors résultat" : nat0 === "produit" ? "Produits" : "Charges"} : ${euros(cs((x) => htEtTaux(x.x.ttc, tvaAch(x)).amount))} HT${tva ? ` · TVA ${euros(tva)}, récupérable au paiement` : nat0 === "charge" ? " · sans TVA récupérable" : ""}${payes.length ? ` · ${payes.length} réglée${payes.length > 1 ? "s" : ""} par le relevé` : ""}${assos.length ? ` · ${assos.length} payée${assos.length > 1 ? "s" : ""} par l'associé (compte courant + ${euros(cs((x) => (x.asso ? x.x.ttc : 0)))})` : ""}${dus.length ? ` · ${dus.length} à payer : ${euros(cs((x) => (x.op || x.asso ? 0 : x.x.ttc)))}` : ""}.`;
    const etatAch = (x) => (x.op ? `réglée par le virement du ${esc(fmtDate(x.op.date))}` : x.asso ? `payée par l'associé le ${esc(fmtDate(x.x.payeLe || x.x.date))}` : x.opRefuse ? "à payer (le virement cité n'est plus libre)" : "à payer");
    return `<details class="cdr-rc-ops" open><summary><strong>${esc(k)}</strong> · ${l.length} facture${l.length > 1 ? "s" : ""} ${esc(fours.join(", "))} · ${euros(ttc)} TTC</summary><div class="cdr-rc-liste">${l.map((x) => `<div class="cdr-rc-l"><span class="cdr-date">${esc(fmtDate(x.x.date))}</span><span class="cdr-rc-cat">${esc(x.x.objet ? x.x.objet + (x.x.numero ? ` (${x.x.numero})` : "") : x.x.numero || x.f.nom || "Facture")} · <span class="muted">${etatAch(x)}</span></span><span class="cdr-mt">${euros(x.x.ttc)}</span></div>`).join("")}</div></details><div class="muted" style="font-size:13px;margin:4px 0 8px">${res}</div>`;
  };
  // Immobilisations : base HT, durée, mise en service, et les dotations exercice par exercice (toutes ensemble).
  const ims = P.immos.filter((x) => x.etat === "ok");
  const blocImmo = (() => {
    if (!ims.length) return "";
    const ans = (n) => `${String(n).replace(".", ",")} an${n > 1 ? "s" : ""}`, parAn = {};
    ims.forEach((x) => amortPlan({ direction: "depense", amount: x.base, startDate: x.start, amort: { years: x.x.years, start: x.start } })
      .forEach((p) => (parAn[p.year] = (parAn[p.year] || 0) + Math.round(p.dotation * 100))));
    const annees = Object.keys(parAn).sort(), base = ims.reduce((t, x) => t + Math.round(x.base * 100), 0) / 100;
    const l = ims.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map((x) => `<div class="cdr-rc-l"><span class="cdr-date">${esc(fmtDate(x.date))}</span><span class="cdr-rc-cat">${esc(x.titre)}${x.v && x.titre !== (x.v.title || "") ? ` <span class="muted">(était « ${esc(x.v.title || "sans intitulé")} »)</span>` : ""} · <span class="muted">${euros(x.base)} HT, amorti sur ${ans(x.x.years)} à partir du ${esc(fmtDate(x.start))}${x.imp ? " · importée" : ""}</span></span><span class="cdr-mt">${euros(-x.ttc)}</span></div>`).join("");
    const vues = annees.length > 8 ? annees.slice(0, 7) : annees;
    const dots = vues.map((y) => `${y} : ${euros(parAn[y] / 100)}`).join(" · ") + (vues.length < annees.length ? " · …" : "");
    return `<details class="cdr-rc-ops" open><summary><strong>Immobilisations</strong> · ${ims.length} paiement${ims.length > 1 ? "s" : ""} · ${euros(base)} HT</summary><div class="cdr-rc-liste">${l}</div></details><div class="muted" style="font-size:13px;margin:4px 0 8px">Hors du résultat : seules les dotations aux amortissements y entrent. Dotations ${dots}. Le montant payé ne change pas.</div>`;
  })();
  const rien = !ok.length && !fus.length && !P.cats.length && !P.regles.length && !achOk.length && !dbs.length && !rts.length && !tvas.length && !tcats.length && !ccOk.length && !ims.length;
  const tvaGain = tvas.reduce((t, x) => t + Math.round((x.x.tva - x.avant) * 100), 0) / 100;
  // Catégorie de l'écriture une fois le lot appliqué (le même lot peut la reclasser).
  const catTva = (x) => { const o = x.v ? ok.find((y) => y.inv === x.v) : ok.find((y) => y.op === x.op); return o ? o.x.cat : x.v ? x.v.categoryName || "" : ""; };
  const sourceTva = (x) => (x.x.instruction ? " · sans justificatif, sur votre instruction" : x.x.piece && !(x.v && (x.v.receiptUrl || x.v.bankFactureId)) ? " · pièce jointe" : "") + (x.imp ? " · importée" : "");
  const classe = ok.length || fus.length || dbs.length || rts.length || P.cats.length || P.regles.length || tcats.length || !(tvas.length || achOk.length || ccOk.length || ims.length);
  const quoi = (classe ? ["les catégories, les règles et les doublons ci-dessous"] : []).concat(tvas.length ? ["la TVA des écritures listées"] : [], achOk.length ? ["les factures listées, comptabilisées avec le montant et la TVA lus sur chacune"] : [], ccOk.length ? ["les mouvements du compte courant"] : [], ims.length ? ["les achats immobilisés, amortis sur leur durée"] : []);
  // Une règle par motif et catégorie à l'affichage (les débits et les crédits d'un même motif vont au même endroit).
  const reglesVues = P.regles.filter((r, i) => P.regles.findIndex((y) => y.motif === r.motif && y.cat === r.cat) === i);
  const blocTva = tvas.length ? `<details class="cdr-rc-ops"><summary><strong>TVA</strong> · ${tvas.length} écriture${tvas.length > 1 ? "s" : ""} · ${tvaGain >= 0 ? "+" : "−"}${euros(Math.abs(tvaGain))} de TVA récupérable</summary><div class="cdr-rc-liste">${tvas.map((x) => `<div class="cdr-rc-l"><span class="cdr-date">${esc(fmtDate(x.date))}</span><span class="cdr-rc-cat">${esc(x.libelle)} · <span class="muted">TVA ${euros(x.avant)} → ${euros(x.x.tva)}${catTva(x) ? " · " + esc(catTva(x)) : ""}${sourceTva(x)}</span></span><span class="cdr-mt">${euros(x.ttc)}</span></div>`).join("")}</div></details><div class="muted" style="font-size:13px;margin:4px 0 8px">Le montant TTC de chaque écriture ne change pas : seule sa part de TVA, lue sur le justificatif.</div>` : "";
  const ligneDb = (x) => `<div class="cdr-rc-l"><span class="cdr-date">${esc(fmtDate(x.a.startDate))}</span><span class="cdr-rc-cat">${esc(x.a.title || "Écriture")} : même achat que « ${esc(x.g.title || "écriture")} » du ${esc(fmtDate(x.g.startDate))}, compté une seule fois ; sa pièce rejoint cette écriture</span><span class="cdr-mt">${euros(-invTTC(x.a))}</span></div>`;
  const ligneRt = (x) => `<div class="cdr-rc-l"><span class="cdr-date">${esc(fmtDate(x.v.startDate))}</span><span class="cdr-rc-cat">${esc(x.v.title || "Écriture")} : n'est plus sur le relevé ${esc(rapBanque(x.rel.banque) || "du compte")} du ${esc(fmtDate(x.rel.du))} au ${esc(fmtDate(x.rel.au))}, qui compte déjà ce paiement (lecture antérieure du relevé) ; retirée</span><span class="cdr-mt">${euros(-invTTC(x.v))}</span></div>`;
  const ligneFus = (x) => `<div class="cdr-rc-l"><span class="cdr-date">${esc(fmtDate(x.op.date))}</span><span class="cdr-rc-cat">${esc(x.a.title || "Écriture")} du ${esc(fmtDate(x.a.startDate))} : même paiement que l'opération du relevé (${esc(bankOpLabel(x.op))}), compté une seule fois${x.ecart ? `, au montant du relevé (saisie : ${euros(invTTC(x.a))})` : ""}${x.a.payMode === "associe" ? ", hors du compte courant" : ""}${x.ecarter ? " ; sa pièce reste sur le Drive, hors de la liste à traiter" : ""}</span><span class="cdr-mt">${euros(x.op.montant)}</span></div>`;
  showModal(`<div class="modal-head"><strong class="grow">${esc(c.titre)}</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <div class="muted" style="font-size:13px;margin-bottom:10px">Rien n'est modifié avant « Appliquer ». Les opérations des relevés gardent leur montant : seulement ${quoi.length > 1 ? quoi.slice(0, -1).join(", ") + " et " + quoi[quoi.length - 1] : quoi[0]}.${ok.length ? " Touchez une catégorie pour voir ses opérations." : ""}</div>
    ${P.cats.length ? `<div class="compta-lot"><span>Nouvelle${P.cats.length > 1 ? "s" : ""} catégorie${P.cats.length > 1 ? "s" : ""} : ${P.cats.map((x) => `<strong>${esc(x.name)}</strong> (${esc(nat(x.nature))})`).join(", ")}</span></div>` : ""}
    ${tcats.map((x) => `<div class="compta-lot"><span>TVA récupérable dans <strong>${esc(x.x.cat)}</strong> : ${x.x.recup ? "oui" : "non"}${state.categories.some((y) => y.name === x.x.cat) ? ` (jusqu'ici ${x.avant ? "oui" : "non"})` : ""}</span></div>`).join("")}
    ${Object.keys(gAch).map(blocAch).join("")}
    ${blocCca}
    ${blocImmo}
    ${Object.keys(groupes).map((k) => `<details class="cdr-rc-ops"><summary><strong>${esc(k)}</strong> · ${groupes[k].length} opération${groupes[k].length > 1 ? "s" : ""} · ${euros(groupes[k].reduce((t, x) => t + Math.abs(x.montant), 0))}</summary><div class="cdr-rc-liste">${groupes[k].map(ligne).join("")}</div></details>`).join("")}
    ${blocTva}
    ${fus.length || dbs.length || rts.length ? `<details class="cdr-rc-ops" open><summary><strong>Doublons réunis</strong> · ${fus.length + dbs.length + rts.length} · ${euros((fus.reduce((t, x) => t + Math.round(invTTC(x.a) * 100), 0) + dbs.reduce((t, x) => t + Math.round(invTTC(x.a) * 100), 0) + rts.reduce((t, x) => t + Math.round(invTTC(x.v) * 100), 0)) / 100)} comptés une seule fois</summary><div class="cdr-rc-liste">${fus.map(ligneFus).join("")}${dbs.map(ligneDb).join("")}${rts.map(ligneRt).join("")}</div></details>` : ""}
    ${P.regles.length ? `<div class="muted" style="font-size:13px;margin:8px 0">Opérations à venir : ${reglesVues.map((r) => `« ${esc(r.motif)} » → ${esc(r.cat)}${r.taux != null ? ` (TVA ${String(r.taux).replace(".", ",")} %)` : ""}`).join(" · ")}.</div>` : ""}
    ${restes.length ? `<details class="cdr-rc-ops"><summary class="muted">${restes.length} laissée${restes.length > 1 ? "s" : ""} de côté</summary><div class="muted" style="font-size:12px">${restes.map(esc).join("<br>")}</div></details>` : ""}
    ${deja ? `<div class="muted" style="font-size:12px;margin-top:6px">${deja} déjà en place.</div>` : ""}
    <div class="inline" style="justify-content:flex-end;margin-top:12px;gap:8px"><button class="btn secondary" data-corr-annuler>Annuler</button><button class="btn" data-corr-ok ${rien ? "disabled" : ""}>${rien ? "Rien à appliquer" : "Appliquer"}</button></div>`);
  document.querySelectorAll("[data-modal-close], [data-corr-annuler]").forEach((b) => (b.onclick = closeModal));
  document.querySelector("[data-corr-ok]").onclick = () => {
    // Tout ou rien : une erreur en cours de route rend l'état d'avant, rien n'est enregistré.
    const CLES = ["invoices", "categories", "bankRules", "ccaMovements", "rapDecisions", "bankSkip", "bankMap"], avant = {};
    CLES.forEach((k) => { avant[k] = JSON.stringify(state[k] === undefined ? null : state[k]); });
    let r;
    try { r = correctionsAppliquer(c); }
    catch (e) {
      CLES.forEach((k) => { const x = JSON.parse(avant[k]); if (x === null) delete state[k]; else state[k] = x; });
      if (typeof cdrCache !== "undefined") cdrCache = null;
      closeModal(); render(); toast("Les corrections n'ont pas pu être appliquées : rien n'a changé."); throw e;
    }
    save(); closeModal(); render();
    const parts = [];
    if (r.n || (!r.achats && !r.tvas && !r.f && !r.tcats && !r.ccas && !r.immos)) parts.push(`${r.n} opération${r.n > 1 ? "s" : ""} classée${r.n > 1 ? "s" : ""}`);
    if (r.immos) parts.push(`${r.immos} paiement${r.immos > 1 ? "s" : ""} immobilisé${r.immos > 1 ? "s" : ""}`);
    if (r.ccas) parts.push(`compte courant : ${r.ccas} mouvement${r.ccas > 1 ? "s" : ""}`);
    if (r.achats) parts.push(`${r.achats} facture${r.achats > 1 ? "s" : ""} comptabilisée${r.achats > 1 ? "s" : ""}`);
    if (r.f) parts.push(`${r.f} doublon${r.f > 1 ? "s" : ""} réuni${r.f > 1 ? "s" : ""}`);
    if (r.tvas) parts.push(`TVA de ${r.tvas} écriture${r.tvas > 1 ? "s" : ""}`);
    if (r.tcats) parts.push(`TVA récupérable réglée pour ${r.tcats} catégorie${r.tcats > 1 ? "s" : ""}`);
    if (r.regles) parts.push(`${r.regles} règle${r.regles > 1 ? "s" : ""}`);
    toast(parts.join(" · ") + " ✓");
  };
}
// Le code d'un lien ou collé : les relevés doivent être lus pour retrouver les opérations.
async function correctionsLire(texte) {
  const c = correctionsDecoder(texte);
  if (!c) { toast("Ce lien ou ce code de corrections n'est pas lisible."); return false; }
  // Relevés et factures toujours relus : le Drive a pu lire de nouveaux PDF depuis l'ouverture de l'app.
  toast("Lecture des relevés et des factures du Drive…");
  for (let i = 0; banqueLoading && i < 150; i++) await new Promise((r) => setTimeout(r, 200));
  await loadBanque(true);
  if (!banqueStore) { toast("Les relevés ne sont pas lisibles pour l'instant : réessayez une fois le Drive connecté."); return false; }
  ouvrirCorrections(c); return true;
}
function ouvrirCorrectionsSaisie() {
  showModal(`<div class="modal-head"><strong class="grow">Corrections de classement</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <div class="muted" style="font-size:13px;margin-bottom:10px">Collez le lien ou le code reçu. Chaque changement s'affiche avant d'être appliqué.</div>
    <label class="field"><span>Lien ou code</span><textarea data-corr-texte rows="4" style="resize:vertical" autocomplete="off"></textarea></label>
    <div class="inline" style="justify-content:flex-end;margin-top:12px;gap:8px"><button class="btn secondary" data-corr-annuler>Annuler</button><button class="btn" data-corr-lire>Lire</button></div>`);
  document.querySelectorAll("[data-modal-close], [data-corr-annuler]").forEach((b) => (b.onclick = closeModal));
  document.querySelector("[data-corr-lire]").onclick = async () => { const t = document.querySelector("[data-corr-texte]").value; closeModal(); await correctionsLire(t); };
}
// Lien ouvert : le code est mis de côté (et retiré de l'adresse), la page du compte de résultat le propose.
// Aussi quand l'app est déjà ouverte : seule l'adresse change alors, sans rechargement de la page.
function correctionsDuLien() {
  const h = String(location.hash || ""); if (h.indexOf("corrections=") < 0) return;
  correctionsEnAttente = h;
  try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  setTimeout(() => { try { go("finances"); financeTab = "cdr"; render(); } catch (e) {} }, 0);
}
correctionsDuLien();
window.addEventListener("hashchange", correctionsDuLien);
function txDrawerHtml() {
  if (String(txOpen).indexOf("f:") === 0) {
    const f = banqueFactures().find((x) => x.fileId === txOpen.slice(2)); if (!f) return "";
    const t = factureTotal(f), ecarte = txEstEcarte(f);
    return `<div class="tx-overlay" data-tx-close></div><aside class="tx-drawer"><div class="tx-drawer-head"><div class="grow"><div class="tx-drawer-title">${esc(factureEmetteur(f))}</div><div class="muted" style="font-size:13px">${esc(f.nom || "")} · ${factureDate(f) ? esc(fmtDate(factureDate(f))) : "date inconnue"} · <strong>${esc(rapMontant(t.montant, t.devise))}</strong></div></div><button class="btn ghost small" data-tx-close>${icon("x")}</button></div>
      <div class="tx-drawer-body">
        ${apercuHtml(f.fileId, { hauteur: "38vh", lien: false })}
        <div class="inline" style="gap:8px;margin:8px 0"><a class="btn ghost small" href="${esc(f.url)}" target="_blank" rel="noopener">${icon("external")} Ouvrir dans Drive</a></div>
        ${ecarte ? `<div class="compta-note">Tu as écarté ce document : rien à comptabiliser.</div><div class="inline" style="margin-top:10px"><button class="btn secondary small" data-tx-hc-undo="${esc(f.fileId)}">Le remettre dans la liste</button></div>`
          : `<div class="compta" data-compta="${esc(f.fileId)}">${txComptaHtml(f)}</div>
        <div class="compta-pied"><button class="btn ghost small" data-tx-hc="${esc(f.fileId)}">Rien à comptabiliser</button><span class="muted">Pas une dépense de la société, ou pas une facture : le document quitte cette liste et reste sur le Drive.</span></div>`}
      </div></aside>`;
  }
  const op = banqueOps().find((o) => o.id === txOpen); if (!op) return "";
  const inv = invoiceOfOp(op.id), st = txStateOf(op), [lbl, cls] = TX_STATES[st], r = releveOfOp(op.id);
  let justif = "";
  if (inv && inv.receiptUrl) {
    const fid = driveIdOf(inv.receiptUrl) || inv.receiptFileId || inv.bankFactureId || "";
    justif = `${fid ? apercuHtml(fid, { hauteur: "46vh", lien: false }) : `<div class="muted" style="font-size:13px">Lien externe : <a href="${esc(inv.receiptUrl)}" target="_blank" rel="noopener">${esc(inv.receiptUrl.slice(0, 60))}</a></div>`}
      <div class="inline" style="gap:8px;margin-top:8px;flex-wrap:wrap"><a class="btn ghost small" href="${esc(inv.receiptUrl)}" target="_blank" rel="noopener">${icon("external")} Ouvrir</a><button class="btn ghost small" data-tx-unmatch="${inv.id}">Détacher</button>${estPrelevement(op) ? `<button class="btn ghost small" data-tx-ech="${esc(op.id)}">Échéancier…</button>` : ""}</div>`;
  } else {
    const cands = txCandidates(op);
    const js = inv ? justifSearch[inv.id] : null;
    const prev = txPreview ? banqueFactures().find((x) => x.fileId === txPreview) : null;
    justif = `${inv && inv.noReceipt ? `<div style="margin-bottom:10px"><button class="btn ghost small" data-tx-needreceipt="${inv.id}">Un justificatif est finalement attendu</button></div>` : ""}
      ${prev ? `<div class="tx-prevbox"><div class="inline" style="gap:8px"><strong class="grow">${esc(prev.fournisseur || prev.nom || "")}</strong><button class="btn small" data-tx-link="${esc(op.id)}|${esc(prev.fileId)}">${icon("check")} Relier à cette transaction</button><button class="btn ghost small" data-tx-preview="">${icon("x")}</button></div><div style="margin-top:6px">${apercuHtml(prev.fileId, { hauteur: "40vh" })}</div></div>` : ""}
      <div class="section-h" style="margin-top:${prev ? 10 : 0}px">Rapprochements proposés</div>
      ${cands.length ? cands.map((c) => `<div class="tx-cand ${txPreview === c.f.fileId ? "active" : ""}"><div class="grow"><div class="tx-label">${esc(c.f.fournisseur || c.f.nom || "Facture")}</div><div class="tx-sub">${esc(c.f.nom || "")} · ${c.f.date ? esc(fmtDate(c.f.date)) : "sans date"} · <strong>${euros(c.f.montant)}</strong>${c.loose ? " · montant ou tiers proche" : " · montant identique"}</div></div><button class="btn ghost small" data-tx-preview="${esc(c.f.fileId)}">Aperçu</button><button class="btn small" data-tx-link="${esc(op.id)}|${esc(c.f.fileId)}">Relier</button></div>`).join("") : `<div class="muted" style="font-size:13px">Aucune facture du Drive au montant ${euros(Math.abs(op.montant))} autour du ${esc(fmtDate(op.date))}.</div>`}
      <div class="section-h">Autres moyens</div>
      <div class="inline" style="gap:8px;flex-wrap:wrap">
        ${inv ? `<button class="btn secondary small" data-justif-search="${inv.id}" ${js && js.loading ? "disabled" : ""}>${icon("mail")} ${js && js.loading ? "Recherche…" : "Chercher dans les mails"}</button>` : ""}
        <label class="btn secondary small" style="cursor:pointer">${icon("upload")} Déposer un fichier<input type="file" accept="application/pdf,image/*" data-tx-upload="${esc(op.id)}" style="display:none"/></label>
        ${estPrelevement(op) ? `<button class="btn secondary small" data-tx-ech="${esc(op.id)}">Échéancier…</button>` : ""}
        <button class="btn ghost small" data-tx-url="${esc(op.id)}">Coller un lien</button>
        ${inv && !inv.noReceipt ? `<button class="btn ghost small" data-tx-noreceipt="${inv.id}">Aucun justificatif nécessaire</button>` : ""}</div>
      ${js && js.results && js.results.length ? `<div class="section-h">Pièces jointes trouvées dans les mails</div>${js.results.slice(0, js.showAll ? 20 : 5).map((m) => (m.attachments || []).map((a) => `<div class="tx-cand"><div class="grow"><div class="tx-label">${esc(a.name || "pièce jointe")}</div><div class="tx-sub">${esc(expediteurCourtApp(m.from || m.de || ""))} · ${esc(m.subject || m.sujet || "")}${m.date ? " · " + esc(fmtDate(String(m.date).slice(0, 10))) : ""}</div></div><button class="btn small" data-justif-add="${inv.id}|${esc(m.id)}|${esc(a.id)}">Voir et relier</button></div>`).join("")).join("")}` : js && js.done && !(js.results || []).length ? `<div class="muted" style="font-size:13px;margin-top:6px">Rien de concluant dans les mails.</div>` : ""}`;
  }
  const ecriture = inv
    ? `<div class="inline" style="gap:8px;flex-wrap:wrap"><select class="tx-cat" data-tx-cat="${inv.id}" style="width:auto">${'<option value="">— Catégorie —</option>' + categoryOptions(inv.categoryName)}</select><button class="btn ghost small" data-open-invoice="${inv.id}">↗ Ouvrir l'écriture</button></div>`
    : st === "ignoree" ? `<div class="inline" style="gap:8px"><span class="tx-badge muted">Ignorée</span><button class="btn ghost small" data-tx-unskip="${esc(op.id)}">Rétablir</button></div>`
    : `<div class="inline" style="gap:8px;flex-wrap:wrap"><button class="btn small" data-tx-import="${esc(op.id)}">Importer en écriture</button><button class="btn ghost small" data-tx-skip="${esc(op.id)}">Ignorer</button><span class="muted" style="font-size:12px">Catégorie proposée : ${esc(bankRuleFor(op).categoryName || "—")}</span></div>`;
  return `<div class="tx-overlay" data-tx-close></div><aside class="tx-drawer"><div class="tx-drawer-head"><div class="grow"><div class="tx-drawer-title">${esc(bankOpLabel(op))}</div><div class="muted" style="font-size:13px">${esc(fmtDate(op.date))}${op.valeur && op.valeur !== op.date ? ` (valeur ${esc(fmtDate(op.valeur))})` : ""} · ${esc(op._titulaire || op._compte || "")}${r && r.url ? ` · <a href="${esc(r.url)}" target="_blank" rel="noopener">relevé</a>` : ""}</div></div><div class="tx-amount big ${op.montant >= 0 ? "pos" : "neg"}">${euros(op.montant)}</div><button class="btn ghost small" data-tx-close>${icon("x")}</button></div>
    <div class="tx-drawer-body">
      <div class="tx-sub" style="margin-bottom:10px">${esc(op.nature || "")}${op.detail ? " · " + esc(op.detail) : ""}</div>
      <div class="section-h" style="margin-top:0">Écriture <span class="tx-badge ${cls}" style="margin-left:6px">${lbl}</span></div>${ecriture}
      <div class="section-h">Justificatif${inv && inv.receiptUrl ? "" : ` <span class="tx-badge ${inv && inv.noReceipt ? "muted" : "warn"}" style="margin-left:6px">${inv && inv.noReceipt ? "non requis" : "manquant"}</span>`}</div>${justif}
    </div></aside>`;
}
function wireTransactions(c) {
  const rerender = () => { saveTxFilter(); render(); };
  c.querySelectorAll("[data-tx-compte]").forEach((b) => b.onclick = () => { txFilter.compte = b.dataset.txCompte; rerender(); });
  c.querySelectorAll("[data-tx-statut]").forEach((b) => b.onclick = () => { txFilter.statut = b.dataset.txStatut; txOpen = null; txEcartes = false; rerender(); });
  const q = c.querySelector("[data-tx-q]"); if (q) { let t; q.oninput = () => { clearTimeout(t); t = setTimeout(() => { txFilter.q = q.value; saveTxFilter(); render(); const q2 = document.querySelector("[data-tx-q]"); if (q2) { q2.focus(); q2.setSelectionRange(q2.value.length, q2.value.length); } }, 300); }; }
  const mo = c.querySelector("[data-tx-mois]"); if (mo) mo.onchange = () => { txFilter.mois = mo.value; rerender(); };
  const ex = c.querySelector("[data-tx-exercice]"); if (ex) ex.onchange = () => { txFilter.exercice = +ex.value; txOpen = null; rerender(); };
  const se = c.querySelector("[data-tx-sens]"); if (se) se.onchange = () => { txFilter.sens = se.value; rerender(); };
  c.querySelectorAll("[data-tx-open]").forEach((tr) => tr.onclick = (ev) => { if (ev.target.closest("select, a, button")) return; txOpen = txOpen === tr.dataset.txOpen ? null : tr.dataset.txOpen; txPreview = null; render(); });
  c.querySelectorAll("[data-tx-close]").forEach((b) => b.onclick = () => { txOpen = null; txPreview = null; render(); });
  c.querySelectorAll("[data-tx-preview]").forEach((b) => b.onclick = () => { txPreview = b.dataset.txPreview || null; render(); });
  c.querySelectorAll("[data-tx-import]").forEach((b) => b.onclick = () => { const op = banqueOps().find((o) => o.id === b.dataset.txImport); if (op && txImportOp(op)) { save(); toast("Écriture créée ✓"); } render(); });
  c.querySelectorAll("[data-tx-skip]").forEach((b) => b.onclick = () => { state.bankSkip[b.dataset.txSkip] = 1; save(); render(); });
  c.querySelectorAll("[data-tx-unskip]").forEach((b) => b.onclick = () => { delete state.bankSkip[b.dataset.txUnskip]; save(); render(); });
  c.querySelectorAll("[data-tx-cat]").forEach((s) => s.onchange = () => { const inv = state.invoices.find((v) => v.id === s.dataset.txCat); if (!inv) return; inv.categoryName = s.value; const op = banqueOps().find((o) => o.id === inv.bankOpId); const rule = op && s.value ? learnBankRule(op, s.value) : null; save(); render(); if (rule) toast(`Règle : « ${rule.motif} » → ${rule.categoryName}`); });
  c.querySelectorAll("[data-tx-link]").forEach((b) => b.onclick = () => { const [opId, fileId] = b.dataset.txLink.split("|"); const op = banqueOps().find((o) => o.id === opId), f = banqueFactures().find((x) => x.fileId === fileId); if (op && f && txLink(op, f)) { txPreview = null; render(); } });
  // factures sans transaction : comptabiliser, écarter (« rien à comptabiliser »), revoir les documents écartés
  const cf = c.querySelector("[data-compta]"); if (cf) wireCompta(cf);
  const ec = c.querySelector("[data-tx-ecartes]"); if (ec) ec.onclick = () => { txEcartes = !txEcartes; txOpen = null; render(); };
  c.querySelectorAll("[data-tx-ech]").forEach((b) => b.onclick = () => { const op = banqueOps().find((o) => o.id === b.dataset.txEch); if (op) ouvrirEcheancier(op); });
  const tl = c.querySelector("[data-tx-lot]"); if (tl) tl.onclick = () => { const v = txFacturesAffichees(); ouvrirLot(v.lot, v.list.length - v.lot.length, "", txFourDeRecherche(txFilter.q, v.lot)); };
  c.querySelectorAll("[data-tx-hc]").forEach((b) => b.onclick = () => {
    const id = b.dataset.txHc, dec = rapDec(), R = rapCalcul();
    dec["hc:" + id] = 1;
    // Une dépense que le rapprochement destinait au compte courant d'associé n'y sera plus proposée (« dépense personnelle »).
    txATraiter(id).forEach((u) => { const p = R && R.P[u.principal]; if (p && u.statut !== "certain") dec["cca:" + p.id] = "non"; });
    save(); txOpen = null; txCompta = null; render(); toast("Document écarté de la liste : il reste à sa place sur le Drive");
  });
  c.querySelectorAll("[data-tx-hc-undo]").forEach((b) => b.onclick = () => {
    const id = b.dataset.txHcUndo, dec = rapDec();
    txUnites(id).forEach((u) => { if (u.statut === "ecarte") [u.principal].concat(u.pieces || []).forEach((pid) => delete dec["cca:" + pid]); });
    delete dec["hc:" + id];
    save(); txOpen = null; render(); toast("Document remis dans la liste");
  });
  c.querySelectorAll("[data-tx-unmatch]").forEach((b) => b.onclick = () => { const inv = state.invoices.find((v) => v.id === b.dataset.txUnmatch); if (inv && confirm("Détacher ce justificatif de la transaction ?")) { inv.receiptUrl = ""; delete inv.bankFactureId; save(); render(); } });
  c.querySelectorAll("[data-tx-noreceipt]").forEach((b) => b.onclick = () => { const inv = state.invoices.find((v) => v.id === b.dataset.txNoreceipt); if (inv) { inv.noReceipt = true; save(); render(); } });
  c.querySelectorAll("[data-tx-needreceipt]").forEach((b) => b.onclick = () => { const inv = state.invoices.find((v) => v.id === b.dataset.txNeedreceipt); if (inv) { inv.noReceipt = false; save(); render(); } });
  c.querySelectorAll("[data-tx-url]").forEach((b) => b.onclick = () => { const op = banqueOps().find((o) => o.id === b.dataset.txUrl); if (!op) return; const url = prompt("Lien du justificatif (Drive ou autre)"); if (!url || !/^https?:\/\//i.test(url.trim())) return; const inv = txImportOp(op); if (!inv) return; inv.receiptUrl = url.trim(); inv.noReceipt = false; if (driveIdOf(url)) inv.receiptFileId = driveIdOf(url); save(); render(); toast("Justificatif relié ✓"); });
  c.querySelectorAll("[data-tx-upload]").forEach((inp) => inp.onchange = async () => {
    const file = inp.files && inp.files[0]; if (!file) return;
    const op = banqueOps().find((o) => o.id === inp.dataset.txUpload); if (!op) return;
    const inv = txImportOp(op); if (!inv) return;
    toast("Envoi du justificatif…");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const name = `${op.date || todayISO()} – ${(bankCounterparty(op) || bankOpLabel(op)).replace(/[\\\/:*?"<>|]+/g, " ").slice(0, 60)} – ${Math.abs(op.montant).toFixed(2)} € – ${file.name}`;
      const up = await DriveSync.uploadToFolder(name, bytes, file.type || "application/pdf", JUSTIF_FOLDER);
      inv.receiptUrl = up.url; inv.receiptFileId = up.id; inv.bankFactureId = up.id; inv.receiptFrom = "upload"; inv.noReceipt = false;
      save(); render(); toast("Justificatif déposé et relié ✓");
    } catch (e) { reportError(e, "dépôt d'un justificatif"); toast("Dépôt impossible : " + ((e && e.message) || e)); }
  });
}

function wireBanque(c) {
  const rf = c.querySelector("[data-banque-refresh]"); if (rf) rf.onclick = () => loadBanque(true);
  c.querySelectorAll("[data-bank-map]").forEach((s) => s.onchange = () => { if (s.value) state.bankMap[s.dataset.bankMap] = s.value; else delete state.bankMap[s.dataset.bankMap]; save(); render(); });
  c.querySelectorAll("[data-bank-toggle]").forEach((b) => b.onclick = (ev) => { if (ev.target.closest("a,button:not([data-bank-toggle]),select")) return; banqueOpen[b.dataset.bankToggle] = !banqueOpen[b.dataset.bankToggle]; render(); });
  const importOf = (fileId) => { const r = banqueReleves().find((x) => x.fileId === fileId); if (!r) return; const res = importReleve(r); if (res.error) alert(res.error); else toast(`${res.added} opération(s) importée(s)`); render(); };
  c.querySelectorAll("[data-bank-import]").forEach((b) => b.onclick = () => importOf(b.dataset.bankImport));
  const all = c.querySelector("[data-banque-import-all]"); if (all) all.onclick = () => {
    let n = 0, err = "";
    banqueReleves().forEach((r) => { const res = importReleve(r); n += res.added; if (res.error && !err) err = res.error; });
    if (err) alert(err); toast(`${n} opération(s) importée(s)`); render();
  };
  c.querySelectorAll("[data-bank-import-one]").forEach((b) => b.onclick = () => {
    const [fileId, opId] = b.dataset.bankImportOne.split("|");
    const r = banqueReleves().find((x) => x.fileId === fileId); if (!r) return;
    const one = Object.assign({}, r, { ops: (r.ops || []).filter((o) => o.id === opId) });
    const res = importReleve(one); if (res.error) alert(res.error); render();
  });
  c.querySelectorAll("[data-bank-skip]").forEach((b) => b.onclick = () => { state.bankSkip[b.dataset.bankSkip] = 1; save(); render(); });
  c.querySelectorAll("[data-bank-unskip]").forEach((b) => b.onclick = () => { delete state.bankSkip[b.dataset.bankUnskip]; save(); render(); });
  c.querySelectorAll("[data-bank-cat]").forEach((s) => s.onchange = () => {
    const inv = state.invoices.find((v) => v.id === s.dataset.bankCat); if (!inv) return;
    inv.categoryName = s.value;
    const op = banqueOps().find((o) => o.id === inv.bankOpId);
    const rule = op && s.value ? learnBankRule(op, s.value) : null;
    save(); render();
    if (rule) toast(`Règle : « ${rule.motif} » → ${rule.categoryName}`);
  });
  c.querySelectorAll("[data-bank-match], [data-justif-drive]").forEach((b) => b.onclick = () => {
    const [invId, fileId] = (b.dataset.bankMatch || b.dataset.justifDrive).split("|");
    const inv = state.invoices.find((v) => v.id === invId), f = banqueFactures().find((x) => x.fileId === fileId);
    if (inv && f) openDrivePreview(inv, f);
  });
  c.querySelectorAll("[data-bank-unmatch]").forEach((b) => b.onclick = () => { const inv = state.invoices.find((v) => v.id === b.dataset.bankUnmatch); if (inv) { inv.receiptUrl = ""; delete inv.bankFactureId; save(); render(); } });
  c.querySelectorAll("[data-bank-noreceipt]").forEach((b) => b.onclick = () => { const inv = state.invoices.find((v) => v.id === b.dataset.bankNoreceipt); if (inv) { inv.noReceipt = true; save(); render(); } });
  c.querySelectorAll("[data-bank-needreceipt]").forEach((b) => b.onclick = () => { const inv = state.invoices.find((v) => v.id === b.dataset.bankNeedreceipt); if (inv) { inv.noReceipt = false; save(); render(); } });
  c.querySelectorAll("[data-bank-rule-del]").forEach((b) => b.onclick = () => { state.bankRules = state.bankRules.filter((r) => r.id !== b.dataset.bankRuleDel); save(); render(); });
  // justificatifs dans les mails
  c.querySelectorAll("[data-justif-search]").forEach((b) => b.onclick = () => { const inv = state.invoices.find((v) => v.id === b.dataset.justifSearch); if (inv) { searchJustif(inv); render(); } });
  const jall = c.querySelector("[data-justif-all]"); if (jall) jall.onclick = async () => {
    const list = state.invoices.filter((v) => v.bankOpId && receiptMissing(v) && !(justifSearch[v.id] || {}).done).slice(0, 15);
    jall.disabled = true;
    let k = 0;
    for (const inv of list) { k++; jall.textContent = `Recherche ${k} / ${list.length}…`; await searchJustif(inv); }
    render();
  };
  c.querySelectorAll("[data-justif-add]").forEach((b) => b.onclick = () => {
    const [invId, msgId, attId] = b.dataset.justifAdd.split("|");
    const inv = state.invoices.find((v) => v.id === invId); const s = justifSearch[invId];
    const m = s && s.results && s.results.find((x) => x.id === msgId); const att = m && (m.attachments || []).find((a) => a.id === attId);
    if (inv && m && att) openJustifPreview(inv, m, att);
  });
  c.querySelectorAll("[data-justif-more]").forEach((b) => b.onclick = () => { const st = justifSearch[b.dataset.justifMore]; if (st) { st.showAll = true; render(); } });
  const purge = c.querySelector("[data-bank-purge-orphans]"); if (purge) purge.onclick = () => {
    const n = Number(purge.dataset.bankPurgeOrphans) || 0;
    if (!confirm(`Supprimer ${n} écriture(s) importée(s) d'une ancienne lecture des relevés ? Les opérations correspondantes seront réimportées proprement.`)) return;
    const k = purgeBankOrphans(); toast(`${k} écriture(s) supprimée(s)`); render();
  };
  c.querySelectorAll("[data-banque-alert]").forEach((al) => al.onclick = () => {
    if (al.dataset.banqueAlert === "clients" || al.dataset.banqueAlert === "alertes") { const el = document.getElementById(al.dataset.banqueAlert === "clients" ? "bank-clients" : "bank-alertes"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    factureFilter.noReceipt = true; financeTab = "factures"; render();
  });
  const cAll = c.querySelector("[data-bank-clients-import-all]"); if (cAll) cAll.onclick = () => {
    const r = importClientFactures(clientFacturesPending());
    toast(`${r.created} facture(s) client(s) ajoutée(s)${r.completed ? `, ${r.completed} complétée(s)` : ""}${r.paid ? ` · ${r.paid} encaissée(s)` : ""}`); render();
  };
  c.querySelectorAll("[data-bank-client-import]").forEach((b) => b.onclick = () => {
    const f = banqueFacturesClients().find((x) => x.fileId === b.dataset.bankClientImport); if (!f) return;
    const r = importClientFactures([f]); toast(r.created ? "Facture client ajoutée" : "Facture client complétée"); render();
  });
  const aAll = c.querySelector("[data-bank-alertes-import-all]"); if (aAll) aAll.onclick = () => { const n = importAlertes(alertesProvisoires()); toast(`${n} opération(s) provisoire(s) importée(s)`); render(); };
  c.querySelectorAll("[data-bank-alerte-import]").forEach((b) => b.onclick = () => { const a = banqueAlertes().find((x) => x.mail === b.dataset.bankAlerteImport); if (a && importAlerte(a)) { save(); toast("Opération provisoire importée"); } render(); });
  const cOld = c.querySelector("[data-bank-clients-all]"); if (cOld) cOld.onclick = () => { clientsAll = true; render(); };
  c.querySelectorAll("[data-bank-facture-inv]").forEach((b) => b.onclick = () => {
    const f = banqueFactures().find((x) => x.fileId === b.dataset.bankFactureInv); if (!f) return;
    const cid = state.companies[0] ? state.companies[0].id : null;
    const x = { id: uid(), title: f.fournisseur || f.nom, reference: "", direction: "depense", status: "aPayer", amount: f.montant || 0, vatRate: 20, startDate: f.date || todayISO(), hasDueDate: false, dueDate: "", paymentDate: "", companyId: cid, contactId: null, categoryName: "", payMode: "compte", accountId: null, associateId: null, receiptUrl: f.url, noReceipt: false, bankFactureId: f.fileId };
    state.invoices.push(x); save(); openDetail("finances", x.id);
  });
}

// Bloc « Règlement » d'une facture : compte de l'entreprise ou associé.
function invoicePaymentFields(v) {
  const mode = v.payMode === "associe" ? "associe" : "compte";
  const accs = companyAccounts(v.companyId);
  const accOpts = ['<option value="">— Compte non précisé —</option>'].concat(
    accs.map((a) => `<option value="${a.id}" ${a.id === v.accountId ? "selected" : ""}>${esc(a.name || "Compte")}</option>`)
  ).join("");
  const asso = associates();
  const assoOpts = ['<option value="">— Associé à préciser —</option>'].concat(
    asso.map((c) => `<option value="${c.id}" ${c.id === v.associateId ? "selected" : ""}>${esc(contactName(c))}</option>`)
  ).join("");
  const second = mode === "associe"
    ? `<label class="field"><span>Payée par l'associé</span><select data-pay-assoc="${v.id}" data-rerender>${assoOpts}</select></label>
       ${asso.length ? "" : '<div class="muted" style="font-size:13px">Aucun contact. Crée un contact de catégorie « Associé » dans Contacts.</div>'}
       <div class="muted" style="font-size:13px;margin-top:6px">Cette facture n'impacte pas la trésorerie de la société : elle ${v.direction === "depense" ? "crédite" : "débite"} le compte courant de l'associé.</div>`
    : `<label class="field"><span>Compte de l'entreprise</span><select data-pay-account="${v.id}" data-rerender>${accOpts}</select></label>
       ${accs.length ? "" : '<div class="muted" style="font-size:13px">Aucun compte bancaire pour cette société. Ajoute-les dans Groupe → la société → Comptes bancaires.</div>'}`;
  return `<label class="field"><span>Réglée depuis / vers</span>
      <select data-pay-mode="${v.id}" data-rerender>
        <option value="compte" ${mode === "compte" ? "selected" : ""}>Un compte de l'entreprise</option>
        <option value="associe" ${mode === "associe" ? "selected" : ""}>Un associé (compte courant)</option>
      </select></label>${second}`;
}

// ----------------------------- Compte courant d'associé -----------------------------
function financeCCA() {
  const asso = associates();
  const mvts = ccaMouvements();
  const actifs = asso.filter((c) => Math.abs(ccaBalance(c.id)) > 0.005 || mvts.some((m) => m.associateId === c.id) || state.invoices.some((v) => paidByAssociate(v) && v.associateId === c.id));
  const total = actifs.reduce((t, c) => t + ccaBalance(c.id), 0);
  const cards = actifs.map((c) => {
    const solde = ccaBalance(c.id);
    const parSociete = state.companies.map((co) => ({ co, s: ccaBalance(c.id, co.id) })).filter((x) => Math.abs(x.s) > 0.005);
    const lines = ccaLines(c.id).slice(0, 500).map((l) => `<tr${l.movementId ? ` data-edit-cca="${esc(l.movementId)}" style="cursor:pointer" title="Modifier ce mouvement"` : ""}>
      <td class="cca-date">${esc(fmtDate(l.date))}</td>
      <td class="cca-lib">${esc(l.label)}<div class="muted" style="font-size:12px">${esc(l.kind)}${l.solde && !l.compris ? " · tout compris à cette date" : ""}${l.compris ? ` · ${l.solde ? "remplacé par" : "compris dans"} le solde du ${esc(fmtDate(l.compris.date))}` : ""}${l.opId ? " · d'après le relevé" : ""}${l.detail ? " · " + esc(l.detail) : ""}${l.opId ? ` <button type="button" class="cca-pas" data-cca-pas="${esc(l.opId)}">Ce n'est pas le compte courant</button>` : ""}</div></td>
      <td class="num${l.compris ? " cca-compris" : ""}" style="color:${l.compris ? "var(--muted)" : l.solde ? "var(--text)" : l.amount >= 0 ? "var(--positive)" : "#d23c3c"}">${l.solde ? "= " : ""}${euros(l.amount)}</td></tr>`).join("");
    return `<div class="card" style="margin-bottom:12px">
      <div class="inline"><strong class="grow">${esc(contactName(c))}</strong>
        <strong style="color:${solde >= 0 ? "var(--positive)" : "#d23c3c"};font-size:18px">${euros(solde)}</strong></div>
      <div class="muted" style="font-size:12px">${solde >= 0 ? "La société doit cette somme à l'associé." : "L'associé doit cette somme à la société."}</div>
      ${parSociete.length > 1 ? `<div style="margin-top:8px">${parSociete.map((x) => `<div class="inline" style="padding:2px 0"><span class="grow muted" style="font-size:13px">${esc(x.co.name || "Société")}</span><span style="font-size:13px">${euros(x.s)}</span></div>`).join("")}</div>` : ""}
      ${lines ? `<div style="overflow-x:auto;margin-top:10px"><table class="bank-table cca-table"><thead><tr><th>Date</th><th>Libellé</th><th class="num">Montant</th></tr></thead><tbody>${lines}</tbody></table></div>` : '<div class="muted" style="font-size:13px;margin-top:8px">Aucun mouvement.</div>'}
      <div class="inline" style="margin-top:8px"><button class="btn secondary small" data-add-cca="${c.id}">+ Mouvement</button></div>
    </div>`;
  }).join("");
  return `<div class="toolbar"><span class="grow muted" style="font-size:13px">Avances faites par les associés, apports et remboursements.</span></div>
    <div class="card" style="margin-bottom:14px"><div class="inline"><strong class="grow">Total dû aux associés</strong>
      <strong style="color:${total >= 0 ? "var(--positive)" : "#d23c3c"};font-size:19px">${euros(total)}</strong></div>
      <div class="muted" style="font-size:12px;margin-top:4px">Une facture réglée par un associé alimente automatiquement son compte courant (champ « Règlement » de la facture).</div></div>
    ${actifs.length ? cards : '<div class="center-empty">Aucun mouvement de compte courant.<br>Indique « Un associé » dans le règlement d\'une facture, ou ajoute un mouvement à un associé.</div>'}
    ${!actifs.length && asso.length ? `<div class="inline" style="margin-top:10px">${asso.slice(0, 6).map((c) => `<button class="btn secondary small" data-add-cca="${c.id}">+ Mouvement · ${esc(contactName(c))}</button>`).join(" ")}</div>` : ""}`;
}
function ccaEditor(movementId, associateId) {
  const m = movementId ? state.ccaMovements.find((x) => x.id === movementId) : null;
  // Société proposée : celle dont les relevés sont importés (la même que le rapprochement), à défaut la première.
  const cur = m || { id: null, date: todayISO(), associateId, companyId: (typeof rapSociete === "function" && rapSociete()) || (state.companies[0] || {}).id || null, kind: "apport", amount: 0, notes: "" };
  const comOpts = ['<option value="">Aucune société</option>'].concat(state.companies.map((c) => `<option value="${c.id}" ${c.id === cur.companyId ? "selected" : ""}>${esc(c.name || "Sans nom")}</option>`)).join("");
  // « ouverture » : le solde repris des comptes annuels de l'exercice précédent (négatif si l'associé doit à la société).
  // « solde » : le solde constaté à cette date, tout compris ; seuls les mouvements qui suivent s'y ajoutent.
  const kinds = [["apport", "Apport / avance de l'associé (+)"], ["remboursement", "Remboursement à l'associé (−)"], ["ouverture", "Solde d'ouverture — report de l'exercice précédent"], ["solde", "Solde constaté à cette date (tout compris)"], ["autre", "Autre (+)"]];
  showModal(`<div class="modal-head"><strong class="grow">Mouvement de compte courant</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <label class="field"><span>Date</span><input type="date" id="ccaDate" value="${esc(cur.date)}"/></label>
    <label class="field"><span>Nature</span><select id="ccaKind">${kinds.map(([k, l]) => `<option value="${k}" ${k === cur.kind ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    <label class="field"><span>Montant (€)</span><input type="number" step="0.01" inputmode="decimal" id="ccaAmount" value="${cur.amount || 0}"/></label>
    <label class="field"><span>Société</span><select id="ccaCompany">${comOpts}</select></label>
    <label class="field"><span>Libellé</span><input id="ccaNotes" value="${esc(cur.notes)}"/></label>
    <div class="inline" style="margin-top:12px"><button class="btn" id="ccaSave">Enregistrer</button><span class="grow"></span>
      ${m ? '<button class="btn danger small" id="ccaDel">Supprimer</button>' : ""}</div>`);
  document.querySelector("[data-modal-close]").onclick = closeModal;
  document.getElementById("ccaSave").onclick = () => {
    const o = {
      id: cur.id || uid(), date: document.getElementById("ccaDate").value || todayISO(),
      associateId: cur.associateId || associateId, companyId: document.getElementById("ccaCompany").value || null,
      kind: document.getElementById("ccaKind").value, amount: Math.abs(parseFloat(document.getElementById("ccaAmount").value) || 0),
      notes: document.getElementById("ccaNotes").value
    };
    if (o.kind === "ouverture" || o.kind === "solde") { const brut = parseFloat(document.getElementById("ccaAmount").value) || 0; o.amount = Math.round(brut * 100) / 100; if (!o.notes) o.notes = o.kind === "solde" ? "Solde au " + fmtDate(o.date) : "Solde d'ouverture"; }
    if (m) Object.assign(m, o); else state.ccaMovements.push(o);
    save(); closeModal(); render();
  };
  const del = document.getElementById("ccaDel");
  if (del) del.onclick = () => { state.ccaMovements = state.ccaMovements.filter((x) => x.id !== movementId); save(); closeModal(); render(); };
}

// ----------------------------- Salaires -----------------------------
const SAL_STATUSES = [{ code: "aPayer", label: "À payer" }, { code: "paye", label: "Payé" }];
const salName = (s) => { const c = s.contactId ? state.contacts.find((x) => x.id === s.contactId) : null; return c ? contactName(c) : (s.name || "Salarié"); };
const salTotal = (s) => (Number(s.gross) || 0) + (Number(s.charges) || 0);
let salaryMonth = "";
function monthLabel(m) { if (!m) return "—"; const d = new Date(m + "-01T12:00:00"); return d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" }); }
function financeSalaires() {
  const months = Array.from(new Set(state.salaries.map((s) => s.month).filter(Boolean))).sort().reverse();
  const cur = salaryMonth || months[0] || new Date().toISOString().slice(0, 7);
  const items = state.salaries.filter((s) => s.month === cur).sort((a, b) => salName(a).localeCompare(salName(b), "fr"));
  const gross = items.reduce((t, s) => t + (Number(s.gross) || 0), 0);
  const charges = items.reduce((t, s) => t + (Number(s.charges) || 0), 0);
  const net = items.reduce((t, s) => t + (Number(s.net) || 0), 0);
  const monthOpts = Array.from(new Set(months.concat([cur]))).sort().reverse()
    .map((m) => `<option value="${m}" ${m === cur ? "selected" : ""}>${monthLabel(m)}</option>`).join("");
  const rows = items.map((s) => {
    const inv = s.invoiceId && state.invoices.some((v) => v.id === s.invoiceId);
    return `<div class="row" style="cursor:default;border-left-color:${s.status === "paye" ? "var(--positive)" : "var(--alert)"}">
      <div class="grow"><div class="r-title">${esc(salName(s))}</div>
        <div class="r-sub">${esc(companyName(s.companyId))} · brut ${euros(s.gross)} · charges ${euros(s.charges)} · net ${euros(s.net)}${inv ? " · écriture générée" : ""}</div></div>
      <div style="text-align:right"><div>${euros(salTotal(s))}</div>
        <span class="badge ${s.status === "paye" ? "terminee" : "aDemarrer"}" style="font-size:11px">${s.status === "paye" ? "Payé" : "À payer"}</span></div>
      <button class="btn ghost small" data-edit-sal="${s.id}">✎</button></div>`;
  }).join("");
  const annee = cur.slice(0, 4);
  const anneeItems = state.salaries.filter((s) => (s.month || "").slice(0, 4) === annee);
  const anneeTotal = anneeItems.reduce((t, s) => t + salTotal(s), 0);
  const nonGen = items.filter((s) => !(s.invoiceId && state.invoices.some((v) => v.id === s.invoiceId))).length;
  return `<div class="toolbar">
      <select id="salMonth" style="width:auto">${monthOpts}</select>
      <span class="grow"></span>
      <button class="btn secondary small" data-sal-month-prev>‹</button>
      <button class="btn secondary small" data-sal-month-next>›</button>
      <button class="btn" data-add-sal>+ Salaire</button></div>
    <div class="card" style="margin-bottom:12px">
      <div class="inline" style="padding:3px 0"><span class="grow">Brut</span><strong>${euros(gross)}</strong></div>
      <div class="inline" style="padding:3px 0"><span class="grow">Charges patronales</span><strong>${euros(charges)}</strong></div>
      <div class="inline" style="padding:3px 0"><span class="grow">Net versé</span><strong>${euros(net)}</strong></div>
      <div class="inline" style="padding:6px 0;border-top:1px solid var(--line);margin-top:4px"><strong class="grow">Coût total employeur</strong>
        <strong style="color:var(--primary);font-size:18px">${euros(gross + charges)}</strong></div>
      <div class="muted" style="font-size:12px;margin-top:4px">Cumul ${annee} : ${euros(anneeTotal)} sur ${anneeItems.length} bulletin(s).</div></div>
    <div class="list">${items.length ? rows : '<div class="center-empty">Aucun salaire pour ce mois.</div>'}</div>
    ${nonGen ? `<div class="inline" style="margin-top:12px"><button class="btn secondary small" data-sal-generate>Générer les ${nonGen} écriture(s) comptable(s) du mois</button></div>
      <div class="muted" style="font-size:12px;margin-top:6px">Crée une facture de charge « Salaires » par bulletin, pour alimenter le compte de résultat et la trésorerie (sans double comptage : un bulletin déjà généré est ignoré).</div>` : ""}`;
}
function salaryEditor(id) {
  const s = id ? state.salaries.find((x) => x.id === id) : null;
  const cur = s || { id: null, contactId: null, name: "", companyId: (state.companies[0] || {}).id || null, month: salaryMonth || new Date().toISOString().slice(0, 7), gross: 0, charges: 0, net: 0, status: "aPayer", paymentDate: "", accountId: null, notes: "" };
  const comOpts = ['<option value="">Aucune société</option>'].concat(state.companies.map((c) => `<option value="${c.id}" ${c.id === cur.companyId ? "selected" : ""}>${esc(c.name || "Sans nom")}</option>`)).join("");
  const ctOpts = ['<option value="">— Saisie libre —</option>'].concat(state.contacts.map((c) => `<option value="${c.id}" ${c.id === cur.contactId ? "selected" : ""}>${esc(contactName(c))}</option>`)).join("");
  const stOpts = SAL_STATUSES.map((x) => `<option value="${x.code}" ${x.code === cur.status ? "selected" : ""}>${x.label}</option>`).join("");
  showModal(`<div class="modal-head"><strong class="grow">Bulletin de salaire</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <label class="field"><span>Salarié (contact)</span><select id="salContact">${ctOpts}</select></label>
    <label class="field"><span>Nom (si hors contacts)</span><input id="salName" value="${esc(cur.name)}"/></label>
    <label class="field"><span>Société</span><select id="salCompany">${comOpts}</select></label>
    <label class="field"><span>Mois</span><input type="month" id="salMonthField" value="${esc(cur.month)}"/></label>
    <div class="inline">
      <label class="field grow"><span>Brut (€)</span><input type="number" id="salGross" value="${cur.gross || 0}"/></label>
      <label class="field grow"><span>Charges (€)</span><input type="number" id="salCharges" value="${cur.charges || 0}"/></label>
    </div>
    <label class="field"><span>Net versé (€)</span><input type="number" id="salNet" value="${cur.net || 0}"/></label>
    <label class="field"><span>Statut</span><select id="salStatus">${stOpts}</select></label>
    <label class="field"><span>Payé le</span><input type="date" id="salPayDate" value="${esc((cur.paymentDate || "").slice(0, 10))}"/></label>
    <label class="field"><span>Notes</span><input id="salNotes" value="${esc(cur.notes)}"/></label>
    <div class="inline" style="margin-top:12px"><button class="btn" id="salSave">Enregistrer</button><span class="grow"></span>
      ${s ? '<button class="btn danger small" id="salDel">Supprimer</button>' : ""}</div>`);
  document.querySelector("[data-modal-close]").onclick = closeModal;
  document.getElementById("salSave").onclick = () => {
    const o = {
      id: cur.id || uid(), contactId: document.getElementById("salContact").value || null,
      name: document.getElementById("salName").value, companyId: document.getElementById("salCompany").value || null,
      month: document.getElementById("salMonthField").value || cur.month,
      gross: parseFloat(document.getElementById("salGross").value) || 0,
      charges: parseFloat(document.getElementById("salCharges").value) || 0,
      net: parseFloat(document.getElementById("salNet").value) || 0,
      status: document.getElementById("salStatus").value,
      paymentDate: document.getElementById("salPayDate").value,
      accountId: cur.accountId || null, notes: document.getElementById("salNotes").value,
      invoiceId: cur.invoiceId || null
    };
    if (s) Object.assign(s, o); else state.salaries.push(o);
    salaryMonth = o.month;
    save(); closeModal(); render();
  };
  const del = document.getElementById("salDel");
  if (del) del.onclick = () => { state.salaries = state.salaries.filter((x) => x.id !== id); save(); closeModal(); render(); };
}
// Crée la facture de charge correspondant à un bulletin (une seule fois).
function salaryGenerate(sal) {
  if (sal.invoiceId && state.invoices.some((v) => v.id === sal.invoiceId)) return false;
  if (!state.categories.some((c) => c.name === "Salaires")) state.categories.push({ id: uid(), name: "Salaires", nature: "charge", sortIndex: state.categories.length });
  const inv = {
    id: uid(), title: `Salaire ${monthLabel(sal.month)} — ${salName(sal)}`, reference: "", direction: "depense",
    status: sal.status === "paye" ? "payee" : "aPayer", amount: salTotal(sal), vatRate: 0,
    startDate: (sal.month || new Date().toISOString().slice(0, 7)) + "-01", hasDueDate: false, dueDate: "",
    paymentDate: sal.status === "paye" ? (sal.paymentDate || (sal.month + "-01")) : "",
    companyId: sal.companyId || null, contactId: sal.contactId || null, categoryName: "Salaires",
    payMode: "compte", accountId: sal.accountId || null, associateId: null, salaryId: sal.id
  };
  state.invoices.push(inv); sal.invoiceId = inv.id;
  return true;
}

// ----------------------------- Tableau de bord -----------------------------
function renderDashboard() {
  const now = new Date();
  // Chiffre d'affaires : les factures émises, pas les encaissements du relevé qui les règlent.
  const caFacture = sumAmount(recettes().filter((v) => (v.status === "emise" || v.status === "payee") && cdrEstProduit(v)));
  const caEncaisse = sumAmount(recettes().filter((v) => v.status === "payee" && cdrEstProduit(v)));
  const caAEmettre = sumAmount(recettes().filter((v) => v.status === "aEmettre"));
  const produits = sumLines(cdrLinesIn("produit", 0, 0));
  const charges = sumLines(cdrLinesIn("charge", 0, 0));   // achats immobilisés : par leurs dotations
  const overdue = recettes().filter((v) => v.status !== "payee" && invCashDate(v) < now);
  const toPay = depenses().filter((v) => v.status !== "payee");
  const missionsEnCours = state.missions.filter((m) => m.statusCode === "enCours").length;
  const card = (title, value, sub, color) => `<div class="card" style="background:${color}1f">
    <div class="timer" style="font-size:21px;font-weight:700;color:${color}">${value}</div>
    <div style="margin-top:2px">${title}</div>${sub ? `<div class="muted" style="font-size:12px">${sub}</div>` : ""}</div>`;
  const grid = (items) => `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px">${items}</div>`;
  const alerts = [];
  if (overdue.length) alerts.push(`${overdue.length} facture(s) client en retard · ${euros(overdue.reduce((t, v) => t + invTTC(v), 0))}`);
  if (toPay.length) alerts.push(`${toPay.length} facture(s) fournisseur à payer · ${euros(toPay.reduce((t, v) => t + invTTC(v), 0))}`);
  return `<div class="toolbar"><div class="page-title grow" style="margin:0">Tableau de bord</div>
      <button class="btn secondary small" data-export-dashboard>${icon("file-text")} Exporter (PDF)</button></div>
    ${renderTodo()}${renderBrief()}
    <div class="section-h">Activité (HT)</div>
    ${grid(card("CA facturé", euros(caFacture), "émises + payées", "#18c1d8") + card("CA encaissé", euros(caEncaisse), "payées", "#4dc8bb") + card("CA à émettre", euros(caAEmettre), "en attente", "#c3d679") + card("Résultat à date", euros(produits - charges), "produits − charges", produits - charges >= 0 ? "#4dc8bb" : "#d23c3c"))}
    <div class="section-h">Trésorerie consolidée (TTC)</div>
    ${grid(card("Disponible", euros(treasuryNow(now)), "aujourd'hui", "#4dc8bb") + card("Prév. 30 j", euros(treasuryProjected(now, 30)), "", "#a2d28c") + card("Prév. 60 j", euros(treasuryProjected(now, 60)), "", "#a2d28c") + card("Prév. 90 j", euros(treasuryProjected(now, 90)), "", "#a2d28c"))}
    <div class="section-h">À traiter</div>
    ${grid(card("Clients en retard", String(overdue.length), euros(overdue.reduce((t, v) => t + invTTC(v), 0)), overdue.length ? "#d23c3c" : "#4dc8bb") + card("Fournisseurs à payer", String(toPay.length), euros(toPay.reduce((t, v) => t + invTTC(v), 0)), "#e9db65") + card("Projets en cours", String(missionsEnCours), "", "#18c1d8") + card("Sociétés", String(state.companies.length), `${state.contacts.length} contacts`, "#18c1d8"))}
    ${alerts.length ? `<div class="section-h">Alertes</div><div class="card">${alerts.map((a) => `<div style="padding:4px 0">⚠️ ${esc(a)}</div>`).join("")}</div>` : ""}
    <div class="section-h">Trésorerie prévisionnelle (90 jours)</div>
    <div class="card">${svgLineChart(Array.from({ length: 19 }, (_, i) => ({ x: i * 5, y: treasuryProjected(now, i * 5) })), { color: "#18c1d8", xTicks: [{ x: 0, label: "auj." }, { x: 30, label: "30j" }, { x: 60, label: "60j" }, { x: 90, label: "90j" }] })}</div>
    <div class="section-h">Évolution du CA (12 mois, HT)</div>
    <div class="card">${svgBarChart(last12MonthsCA().map((a) => ({ label: a.label, value: a.value })), { color: "#4dc8bb" })}</div>`;
}

// ----------------------------- Temps -----------------------------
// Période affichée dans l'onglet Temps : semaine ou mois, navigables.
let timeTab = "semaine";
let timeRef = todayISO();   // date de référence (un jour de la semaine / du mois affiché)
let timeProject = null;     // projet ouvert dans Temps : détail jour par jour sur la période
// Éléments d'un projet ayant du temps sur la période, groupés par jour.
function timeDetail(m, start, end) {
  const days = {};
  (m.entries || []).forEach((e) => {
    const d = e.date ? new Date(e.date + "T12:00:00") : null; if (!d || d < start || d >= end) return;
    const s = entryElapsed(e); if (s <= 0) return;
    (days[e.date] = days[e.date] || { date: e.date, total: 0, items: [] }).items.push({ e, s }); days[e.date].total += s;
  });
  return Object.values(days).sort((a, b) => b.date.localeCompare(a.date)).map((d) => { d.items.sort((a, b) => (b.e.createdAt || 0) - (a.e.createdAt || 0)); return d; });
}
function renderTimeProject(r) {
  const m = state.missions.find((x) => x.id === timeProject);
  if (!m) { timeProject = null; return ""; }
  const days = timeDetail(m, r.start, r.end), total = days.reduce((t, d) => t + d.total, 0);
  const dayLabel = (d) => new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const item = ({ e, s }) => `<div class="tm-item"><span class="tm-kind">${kindMeta(e.kind).ic}</span>
      <div class="grow" style="min-width:0"><div>${esc(e.title || kindMeta(e.kind).label)}${e.timerStartedAt ? ' <span class="run-dot" title="Chronomètre en cours"></span>' : ""}</div>
        ${e.content ? `<div class="muted" style="font-size:12px;white-space:pre-wrap">${esc(String(e.content).slice(0, 300))}${String(e.content).length > 300 ? "…" : ""}</div>` : ""}
        ${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener" style="font-size:12px">${icon("external")} lien</a>` : ""}</div>
      <span class="timer tm-val">${fmtDuration(s)}</span></div>`;
  return `<button class="back" data-time-back>‹ ${r.kind === "mois" ? "Mois" : r.kind === "annee" ? "Année" : "Semaine"}</button>
    <div class="card"><div class="inline"><strong class="grow">${esc(m.title || "Sans titre")}</strong><span class="timer" style="color:var(--primary);font-size:19px">${fmtDuration(total)}</span></div>
      <div class="muted" style="font-size:13px;margin-top:4px;text-transform:capitalize">${esc(r.label)}</div>
      <div style="margin-top:8px"><button class="btn ghost small" data-open-mission="${m.id}">Ouvrir le projet</button></div></div>
    ${days.length ? days.map((d) => `<div class="section-h" style="text-transform:capitalize">${esc(dayLabel(d.date))} <span class="muted">· ${fmtDuration(d.total)}</span></div><div class="card" style="padding:4px 12px">${d.items.map(item).join("")}</div>`).join("")
      : '<div class="card muted">Aucun temps sur ce projet pour cette période.</div>'}`;
}
const iso = localISO;
// Renvoie la période courante : bornes, libellé, et si elle contient aujourd'hui.
function timeRange() {
  const ref = new Date(timeRef + "T12:00:00");
  if (timeTab === "annee") {   // v160 : année civile
    const start = new Date(ref.getFullYear(), 0, 1), end = new Date(ref.getFullYear() + 1, 0, 1);
    return { start, end, label: String(ref.getFullYear()), sub: "Année civile · janvier → décembre", kind: "annee" };
  }
  if (timeTab === "mois") {
    const start = new Date(ref.getFullYear(), ref.getMonth(), 1);
    const end = new Date(ref.getFullYear(), ref.getMonth() + 1, 1);
    const label = start.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
    return { start, end, label, sub: "Mois complet", kind: "mois" };
  }
  const { start, end } = weekInterval(ref);
  return {
    start, end,
    label: `${fmtDate(iso(start))} → ${fmtDate(iso(new Date(end - 86400000)))}`,
    sub: "Semaine · lundi → dimanche", kind: "semaine"
  };
}
// Temps par mission sur une période.
function timeBreakdown(start, end) {
  let total = 0; const per = [];
  state.missions.forEach((m) => {
    let s = 0;
    (m.entries || []).forEach((e) => { const d = e.date ? new Date(e.date + "T12:00:00") : null; if (d && d >= start && d < end) s += entryElapsed(e); });
    if (s > 0) { per.push({ id: m.id, title: m.title || "Sans titre", s }); total += s; }
  });
  per.sort((a, b) => b.s - a.s);
  return { total, per };
}
// Découpage d'un mois en semaines (lundi → dimanche) pour la répartition.
function weeksOf(start, end) {
  const out = [];
  let cur = weekInterval(start).start;
  while (cur < end) {
    const wEnd = new Date(cur); wEnd.setDate(cur.getDate() + 7);
    const from = cur < start ? start : cur, to = wEnd > end ? end : wEnd;
    const { total } = timeBreakdown(from, to);
    out.push({ from: new Date(from), to: new Date(to), total });
    cur = wEnd;
  }
  return out;
}
// ----------------------------- Congés (compteur d'heures) -----------------------------
// Règles : +CRÉDIT MENSUEL le 1er de chaque mois ; en fin de semaine, l'écart entre
// les heures travaillées et le quota hebdomadaire est crédité (ou débité).
// Seules les semaines TERMINÉES sont comptées : la semaine en cours est affichée
// à part, en projection, pour ne pas afficher un solde faussement négatif.
function defaultLeave() {
  return { startMonth: new Date().toISOString().slice(0, 7), initialBalance: 0, monthlyCredit: 20, weeklyQuota: 40, hoursPerDay: 8, adjustments: [] };
}
const leaveCfg = () => Object.assign(defaultLeave(), state.leave || {});
// Format signé : 62h30, −32h, +2h30
function fmtH(h) {
  const sign = h < 0 ? "−" : (h > 0 ? "+" : "");
  const a = Math.abs(h), hh = Math.floor(a + 1e-9), mm = Math.round((a - hh) * 60);
  return sign + (mm ? `${hh}h${String(mm).padStart(2, "0")}` : `${hh}h`);
}
const fmtDays = (h, perDay) => (h / (perDay || 8)).toFixed(2).replace(".", ",") + " j";
// Heures travaillées sur un intervalle (d'après l'historique des missions).
function workedHours(start, end) { return timeBreakdown(start, end).total / 3600; }
// Journal chronologique des mouvements, avec solde courant.
function leaveLedger() {
  const cfg = leaveCfg();
  const moves = [];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const ref = new Date(cfg.startMonth + "-01T12:00:00");
  if (isNaN(ref)) return { moves: [], balance: cfg.initialBalance, cfg, current: null };
  // 1er du mois de départ, à minuit (les bornes de semaine le sont aussi :
  // comparer midi et minuit ferait sauter la première semaine).
  const first = new Date(ref.getFullYear(), ref.getMonth(), 1);

  // Crédits mensuels : le 1er de chaque mois, du mois de départ au mois courant.
  const cur = new Date(first);
  while (cur <= today) {
    moves.push({ date: iso(new Date(cur.getFullYear(), cur.getMonth(), 1)), kind: "credit",
      label: `Crédit mensuel — ${cur.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}`, delta: cfg.monthlyCredit });
    cur.setMonth(cur.getMonth() + 1);
  }
  // Régularisations hebdomadaires : semaines entièrement écoulées.
  // Si le mois commence en milieu de semaine, on ignore cette semaine incomplète
  // (elle déborderait sur le mois précédent).
  let w = weekInterval(first).start;
  if (w < first) w.setDate(w.getDate() + 7);
  while (true) {
    const wEnd = new Date(w); wEnd.setDate(w.getDate() + 7);
    if (wEnd > today) break;                       // semaine non terminée : on s'arrête
    const worked = workedHours(w, wEnd);
    moves.push({ date: iso(new Date(wEnd.getTime() - 86400000)), kind: "semaine",
      label: `Semaine du ${fmtDate(iso(w))} — ${fmtH(worked).replace(/^\+/, "")} travaillées`,
      delta: worked - cfg.weeklyQuota, worked });
    w = wEnd;
  }
  // Ajustements manuels.
  (cfg.adjustments || []).forEach((a) => moves.push({ date: a.date, kind: "ajust", label: a.note || "Ajustement", delta: Number(a.hours) || 0, id: a.id }));

  moves.sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.kind === "credit" ? -1 : 1));
  let bal = Number(cfg.initialBalance) || 0;
  moves.forEach((m) => { bal += m.delta; m.balance = bal; });

  // Semaine en cours (non encore régularisée) : projection.
  const cw = weekInterval(new Date());
  const current = { start: cw.start, end: cw.end, worked: workedHours(cw.start, cw.end) };
  current.delta = current.worked - cfg.weeklyQuota;
  return { moves, balance: bal, cfg, current };
}
function renderLeave() {
  const { moves, balance, cfg, current } = leaveLedger();
  const rows = [...moves].reverse().slice(0, 80).map((m) => {
    const col = m.delta >= 0 ? "var(--positive)" : "#d23c3c";
    return `<tr><td style="white-space:nowrap">${esc(fmtDate(m.date))}</td>
      <td>${esc(m.label)}</td>
      <td class="num" style="color:${col};font-weight:600">${esc(fmtH(m.delta))}</td>
      <td class="num">${esc(fmtH(m.balance).replace(/^\+/, ""))}</td></tr>`;
  }).join("");
  return `<div class="card" style="background:rgba(24,193,216,.08)">
      <div class="inline"><strong class="grow">Solde de congés</strong>
        <strong style="color:${balance >= 0 ? "var(--positive)" : "#d23c3c"};font-size:23px">${esc(fmtH(balance).replace(/^\+/, ""))}</strong></div>
      <div class="muted" style="font-size:13px;margin-top:2px">soit ${esc(fmtDays(balance, cfg.hoursPerDay))} · ${cfg.monthlyCredit}h créditées le 1er de chaque mois · quota ${cfg.weeklyQuota}h/semaine</div></div>
    <div class="card" style="margin-top:10px">
      <div class="inline"><span class="grow">Semaine en cours <span class="muted" style="font-size:13px">(pas encore régularisée)</span></span>
        <span class="timer">${esc(fmtH(current.worked).replace(/^\+/, ""))} / ${cfg.weeklyQuota}h</span></div>
      <div class="muted" style="font-size:13px;margin-top:3px">À la clôture de la semaine : <strong style="color:${current.delta >= 0 ? "var(--positive)" : "#d23c3c"}">${esc(fmtH(current.delta))}</strong> → solde prévisionnel ${esc(fmtH(balance + current.delta).replace(/^\+/, ""))}</div></div>
    <div class="toolbar" style="margin-top:14px"><span class="grow"></span>
      <button class="btn secondary small" data-leave-adjust>+ Ajustement</button>
      <button class="btn secondary small" data-leave-settings>⚙︎ Paramètres</button></div>
    <div class="section-h">Journal des mouvements</div>
    <div class="card" style="padding:8px"><div style="overflow-x:auto"><table class="bank-table">
      <thead><tr><th>Date</th><th>Mouvement</th><th class="num">Variation</th><th class="num">Solde</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="4">Aucun mouvement. Vérifie le mois de départ dans les paramètres.</td></tr>'}</tbody></table></div>
      ${moves.length > 80 ? `<div class="muted" style="font-size:12px;margin-top:6px">80 mouvements les plus récents sur ${moves.length}.</div>` : ""}</div>
    <div class="muted" style="font-size:12px;margin-top:10px;line-height:1.5">⚠️ Une semaine sans temps saisi est comptée comme une semaine non travaillée (−${cfg.weeklyQuota}h). Règle le <strong>mois de départ</strong> sur le début réel de ton suivi pour éviter des débits sur des semaines non pointées.</div>`;
}
function leaveSettings() {
  const cfg = leaveCfg();
  showModal(`<div class="modal-head"><strong class="grow">Paramètres des congés</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <label class="field"><span>Mois de départ du suivi</span><input type="month" id="lvStart" value="${esc(cfg.startMonth)}"/></label>
    <label class="field"><span>Solde initial (heures)</span><input type="number" step="0.5" id="lvInit" value="${cfg.initialBalance}"/></label>
    <label class="field"><span>Crédit mensuel (heures)</span><input type="number" step="0.5" id="lvCredit" value="${cfg.monthlyCredit}"/></label>
    <label class="field"><span>Quota hebdomadaire (heures)</span><input type="number" step="0.5" id="lvQuota" value="${cfg.weeklyQuota}"/></label>
    <label class="field"><span>Heures par jour (conversion en jours)</span><input type="number" step="0.5" id="lvDay" value="${cfg.hoursPerDay}"/></label>
    <div class="inline" style="margin-top:12px"><button class="btn" id="lvSave">Enregistrer</button></div>`);
  document.querySelector("[data-modal-close]").onclick = closeModal;
  document.getElementById("lvSave").onclick = () => {
    state.leave = Object.assign(leaveCfg(), {
      startMonth: document.getElementById("lvStart").value || cfg.startMonth,
      initialBalance: parseFloat(document.getElementById("lvInit").value) || 0,
      monthlyCredit: parseFloat(document.getElementById("lvCredit").value) || 0,
      weeklyQuota: parseFloat(document.getElementById("lvQuota").value) || 40,
      hoursPerDay: parseFloat(document.getElementById("lvDay").value) || 8
    });
    save(); closeModal(); render();
  };
}
function leaveAdjust() {
  showModal(`<div class="modal-head"><strong class="grow">Ajustement manuel</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <div class="muted" style="font-size:13px;margin-bottom:8px">Pour une correction ou un congé non reflété par le temps saisi. Valeur négative = débit.</div>
    <label class="field"><span>Date</span><input type="date" id="ajDate" value="${todayISO()}"/></label>
    <label class="field"><span>Heures (+ ou −)</span><input type="number" step="0.5" id="ajH" value="0"/></label>
    <label class="field"><span>Libellé</span><input id="ajNote" placeholder="Ex. Congé posé, régularisation…"/></label>
    <div class="inline" style="margin-top:12px"><button class="btn" id="ajSave">Enregistrer</button></div>`);
  document.querySelector("[data-modal-close]").onclick = closeModal;
  document.getElementById("ajSave").onclick = () => {
    const cfg = leaveCfg();
    cfg.adjustments = (cfg.adjustments || []).concat([{ id: uid(), date: document.getElementById("ajDate").value || todayISO(), hours: parseFloat(document.getElementById("ajH").value) || 0, note: document.getElementById("ajNote").value }]);
    state.leave = cfg; save(); closeModal(); render();
  };
}

function renderTime() {
  const r = timeRange();
  const { total, per } = timeBreakdown(r.start, r.end);
  const tabs = [["semaine", "Semaine"], ["mois", "Mois"], ["annee", "Année"], ["conges", "Congés"]]
    .map(([id, lbl]) => `<button class="chip ${timeTab === id ? "active" : ""}" data-ttab="${id}">${lbl}</button>`).join("");
  if (timeTab === "conges") {
    return `<div class="toolbar"><div class="page-title grow" style="margin:0">Temps</div></div>
      <div class="chip-row" style="margin-bottom:12px">${tabs}</div>${renderLeave()}`;
  }
  const bar = (s) => {
    const pct = total > 0 ? Math.round((s / total) * 100) : 0;
    return `<div class="tm-bar"><div style="width:${pct}%"></div></div><span class="tm-pct">${pct}%</span>`;
  };
  const rows = per.length
    ? per.map((p) => `<div class="tm-row tm-click" data-time-project="${p.id}" title="Voir le détail jour par jour"><span class="tm-name">${esc(p.title)}</span>${bar(p.s)}<span class="timer tm-val">${fmtDuration(p.s)}</span><span class="muted">›</span></div>`).join("")
    : `<div class="muted">Aucun temps sur cette période.</div>`;
  let weekly = "";
  if (r.kind === "mois") {
    const ws = weeksOf(r.start, r.end).filter((w) => w.total > 0);
    weekly = `<div class="section-h">Par semaine</div><div class="card">${
      ws.length ? ws.map((w) => `<div class="tm-row"><span class="tm-name">${esc(fmtDate(iso(w.from)))} → ${esc(fmtDate(iso(new Date(w.to - 86400000))))}</span>${bar(w.total)}<span class="timer tm-val">${fmtDuration(w.total)}</span></div>`).join("")
        : '<div class="muted">—</div>'}</div>`;
  }
  // v160 : vue annuelle, projets × mois (heures) et courbe des mois.
  let yearly = "";
  if (r.kind === "annee") {
    const y = r.start.getFullYear();
    const months = Array.from({ length: 12 }, (_, i) => ({ i, start: new Date(y, i, 1), end: new Date(y, i + 1, 1), short: new Date(y, i, 1).toLocaleDateString("fr-FR", { month: "short" }).replace(".", "") }));
    const perMonth = months.map((mo) => timeBreakdown(mo.start, mo.end));
    const hrs = (sec) => sec > 0 ? (sec / 3600).toFixed(1).replace(".", ",").replace(/,0$/, "") : "";
    const body = per.map((p) => { const cells = perMonth.map((pm) => { const x = pm.per.find((q) => q.id === p.id); return `<td class="num">${hrs(x ? x.s : 0)}</td>`; }).join(""); return `<tr><th class="tm-mx-name"><span class="tm-click" data-time-project="${p.id}" title="Détail jour par jour">${esc(p.title)}</span></th>${cells}<td class="num tm-mx-total">${hrs(p.s)}</td></tr>`; }).join("");
    const foot = `<tr class="tm-mx-foot"><th class="tm-mx-name">Total</th>${perMonth.map((pm) => `<td class="num">${hrs(pm.total)}</td>`).join("")}<td class="num tm-mx-total">${hrs(total)}</td></tr>`;
    const chart = svgBarChart(months.map((mo, i) => ({ label: mo.short, value: Math.round(perMonth[i].total / 360) / 10 })), { color: "#18c1d8" });
    const nbMois = perMonth.filter((pm) => pm.total > 0).length;
    yearly = `<div class="section-h">Par mois <span class="muted">(heures${nbMois ? ` · moyenne ${fmtDuration(total / nbMois)} sur ${nbMois} mois actif${nbMois > 1 ? "s" : ""}` : ""})</span></div><div class="card">${chart}</div>
      <div class="section-h">Projets × mois <span class="muted">(heures)</span></div>
      <div class="card tm-mx-wrap"><table class="tm-mx"><thead><tr><th class="tm-mx-name">Projet</th>${months.map((mo) => `<th class="num">${esc(mo.short)}</th>`).join("")}<th class="num tm-mx-total">Année</th></tr></thead><tbody>${body || `<tr><td colspan="14" class="muted" style="text-align:center;padding:14px">Aucun temps cette année.</td></tr>`}</tbody>${per.length ? `<tfoot>${foot}</tfoot>` : ""}</table></div>`;
  }
  const moyenne = (r.kind === "mois" || r.kind === "annee") && per.length
    ? `<div class="muted" style="font-size:12px;margin-top:6px">${per.length} projet(s) · moyenne ${fmtDuration(total / per.length)} par projet</div>` : "";
  const head = `<div class="toolbar"><div class="page-title grow" style="margin:0">Temps</div>
      <button class="btn secondary small" data-export-temps-csv>${icon("download")} CSV</button>
      <button class="btn secondary small" data-export-temps-pdf>${icon("file-text")} PDF</button></div>
    <div class="chip-row" style="margin-bottom:12px">${tabs}</div>
    <div class="toolbar">
      <button class="btn ghost small" data-time-nav="-1" title="Période précédente">‹</button>
      <div class="grow" style="text-align:center">
        <div class="muted" style="font-size:13px">${esc(r.sub)}</div>
        <strong style="text-transform:capitalize">${esc(r.label)}</strong></div>
      <button class="btn ghost small" data-time-nav="1" title="Période suivante">›</button>
      <button class="btn secondary small" data-time-now>${r.kind === "mois" ? "Ce mois" : r.kind === "annee" ? "Cette année" : "Cette semaine"}</button></div>`;
  if (timeProject) { const det = renderTimeProject(r); if (det) return head + det; }
  return head + `<div class="card"><div class="inline"><strong class="grow">Temps total</strong>
      <span class="timer" style="color:var(--primary);font-size:19px">${fmtDuration(total)}</span></div>${moyenne}</div>
    ${yearly}
    <div class="section-h">Par projet</div><div class="card">${rows}</div>
    ${weekly}`;
}
function weekInterval(date) { const d = new Date(date); d.setHours(0, 0, 0, 0); const day = (d.getDay() + 6) % 7; const start = new Date(d); start.setDate(d.getDate() - day); const end = new Date(start); end.setDate(start.getDate() + 7); return { start, end }; }

// ----------------------------- Tâches -----------------------------
function missionSelect(bind, current) {
  const opts = ['<option value="">Aucun projet</option>'].concat(
    sortedMissions().map((m) => `<option value="${m.id}" ${m.id === current ? "selected" : ""}>${esc(m.title || "Sans titre")}</option>`)
  ).join("");
  return `<select data-bind="${bind}">${opts}</select>`;
}
const taskStatusLabel = (c) => (TASK_STATUSES.find((s) => s.code === c) || TASK_STATUSES[0]).label;
// Nombre de jours (arrondi) entre aujourd'hui et une date ISO (négatif = passé).
function daysUntil(due) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const d = new Date(due + "T00:00:00");
  return Math.round((d - today) / 86400000);
}
// Couleur d'échéance : plus la deadline approche, plus on descend le disque
// chromatique du cyan (lointain) vers le rouge (imminent). HORIZON = jours au-delà
// desquels la tâche est considérée « lointaine » (couleur la plus froide).
const DEADLINE_HORIZON = 21;
function deadlineColor(days) {
  if (days <= 0) return "hsl(0,85%,45%)"; // échéance atteinte ou dépassée → rouge
  const t = Math.min(days / DEADLINE_HORIZON, 1); // 0 = imminent, 1 = lointain
  const hue = Math.round(t * 190); // 0° rouge → 190° cyan (rouge→orange→jaune→vert→cyan)
  return `hsl(${hue},80%,45%)`;
}
function deadlineInfo(due, done) {
  if (!due) return { color: "var(--line)", label: "Sans échéance", muted: true };
  const days = daysUntil(due);
  if (done) return { color: "var(--line)", label: `Échéance ${fmtDate(due)}`, muted: true };
  let label;
  if (days < 0) label = `En retard de ${-days} j · ${fmtDate(due)}`;
  else if (days === 0) label = `Aujourd'hui · ${fmtDate(due)}`;
  else if (days === 1) label = `Demain (J-1) · ${fmtDate(due)}`;
  else label = `J-${days} · ${fmtDate(due)}`;
  return { color: deadlineColor(days), label, muted: false };
}
// Tâches d'une colonne, classées par échéance croissante (sans échéance en dernier).
function tasksOf(code) {
  return state.tasks.filter((t) => (t.status || "aFaire") === code)
    .sort((a, b) => (a.dueDate || "9999-12-31").localeCompare(b.dueDate || "9999-12-31") || (a.createdAt || 0) - (b.createdAt || 0));
}
let taskFilter = { q: "", mission: "", priority: "", label: "", assignee: "" };
function taskMatchesFilter(t) {
  const f = taskFilter;
  if (f.mission === "__none" ? !!t.missionId : (f.mission && (t.missionId || "") !== f.mission)) return false;
  if (f.priority && (t.priority || "moyenne") !== f.priority) return false;
  if (f.label && taskLabels(t).indexOf(f.label) === -1) return false;
  if (f.assignee && (t.assignee || "") !== f.assignee) return false;
  if (f.q) { const q = noAccents(f.q); if (noAccents([t.key, t.title, t.notes, taskLabels(t).join(" ")].join(" ")).indexOf(q) === -1) return false; }
  return true;
}
// ---- Vue backlog (façon Jira) : projets à gauche, tickets groupés par semaine d'échéance à droite ----
const TASK_VIEW_KEY = "op01_tasks_view";
let taskViewMode = (() => { try { return localStorage.getItem(TASK_VIEW_KEY) || "backlog"; } catch (e) { return "backlog"; } })();
let blSelected = {};                 // id → true (sélection multiple)
const blCollapsed = {};              // groupe → replié
const PROJECT_COLORS = ["#2563eb", "#7c3aed", "#d98c2b", "#16a34a", "#dc2626", "#0891b2", "#9333ea", "#ca8a04", "#059669", "#e11d48"];
function projectColor(mid) { const i = sortedMissions().findIndex((m) => m.id === mid); return i < 0 ? "#8e8e93" : PROJECT_COLORS[i % PROJECT_COLORS.length]; }
const initialsOf = (name) => String(name || "").trim().split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase() || "—";
const shortDate = (iso) => iso ? new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "";
function backlogGroups(tasks) {
  const today = todayISO(), wk = weekInterval(new Date()), curMon = localISO(wk.start);
  const groups = {}; const order = [];
  const put = (key, label, sub, t, rank) => { if (!groups[key]) { groups[key] = { key, label, sub, items: [], rank }; order.push(key); } groups[key].items.push(t); };
  tasks.forEach((t) => {
    const done = taskDone(t);
    if (!t.dueDate) { put(done ? "fini" : "backlog", done ? "Terminées sans échéance" : "Backlog", done ? "" : "sans échéance", t, done ? 900 : 800); return; }
    if (!done && t.dueDate < today) { put("retard", "En retard", "à replanifier", t, 0); return; }
    const w = weekInterval(new Date(t.dueDate + "T12:00:00")), mon = localISO(w.start);
    if (mon < curMon) { if (!done) put("retard", "En retard", "à replanifier", t, 0); return; }   // terminées des semaines passées : hors backlog
    const end = new Date(w.end); end.setDate(end.getDate() - 1);
    const n = Math.round((w.start - wk.start) / 6048e5);
    put("s" + mon, n === 0 ? "Cette semaine" : n === 1 ? "Semaine prochaine" : `Semaine du ${shortDate(mon)}`, `${shortDate(mon)} – ${shortDate(localISO(end))}`, t, 1 + n);
  });
  return order.map((k) => groups[k]).sort((a, b) => a.rank - b.rank).map((g) => Object.assign(g, { items: sortTasks(g.items).sort((a, b) => (taskDone(a) - taskDone(b))) }));
}
function renderTaskBacklog(all, opts) {
  opts = opts || {};
  all = all || state.tasks.filter(taskMatchesFilter);
  const groups = backlogGroups(all);
  const selN = Object.keys(blSelected).filter((id) => state.tasks.some((t) => t.id === id)).length;
  const row = (t) => {
    const done = taskDone(t), m = t.missionId ? findMission(t.missionId) : null, pr = taskPriority(t), late = !done && t.dueDate && t.dueDate < todayISO();
    const blk = taskBlockers(t);
    return `<div class="bl-row ${done ? "done" : ""}" data-bl-row="${t.id}">
      <input type="checkbox" data-bl-sel="${t.id}" ${blSelected[t.id] ? "checked" : ""}/>
      <span class="tk-key">${esc(t.key || "")}</span>
      <span class="bl-title grow" data-open-task="${t.id}" title="Ouvrir la fiche">${t.parentId ? "↳ " : ""}${t.type === "jalon" ? "◆ " : ""}${esc(t.title || "Sans titre")}${blk.length ? ` <span class="tk-blocked" title="Bloquée par ${esc(blk.map((b) => b.key || b.title).join(", "))}">🔒</span>` : ""}${subtasksOf(t).length ? ` <span class="muted" style="font-size:12px">☰ ${subtasksOf(t).filter(taskDone).length}/${subtasksOf(t).length}</span>` : ""}</span>
      ${opts.noPanel ? (t.section ? `<span class="bl-proj" style="--pc:#8e8e93" title="Section">${esc(t.section)}</span>` : "") : m ? `<span class="bl-proj" style="--pc:${projectColor(m.id)}" title="${esc(m.title)}">${esc(m.title)}</span>` : `<span class="bl-proj muted" style="--pc:#8e8e93">Sans projet</span>`}
      <select class="bl-status ${t.status || "aFaire"}" data-task-status="${t.id}">${TASK_STATUSES.map((st) => `<option value="${st.code}" ${(t.status || "aFaire") === st.code ? "selected" : ""}>${st.label}</option>`).join("")}</select>
      <span class="bl-due ${late ? "late" : ""}"><input type="date" data-taskdue="${t.id}" value="${esc(t.dueDate || "")}" title="Échéance"/>${late ? `<span class="bl-late">⚠ ${esc(shortDate(t.dueDate))}</span>` : ""}</span>
      <span class="bl-est" title="Estimation">${t.estimationMin ? esc(fmtEstim(t.estimationMin)) : ""}</span>
      <span class="bl-pr" style="color:${pr[2]}" title="Priorité ${pr[1]}">${pr[0] === "haute" ? "⏫" : pr[0] === "basse" ? "⏬" : "="}</span>
      <span class="bl-who" title="${esc(t.assignee || "Moi")}">${esc(initialsOf(t.assignee || "Moi"))}</span>
    </div>`;
  };
  const counts = (items) => { const c = { aFaire: 0, enCours: 0, termine: 0 }; items.forEach((t) => { const st = t.status || "aFaire"; c[st === "termine" ? "termine" : st === "enCours" ? "enCours" : "aFaire"]++; }); return `<span class="bl-cnt c1" title="À faire / en attente">${c.aFaire}</span><span class="bl-cnt c2" title="En cours">${c.enCours}</span><span class="bl-cnt c3" title="Terminées">${c.termine}</span>`; };
  const list = groups.length ? groups.map((g) => `<div class="bl-group">
      <div class="bl-ghead"><button class="btn ghost small" data-bl-toggle="${g.key}">${blCollapsed[g.key] ? "›" : "⌄"}</button><strong>${esc(g.label)}</strong><span class="muted">${esc(g.sub)}${g.sub ? " · " : ""}${g.items.length} ticket${g.items.length > 1 ? "s" : ""}</span><span class="grow"></span>${counts(g.items)}</div>
      ${blCollapsed[g.key] ? "" : `<div class="bl-list">${g.items.map(row).join("")}</div>`}</div>`).join("") : '<div class="center-empty">Aucune tâche ne correspond.</div>';
  // Panneau projets (« epics »)
  const open = (m) => projectTasks(m).filter((t) => !taskDone(t)).length;
  const missions = sortedMissions().filter((m) => m.statusCode !== "terminee" || projectTasks(m).some((t) => !taskDone(t)));
  const panel = `<div class="bl-panel card">
      <div class="inline" style="margin-bottom:6px"><strong class="grow">Projets</strong>${taskFilter.mission ? `<button class="btn ghost small" data-bl-mission="">Tous</button>` : ""}</div>
      ${missions.map((m) => { const p = projectProgress(m); return `<div class="bl-epic ${taskFilter.mission === m.id ? "active" : ""}" data-bl-mission="${m.id}"><div class="inline" style="gap:6px"><span class="bl-dot" style="background:${projectColor(m.id)}"></span><span class="grow bl-epic-t">${esc(m.title || "Sans titre")}</span><span class="muted" style="font-size:12px">${open(m)}</span></div>${p != null ? `<div class="pm-bar"><div class="pm-bar-fill" style="width:${p}%"></div></div>` : ""}</div>`; }).join("")}
      <div class="bl-epic ${taskFilter.mission === "__none" ? "active" : ""}" data-bl-mission="__none"><div class="inline" style="gap:6px"><span class="bl-dot" style="background:#8e8e93"></span><span class="grow bl-epic-t muted">Sans projet</span><span class="muted" style="font-size:12px">${state.tasks.filter((t) => !t.missionId && !taskDone(t)).length}</span></div></div>
    </div>`;
  const bulk = selN ? `<div class="bl-bulk card"><strong>${selN} sélectionnée${selN > 1 ? "s" : ""}</strong>
      <select data-bl-bulk="status"><option value="">Statut…</option>${TASK_STATUSES.map((st) => `<option value="${st.code}">${st.label}</option>`).join("")}</select>
      <input type="date" data-bl-bulk="dueDate" title="Échéance"/>
      <select data-bl-bulk="missionId"><option value="">Projet…</option>${sortedMissions().map((m) => `<option value="${m.id}">${esc(m.title || "Sans titre")}</option>`).join("")}</select>
      <select data-bl-bulk="priority"><option value="">Priorité…</option>${TASK_PRIORITIES.map((x) => `<option value="${x[0]}">${x[1]}</option>`).join("")}</select>
      <span class="grow"></span><button class="btn ghost small" data-bl-bulk-clear>Désélectionner</button><button class="btn danger small" data-bl-bulk-del>Supprimer</button></div>` : "";
  if (opts.noPanel) return `${bulk}${list}`;
  return `<div class="bl-grid">${panel}<div class="bl-main">${bulk}${list}</div></div>`;
}
// Barre de filtres des tâches (clé, intitulé, notes · projet · priorité · étiquette · personne).
// opts.scope : liste de tâches servant à proposer étiquettes et personnes ; opts.noMission : sans le choix du projet.
function taskFiltersHtml(opts) {
  opts = opts || {};
  const scope = opts.scope || state.tasks;
  const labelsAll = {}; scope.forEach((t) => taskLabels(t).forEach((l) => { labelsAll[l] = 1; }));
  const assignees = {}; scope.forEach((t) => { if (t.assignee) assignees[t.assignee] = 1; });
  const opt = (list, cur, all) => `<option value="">${all}</option>` + list.map(([v, l]) => `<option value="${esc(v)}" ${cur === v ? "selected" : ""}>${esc(l)}</option>`).join("");
  const active = taskFilter.q || (!opts.noMission && taskFilter.mission) || taskFilter.priority || taskFilter.label || taskFilter.assignee;
  return `<div class="filterbar tk-filters">
      <input type="search" data-tkf="q" value="${esc(taskFilter.q)}" placeholder="Rechercher (clé, intitulé, notes…)"/>
      ${opts.noMission ? "" : `<select data-tkf="mission">${opt(sortedMissions().map((m) => [m.id, m.title || "Sans titre"]), taskFilter.mission, "Tous les projets")}</select>`}
      <select data-tkf="priority">${opt(TASK_PRIORITIES.map((p) => [p[0], p[1]]), taskFilter.priority, "Toutes priorités")}</select>
      ${Object.keys(labelsAll).length ? `<select data-tkf="label">${opt(Object.keys(labelsAll).sort().map((l) => [l, l]), taskFilter.label, "Toutes étiquettes")}</select>` : ""}
      ${Object.keys(assignees).length ? `<select data-tkf="assignee">${opt(Object.keys(assignees).sort().map((l) => [l, l]), taskFilter.assignee, "Tout le monde")}</select>` : ""}
      ${active ? `<button class="btn ghost small" data-tkf-clear>✕ Effacer</button>` : ""}</div>`;
}
// Filtre sans le critère projet (vue d'un projet donné).
const taskMatchesFilterNoMission = (t) => { const keep = taskFilter.mission; taskFilter.mission = ""; const ok = taskMatchesFilter(t); taskFilter.mission = keep; return ok; };
// Kanban : une colonne par statut, cartes classées par échéance. opts.mission : tâches d'un projet (le « + Ajouter » y crée la tâche).
function kanbanBoardHtml(list, opts) {
  opts = opts || {};
  const byDue = (a, b) => (a.dueDate || "9999-12-31").localeCompare(b.dueDate || "9999-12-31") || (a.createdAt || 0) - (b.createdAt || 0);
  const cols = TASK_STATUSES.map((st, idx) => {
    const items = list.filter((t) => (t.status || "aFaire") === st.code).sort(byDue);
    const cards = items.map((t) => {
      const done = st.code === "termine";
      const di = deadlineInfo(t.dueDate, done);
      const projOpts = ['<option value="">— Sans projet —</option>'].concat(sortedMissions().map((m) => `<option value="${m.id}" ${m.id === t.missionId ? "selected" : ""}>${esc(m.title || "Sans titre")}</option>`)).join("");
      const mission = opts.mission ? (t.assignee ? `<div class="kb-mission">👤 ${esc(t.assignee)}</div>` : "") : `<select class="flat-input kb-mission" data-task-mission="${t.id}" title="Projet">${projOpts}</select>${t.assignee ? `<div class="kb-mission">👤 ${esc(t.assignee)}</div>` : ""}`;
      return `<div class="kb-card" data-task-card="${t.id}" style="border-left-color:${di.color}">
        <div class="kb-grip" title="Glisser vers une autre colonne">⠿</div>
        <div class="tk-badges">${taskBadges(t, true)}<span class="grow"></span><button class="btn ghost small" data-open-task="${t.id}" title="Ouvrir la fiche">↗</button></div>
        <input class="flat-input kb-title" data-taskfield="title" data-t="${t.id}" value="${esc(t.title)}" placeholder="Intitulé de la tâche"/>
        ${mission}
        <div class="kb-dl" style="color:${di.muted ? "var(--muted)" : di.color};font-weight:${di.muted ? 400 : 600}">${di.muted ? "" : "⬤ "}${esc(di.label)}${t.estimationMin ? ` <span class="muted" style="font-weight:400">· ${icon("clock")} ${esc(fmtEstim(t.estimationMin))}</span>` : ""}</div>
        ${taskEstimHint(t)}
        <div class="kb-actions">
          <input type="date" data-taskdue="${t.id}" value="${esc(t.dueDate || "")}" title="Échéance"/>
          <span class="grow"></span>
          <button class="btn ghost small" data-task-move="-1" data-t="${t.id}" ${idx === 0 ? "disabled" : ""} title="Colonne précédente">‹</button>
          <button class="btn ghost small" data-task-move="1" data-t="${t.id}" ${idx === TASK_STATUSES.length - 1 ? "disabled" : ""} title="Colonne suivante">›</button>
          <button class="btn ghost small" data-del-task="${t.id}" title="Supprimer">✕</button>
        </div></div>`;
    }).join("");
    const add = opts.mission ? `<button class="btn ghost small kb-add" data-add-ptask="${opts.mission.id}" data-section="" data-status="${st.code}">+ Ajouter</button>` : `<button class="btn ghost small kb-add" data-add-task="${st.code}">+ Ajouter</button>`;
    return `<div class="kb-col" data-kanban-col="${st.code}">
      <div class="kb-head"><span class="grow">${st.label}</span><span class="kb-count">${items.length}</span></div>
      <div class="kb-body">${cards || '<div class="kb-empty">Aucune tâche</div>'}${add}</div>
    </div>`;
  }).join("");
  const legend = `<div class="dl-legend"><span class="muted">Échéance :</span><span class="dl-grad"></span><span class="muted" style="font-size:12px">lointaine → imminente</span></div>`;
  return `${legend}<div class="muted" style="font-size:12px;margin-bottom:10px">Colonnes classées par échéance la plus proche · glisse une carte (⠿) ou utilise ‹ › pour la déplacer.</div><div class="kb-board">${cols}</div>`;
}
function renderTasks() {
  if (view.detailId) return renderTaskDetail(view.detailId);
  ensureTaskKeys();
  const list = state.tasks.filter(taskMatchesFilter);
  const modes = `<div class="chip-row" style="margin-bottom:10px">${[["backlog", "Backlog"], ["kanban", "Kanban"], ["chrono", "Chronologie"]].map(([k, l]) => `<button class="chip ${taskViewMode === k ? "active" : ""}" data-task-view="${k}">${l}</button>`).join("")}</div>`;
  const body = taskViewMode === "kanban" ? kanbanBoardHtml(list)
    : taskViewMode === "chrono" ? renderGantt(list, { byProject: true })
    : renderTaskBacklog(list);
  return `<div class="toolbar"><div class="page-title grow" style="margin:0">Tâches</div>
      <button class="btn" data-add-task="aFaire">+ Nouvelle tâche</button></div>
    ${modes}
    ${taskFiltersHtml()}
    ${body}
    <button class="btn fab" data-add-task="aFaire">+</button>`;
}
function missionTitle(id) { const m = state.missions.find((x) => x.id === id); return m ? (m.title || "Sans titre") : ""; }
// Fiche d'une tâche, façon ticket Jira : champs, sous-tâches, dépendances, étiquettes, commentaires, historique.
function renderTaskDetail(id) {
  const t = state.tasks.find((x) => x.id === id);
  if (!t) { view.detailId = null; return renderTasks(); }
  ensureTaskKeys();
  const m = t.missionId ? findMission(t.missionId) : null;
  const done = taskDone(t), di = deadlineInfo(t.dueDate, done), p = taskProgress(t);
  const parent = t.parentId ? state.tasks.find((x) => x.id === t.parentId) : null;
  const subs = sortTasks(subtasksOf(t)), blockers = (t.blockedBy || []).map((bid) => state.tasks.find((x) => x.id === bid)).filter(Boolean);
  const dependents = state.tasks.filter((x) => (x.blockedBy || []).indexOf(t.id) > -1);
  const sel = (field, list, cur, empty) => `<select data-tsel="${field}" data-t="${t.id}">${empty ? `<option value="">${empty}</option>` : ""}${list.map(([v, l]) => `<option value="${esc(v)}" ${String(cur || "") === String(v) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  const pool = state.tasks.filter((x) => x.id !== t.id && x.parentId !== t.id && (!m || x.missionId === m.id || !x.missionId)).sort((a, b) => (a.key || "").localeCompare(b.key || "", "fr", { numeric: true }));
  const candidates = pool.filter((x) => !taskDone(x) && (t.blockedBy || []).indexOf(x.id) === -1 && x.id !== t.parentId);
  const secs = m ? taskSeconds(m, t) : 0, running = m && (m.entries || []).some((e) => e.taskId === t.id && e.timerStartedAt);
  const row = (x) => `<div class="brief-row" data-open-task="${x.id}"><span class="tk-key">${esc(x.key || "")}</span><span class="brief-main ${taskDone(x) ? "muted" : ""}">${taskDone(x) ? "✓ " : ""}${esc(x.title || "Sans titre")}</span><span class="badge ${x.status || "aFaire"}">${taskStatusLabel(x.status || "aFaire")}</span>${x.dueDate ? `<span class="muted" style="font-size:12px">${esc(fmtDate(x.dueDate))}</span>` : ""}</div>`;
  const comments = (t.comments || []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const hist = (t.history || []).slice().reverse();
  return `<button class="back" data-back>‹ Tâches</button>
    <div class="tk-head">
      <div class="tk-badges">${taskBadges(t)}${m ? `<a href="#" class="pm-tag" data-open-mission="${m.id}">${icon("folder")} ${esc(m.title || "Projet")}</a>` : ""}${parent ? `<a href="#" class="pm-tag" data-open-task="${parent.id}">↑ ${esc(parent.key || parent.title)}</a>` : ""}</div>
      <input class="tk-title" data-tfield="title" data-t="${t.id}" value="${esc(t.title)}" placeholder="Intitulé de la tâche"/>
    </div>
    <div class="tk-grid">
      <div class="tk-main">
        <div class="card"><div class="section-h" style="margin-top:0">Description</div>
          <textarea class="tk-notes" data-tfield="notes" data-t="${t.id}" rows="5" placeholder="Contexte, attendus, liens…">${esc(t.notes || "")}</textarea>
          <div class="pm-origin" style="margin-top:6px">${taskOrigin(t).map((o) => o.link ? `<a class="pm-tag" href="${esc(o.link)}" target="_blank" rel="noopener">${o.ic} ${esc(o.label)}</a>` : `<span class="pm-tag">${o.ic} ${esc(o.label)}</span>`).join(" ")}</div></div>
        <div class="card"><div class="section-h" style="margin-top:0">Sous-tâches <span class="muted">(${subs.filter(taskDone).length}/${subs.length})</span></div>
          ${subs.map(row).join("") || '<div class="muted" style="font-size:13px">Aucune sous-tâche.</div>'}
          <div class="inline" style="margin-top:8px"><input class="grow" data-sub-title="${t.id}" placeholder="Nouvelle sous-tâche…"/><button class="btn secondary small" data-sub-add="${t.id}">+ Ajouter</button></div></div>
        <div class="card"><div class="section-h" style="margin-top:0">Dépendances</div>
          <div class="muted" style="font-size:12px;margin-bottom:4px">Bloquée par</div>
          ${blockers.map((b) => `<div class="brief-row"><span class="tk-key">${esc(b.key || "")}</span><span class="brief-main ${taskDone(b) ? "muted" : ""}" data-open-task="${b.id}">${taskDone(b) ? "✓ " : "🔒 "}${esc(b.title || "Sans titre")}</span><button class="btn ghost small" data-unblock="${b.id}" data-t="${t.id}" title="Retirer la dépendance">✕</button></div>`).join("") || '<div class="muted" style="font-size:13px">Rien ne la bloque.</div>'}
          ${candidates.length ? `<div class="inline" style="margin-top:8px"><select class="grow" data-block-pick="${t.id}"><option value="">Ajouter une tâche qui la bloque…</option>${candidates.map((x) => `<option value="${x.id}">${esc((x.key ? x.key + " · " : "") + (x.title || "Sans titre"))}</option>`).join("")}</select></div>` : ""}
          ${dependents.length ? `<div class="muted" style="font-size:12px;margin:10px 0 4px">Bloque</div>${dependents.map(row).join("")}` : ""}</div>
        <div class="card"><div class="section-h" style="margin-top:0">Commentaires <span class="muted">(${comments.length})</span></div>
          ${comments.map((c) => `<div class="tk-comment"><div class="muted" style="font-size:12px">${esc(fmtDateTimeISO(c.at))}</div><div>${esc(c.text)}</div></div>`).join("") || '<div class="muted" style="font-size:13px">Aucun commentaire.</div>'}
          <div class="inline" style="margin-top:8px;align-items:flex-start"><textarea class="grow" data-comment-text="${t.id}" rows="2" placeholder="Ajouter un commentaire daté (décision, appel, point d'avancement…)"></textarea><button class="btn secondary small" data-comment-add="${t.id}">Ajouter</button></div></div>
        <details class="card tk-hist"><summary class="muted" style="cursor:pointer">Historique (${hist.length})</summary>
          ${hist.map((h) => `<div class="tk-hist-row"><span class="muted">${esc(fmtDateTimeISO(h.at))}</span> ${esc(taskFieldLabel(h.field))} : <s class="muted">${esc(taskHistoryValue(h.field, h.from))}</s> → <strong>${esc(taskHistoryValue(h.field, h.to))}</strong></div>`).join("") || '<div class="muted" style="font-size:13px;margin-top:6px">Aucun changement enregistré.</div>'}</details>
      </div>
      <div class="tk-side card">
        <label class="field"><span>Statut</span>${sel("status", TASK_STATUSES.map((st) => [st.code, st.label]), t.status || "aFaire")}</label>
        <label class="field"><span>Priorité</span>${sel("priority", TASK_PRIORITIES.map((x) => [x[0], x[1]]), t.priority || "moyenne")}</label>
        <label class="field"><span>Type</span>${sel("type", TASK_TYPES, t.type || "tache")}</label>
        <label class="field"><span>Projet</span>${sel("missionId", sortedMissions().map((x) => [x.id, x.title || "Sans titre"]), t.missionId || "", "Aucun projet")}</label>
        ${m ? `<label class="field"><span>Section</span><input list="sectionList" data-tfield="section" data-t="${t.id}" value="${esc(t.section || "")}" placeholder="—"/><datalist id="sectionList">${projectSections(m).map((x) => `<option value="${esc(x)}"></option>`).join("")}</datalist></label>` : ""}
        <label class="field"><span>Tâche parente</span>${sel("parentId", pool.filter((x) => !x.parentId).map((x) => [x.id, (x.key ? x.key + " · " : "") + (x.title || "Sans titre")]), t.parentId || "", "Aucune")}</label>
        <label class="field"><span>En charge</span><input list="assigneeList" data-tfield="assignee" data-t="${t.id}" value="${esc(t.assignee || "")}" placeholder="Moi"/><datalist id="assigneeList"><option value="Moi"></option>${state.contacts.map((c) => `<option value="${esc(contactName(c))}"></option>`).join("")}</datalist></label>
        <label class="field"><span>Échéance</span><input type="date" data-tfield="dueDate" data-t="${t.id}" value="${esc(t.dueDate || "")}"/></label>
        <div class="pm-dl" style="color:${di.muted ? "var(--muted)" : di.color};margin:-4px 0 8px">${di.muted ? "" : "⬤ "}${esc(di.label)}</div>
        <div class="inline" style="gap:8px;align-items:flex-start"><label class="field grow"><span>Début</span><input type="date" data-tfield="startDate" data-t="${t.id}" value="${esc(t.startDate || "")}"/></label><label class="field" style="width:110px"><span>Durée (jours)</span><input type="number" min="0" step="1" data-tfield="durationDays" data-t="${t.id}" value="${t.durationDays || ""}"/></label></div>
        ${taskSpan(t) && taskSpan(t).days > 1 ? `<div class="muted" style="font-size:12px;margin:-4px 0 8px">Du ${esc(fmtDate(taskSpan(t).start))} au ${esc(fmtDate(taskSpan(t).end))} · ${taskSpan(t).days} jours</div>` : ""}
        <label class="field"><span>Estimation (minutes)</span><input type="number" min="0" step="5" data-tfield="estimationMin" data-t="${t.id}" value="${t.estimationMin || ""}"/></label>
        <label class="field"><span>Avancement</span><select data-taskprog="${t.id}">${[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((v) => `<option value="${v}" ${v === p || (p > 0 && v === Math.round(p / 10) * 10 && v !== 100 && !done) ? "selected" : ""}>${v} %</option>`).join("")}</select></label>
        <div class="pm-bar" style="margin:-4px 0 10px"><div class="pm-bar-fill" style="width:${p}%"></div></div>
        <label class="field"><span>Étiquettes (séparées par des virgules)</span><input data-tlabels="${t.id}" value="${esc(taskLabels(t).join(", "))}" placeholder="urgent, client, admin…"/></label>
        ${m ? `<div class="inline" style="margin-top:4px"><span class="muted" style="font-size:13px">Temps passé : <span class="timer ${running ? "running" : ""}">${secs ? fmtDurationShort(secs) : "—"}</span></span><span class="grow"></span><button class="btn ${running ? "danger" : "secondary"} small" data-task-timer="${t.id}" data-m="${m.id}">${running ? "■ Arrêter" : "▶ Chrono"}</button></div>` : ""}
        <div class="muted" style="font-size:12px;margin-top:12px">Créée le ${esc(fmtDate(new Date(t.createdAt || Date.now()).toISOString().slice(0, 10)))}</div>
        <div class="inline" style="margin-top:14px;flex-wrap:wrap;gap:8px"><button class="btn secondary small" data-share-task="${t.id}">${icon("external")} Partager</button><button class="btn ghost small" data-task-clone="${t.id}">Dupliquer</button><span class="grow"></span><button class="btn danger small" data-del-task="${t.id}">Supprimer</button></div>
      </div>
    </div>`;
}

// ----------------------------- Actions (tickets) -----------------------------
function renderActions() {
  if (view.detailId) return renderActionDetail(view.detailId);
  const open = state.actions.filter((a) => !a.closed);
  const closed = state.actions.filter((a) => a.closed);
  const card = (a) => {
    const sub = [a.recipientName ? esc(a.recipientName) : null, a.projectName ? esc(a.projectName) : (a.missionId ? esc(missionTitle(a.missionId)) : null)].filter(Boolean).join(" · ");
    return `<div class="row" data-open-action="${a.id}" style="border-left-color:${a.closed ? "var(--line)" : "var(--alert)"}">
      <div class="grow"><div class="r-title">${esc(a.title || "Sans objet")}</div>
        <div class="r-sub">${sub || "—"}${a.reminderDaily && !a.closed ? " · 🔔 rappel quotidien 9h" : ""}</div></div>
      <span class="badge ${a.closed ? "terminee" : "enCours"}">${a.closed ? "Close" : "Ouverte"}</span></div>`;
  };
  return `<div class="toolbar"><div class="page-title grow" style="margin:0">Actions</div>
      <button class="btn" data-add-action>+ Nouvelle action</button></div>
    <div class="muted" style="font-size:13px;margin-bottom:10px">Suivi des documents ou informations à recevoir d'un interlocuteur. Tant qu'une action est ouverte, un rappel e-mail est envoyé chaque jour à 9h (via le script Google, voir la doc).</div>
    <div class="section-h">Ouvertes <span class="muted">(${open.length})</span></div>
    <div class="list">${open.length ? open.map(card).join("") : '<div class="muted" style="padding:4px 2px">Aucune action ouverte.</div>'}</div>
    ${closed.length ? `<div class="section-h">Closes <span class="muted">(${closed.length})</span></div><div class="list">${closed.map(card).join("")}</div>` : ""}
    <button class="btn fab" data-add-action>+</button>`;
}
function renderActionDetail(id) {
  const a = state.actions.find((x) => x.id === id);
  if (!a) { view.detailId = null; return renderATraiterHub(); }
  const ctOpts = ['<option value="">— Saisie libre —</option>'].concat(
    state.contacts.map((c) => `<option value="${c.id}" ${c.id === a.contactId ? "selected" : ""}>${esc(contactName(c))}${c.email ? ` · ${esc(c.email)}` : ""}</option>`)
  ).join("");
  return `<button class="back" data-back-action>‹ Actions</button>
    <div class="page-title">${esc(a.title || "Action")}</div>
    <div class="card">
      <label class="field"><span>Objet</span><input data-bind="actions|${a.id}|title" value="${esc(a.title)}" placeholder="Ex. Recevoir le bilan 2025"/></label>
      <label class="field"><span>Projet</span>${missionSelect(`actions|${a.id}|missionId`, a.missionId)}</label>
      <label class="field"><span>Projet (libre, si hors mission)</span><input data-bind="actions|${a.id}|projectName" value="${esc(a.projectName)}"/></label>
      <label class="field"><span>Documents / informations à recevoir</span><textarea data-bind="actions|${a.id}|request">${esc(a.request)}</textarea></label>
      <label class="field"><span>Interlocuteur (dans les contacts)</span><select data-action-contact="${a.id}" data-rerender>${ctOpts}</select></label>
      <label class="field"><span>Nom de l'interlocuteur</span><input data-bind="actions|${a.id}|recipientName" value="${esc(a.recipientName)}"/></label>
      <label class="field"><span>E-mail du destinataire</span><input type="email" data-bind="actions|${a.id}|recipientEmail" value="${esc(a.recipientEmail)}" inputmode="email"/></label>
      <label class="field"><span>Échéance souhaitée</span><input type="date" data-bind="actions|${a.id}|dueDate" value="${esc((a.dueDate || "").slice(0, 10))}"/></label>
      <label class="field inline-check"><input type="checkbox" data-action-reminder="${a.id}" ${a.reminderDaily ? "checked" : ""}/> <span>Rappel e-mail quotidien à 9h tant que l'action est ouverte</span></label>
    </div>
    <div class="card" style="margin-top:12px">
      <div class="inline"><span class="grow"><strong>Statut :</strong> ${a.closed ? "Close" : "Ouverte"}</span>
        ${a.closed
          ? `<button class="btn secondary small" data-reopen-action="${a.id}">Rouvrir</button>`
          : `<button class="btn small" data-close-action="${a.id}">Clore l'action</button>`}</div>
      <div class="muted" style="font-size:13px;margin-top:6px">${a.closed && a.closedAt ? `Close le ${fmtDate(new Date(a.closedAt).toISOString().slice(0, 10))}.` : (a.reminderDaily ? "Un rappel est envoyé chaque matin à 9h au destinataire (script Google)." : "Rappel quotidien désactivé.")}</div>
    </div>
    <div style="margin-top:18px"><button class="btn danger small" data-del-action="${a.id}">Supprimer l'action</button></div>`;
}

// ----------------------------- Agenda Google (lecture seule) -----------------------------
// L'agenda Google alimente Planning (emploi du temps + agenda) et Rendez-vous.
// L'app ne demande que la portée « calendar.readonly » : elle ne modifie jamais l'agenda.
const CAL_CACHE = "op01_calendar";
const CAL_PAST_DAYS = 60;     // profondeur d'historique chargée
// Horizon de la synthèse : jusqu'à cette date incluse. Un horizon fixe finit par
// être dépassé, d'où le plancher : passé cette date, on garde six mois d'avance
// plutôt que de ne plus rien afficher.
const CAL_HORIZON = "2027-06-30";
const CAL_MIN_AHEAD_DAYS = 180;
// Date d'horizon au format ISO (yyyy-mm-dd), pour l'affichage.
function calHorizonISO() {
  const d = calHorizonDate();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function calHorizonDate() {
  const floor = new Date(); floor.setDate(floor.getDate() + CAL_MIN_AHEAD_DAYS);
  const fixed = new Date(CAL_HORIZON + "T23:59:59");
  return fixed > floor ? fixed : floor;
}
const CAL_FRESH = 5 * 60000;  // au-delà, on redemande l'agenda à Google
const CAL_RETRY = 30 * 60000; // après une erreur, on n'insiste qu'au bout d'une demi-heure
let calendar = loadCalCache();  // { events, at, error }
let calBusy = false;

function loadCalCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(CAL_CACHE) || "null");
    if (raw && Array.isArray(raw.events)) return { events: raw.events.filter((e) => !isHiddenCalEvent(e)), at: raw.at || 0, error: null };
  } catch (e) {}
  return { events: [], at: 0, error: null };
}
function saveCalCache() {
  try { localStorage.setItem(CAL_CACHE, JSON.stringify({ events: calendar.events, at: calendar.at })); } catch (e) {}
}
// Les sections qui affichent l'agenda : on ne redessine que si l'une est ouverte.
const calVisible = () => view.section === "planning" || view.section === "rendezvous" || (view.section === "finances" && financeTab === "tableau");

const calHHMM = (iso) => { const d = new Date(iso); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
const calDay = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// Convertit un événement Google en fiche simple, indépendante de l'API.
// Événements d'agenda à ne pas montrer dans le Planning : titre « NRP » (bloc personnel sans contenu).
const isHiddenCalEvent = (e) => /^\s*nrp\s*$/i.test(String((e && e.title) || ""));
function normEvent(e) {
  const st = e.start || {}, en = e.end || {};
  const allDay = !st.dateTime;
  const guests = (e.attendees || [])
    .filter((a) => a && !a.self && !a.resource && (a.email || a.displayName))
    .map((a) => ({ email: (a.email || "").toLowerCase(), name: a.displayName || "", status: a.responseStatus || "" }));
  const org = e.organizer || {};
  return {
    id: e.id,
    date: allDay ? (st.date || "") : calDay(st.dateTime),
    time: allDay ? "" : calHHMM(st.dateTime),
    endTime: (!allDay && en.dateTime) ? calHHMM(en.dateTime) : "",
    allDay,
    mins: (!allDay && st.dateTime && en.dateTime) ? Math.max(0, Math.round((new Date(en.dateTime) - new Date(st.dateTime)) / 60000)) : 0,
    title: e.summary || "(sans titre)",
    location: e.location || "",
    notes: e.description || "",
    link: e.htmlLink || "",
    meet: e.hangoutLink || "",
    guests,
    organizer: org.self ? "" : (org.displayName || org.email || ""),
    mine: !!org.self,
    calName: e.calendarName || ""
  };
}
// Traduit l'erreur Google en cas que l'utilisateur peut corriger lui-même.
function calError(e) {
  const msg = (e && (e.detail || e.message)) || "Erreur inconnue";
  if (/has not been used|SERVICE_DISABLED|is disabled|not been enabled/i.test(msg)) return { code: "api", msg };
  if (/insufficient|scope|ACCESS_TOKEN|unauthorized/i.test(msg) || (e && (e.status === 401 || e.status === 403))) return { code: "scope", msg };
  return { code: "other", msg };
}
// Prochaine tentative autorisée : après une erreur on n'insiste pas à chaque
// rendu, sinon un refus de Google relance une autorisation en boucle.
let calNextTry = 0;
async function loadCalendar(force) {
  if (!(window.DriveSync && DriveSync.listEvents && DriveSync.isConnected())) return;
  // L'agenda n'est lu que si l'utilisateur l'a explicitement relié.
  if (!DriveSync.calendarGranted || !DriveSync.calendarGranted()) {
    if (!calendar.error) { calendar = { events: [], at: calendar.at, error: { code: "off", msg: "" } }; if (calVisible()) render(); }
    return;
  }
  if (calBusy) return;
  if (!force && Date.now() < calNextTry) return;
  if (!force && calendar.at && Date.now() - calendar.at < CAL_FRESH && !calendar.error) return;
  calBusy = true; if (calVisible()) render();
  try {
    const from = new Date(); from.setDate(from.getDate() - CAL_PAST_DAYS);
    const raw = await DriveSync.listEvents(from.toISOString(), calHorizonDate().toISOString());
    calendar = { events: raw.map(normEvent).filter((e) => e.date && !isHiddenCalEvent(e)), at: Date.now(), error: null };
    calNextTry = 0;
    saveCalCache();
  } catch (e) {
    // On garde les événements déjà connus : mieux vaut un agenda un peu daté que rien.
    calendar = { events: calendar.events, at: calendar.at, error: calError(e) };
    // On attend une action de l'utilisateur (« Réessayer ») plutôt que de relancer
    // Google à chaque rendu.
    calNextTry = Date.now() + CAL_RETRY;
  }
  calBusy = false;
  if (calVisible()) render();
}
const calSorted = () => [...calendar.events].sort((a, b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || ""));
const calUpcoming = () => { const t = todayISO(); return calSorted().filter((e) => e.date >= t); };
function calWhen(e) {
  if (!e.date) return "";
  if (e.allDay) return fmtDate(e.date) + " · journée entière";
  return fmtDate(e.date) + (e.time ? ` · ${e.time}${e.endTime ? "–" + e.endTime : ""}` : "");
}
const calGuestName = (g) => g.name || g.email || "?";

// Nature de l'événement, déduite du titre et de la description. C'est elle qui
// commande la préparation : un trajet en voiture ne demande rien, un trajet en
// transport demande des billets, un rendez-vous client demande un dossier…
// La comparaison se fait sans accent ni majuscule, sur des mots entiers.
const noAccents = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const EVENT_KINDS = [
  { id: "client", label: "Rendez-vous client", ic: "🤝",
    re: /\b(client|clients|clientele|prospect|prospects|closing|negociation|devis|contrat|proposition commerciale|appel d'offres?|appel d offres?)\b/ },
  { id: "commercial", label: "Événement commercial", ic: "📣",
    re: /\b(salon|foire|congres|forum|networking|afterwork|prospection|demarchage|commercial|commerciale|business|pitch|stand|exposant|convention|meetup)\b/ },
  { id: "transport", label: "Trajet en transport", ic: "🚆",
    re: /\b(avion|vol|aeroport|autocar|bus|taxi|vtc|uber|train|tgv|gare|ferry|bateau|metro|tramway|navette|eurostar|thalys|ouigo|intercites)\b/ },
  { id: "sport", label: "Sport", ic: "🏀",
    re: /\b(match|basket|basketball|foot|football|tennis|entrainement|tournoi|championnat|handball|rugby|volley|padel|squash)\b/ },
  { id: "voiture", label: "Trajet en voiture", ic: "🚗",
    re: /\b(voiture|covoiturage|autoroute|conduite|au volant)\b/ }
];
function calKinds(e) {
  const hay = noAccents((e.title || "") + " " + (e.notes || ""));
  let ids = EVENT_KINDS.filter((k) => k.re.test(hay)).map((k) => k.id);
  // Le trajet en voiture ne demande rien en lui-même : s'il accompagne autre
  // chose (un client, un salon), c'est cette autre nature qui commande.
  if (ids.length > 1) ids = ids.filter((id) => id !== "voiture");
  return ids;
}
const calKindLabel = (id) => { const k = EVENT_KINDS.find((x) => x.id === id); return k ? k.ic + " " + k.label : id; };

// Repères généraux, utilisés seulement quand aucune nature n'est reconnue.
const PREP_WORDS = ["prépa", "préparer", "présentation", "atelier", "workshop",
  "comité", "board", "conseil", "assemblée", "soutenance", "entretien", "revue",
  "review", "bilan", "formation", "séminaire", "ordre du jour", "kick-off", "kickoff", "démo",
  "audit", "restitution", "rapport"];
// Que faut-il préparer ? On renvoie la nature et la liste des choses à faire,
// pour que l'app dise quoi faire plutôt que seulement « à préparer ».
function calPrep(e) {
  const kinds = calKinds(e);
  const has = (id) => kinds.indexOf(id) > -1;
  const todo = [];
  const find = calGuestsToFind(e);
  if (find) todo.push(`trouver ${find} invité${find > 1 ? "s" : ""}`);
  if (has("transport")) todo.push("réserver / récupérer les billets");
  if (has("commercial")) todo.push("préparer les supports commerciaux");
  if (has("client")) todo.push("relire le dossier et préparer l'entretien");
  if (has("sport") && !find) {
    // « un ou deux invités à trouver » : l'équipe n'est pas complète.
    const missing = e.guests.filter((g) => g.status !== "accepted").length;
    if (!e.guests.length) todo.push("trouver des joueurs");
    else if (missing >= 1 && missing <= 2) todo.push(`compléter l'équipe (${missing} invité${missing > 1 ? "s" : ""} à trouver)`);
  }
  // Nature reconnue (y compris « voiture », qui ne demande rien) ou consigne
  // explicite : on s'y tient, sans y ajouter les repères généraux.
  if (kinds.length || find) return { kinds, todo };
  const hay = noAccents((e.title || "") + " " + (e.notes || ""));
  const w = PREP_WORDS.find((x) => hay.indexOf(noAccents(x)) > -1);
  if (w) todo.push(`sujet « ${w} »`);
  const people = calPeople(e);
  // La durée n'est qu'un indice de repli : dès qu'on sait avec qui on est, elle
  // ne dit plus rien — un match de trois heures avec Alix n'est pas à préparer.
  if (e.mins >= 90 && !people.length) todo.push(`durée ${fmtDurationShort(e.mins * 60)}`);
  if (people.length >= 3) todo.push(`${people.length} participants`);
  return { kinds, todo };
}
const calPrepReasons = (e) => calPrep(e).todo;

// Beaucoup d'agendas ne comportent aucun invité Google : l'information est
// écrite à la main dans le titre. On lit donc les parenthèses.
//   « ADA - Orléans (Trouver un invité) » → 1 invité à trouver
//   « ADA - Denain (Alix) »               → rendez-vous avec Alix
const FIND_RE = /\(\s*trouver\s+(un|une|deux|trois|quatre|cinq|\d+)\s+invit\w*\s*\)/;
const NUM_WORDS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5 };
function calGuestsToFind(e) {
  const m = FIND_RE.exec(noAccents(e.title || ""));
  if (!m) return 0;
  return NUM_WORDS[m[1]] || parseInt(m[1], 10) || 1;
}
// Noms écrits dans le titre : entre parenthèses, ou après « avec ».
// On écarte les parenthèses qui ne nomment personne (consignes, lieu, visio…).
const NOT_A_NAME = /trouver|invit|annul|report|visio|tel|distanciel|presentiel|confirm|attente|option|domicile|exterieur/;
function calNamesFromTitle(e) {
  const out = [];
  const push = (chunk) => String(chunk).split(/\s*(?:,|&|\+|\bet\b)\s*/i).forEach((x) => {
    const v = x.trim();
    if (v && v.length <= 40 && !/^\d+$/.test(v)) out.push(v);
  });
  const re = /\(([^)]+)\)/g;
  let m;
  while ((m = re.exec(e.title || ""))) {
    const raw = m[1].trim();
    if (raw && !NOT_A_NAME.test(noAccents(raw))) push(raw);
  }
  const av = /\bavec\s+([^(),;]+)/i.exec(e.title || "");
  if (av) push(av[1]);
  return out;
}
// Personnes rencontrées : invités Google d'abord, noms du titre ensuite.
function calPeople(e) {
  const out = [], seen = {};
  e.guests.forEach((g) => {
    const name = calGuestName(g);
    const key = g.email || noAccents(name);
    if (!key || seen[key]) return;
    // On retient aussi le nom affiché : le titre écrit « (Anne) » là où Google
    // connaît « anne@… », il ne faut pas compter la personne deux fois.
    seen[key] = 1; seen[noAccents(name)] = 1;
    out.push({ key, name, email: g.email });
  });
  calNamesFromTitle(e).forEach((n) => {
    const key = noAccents(n);
    if (!key || seen[key]) return;
    seen[key] = 1; out.push({ key, name: n, email: "" });
  });
  return out;
}

// Un événement solitaire n'est pas forcément un rendez-vous à peupler : un
// trajet, un créneau de travail ou un rappel n'attendent personne. On ne signale
// « invités à trouver » que si l'événement suppose quelqu'un en face.
const MEETING_RE = /\b(rdv|rendez-vous|reunion|point|entretien|call|visio|dejeuner|diner|cafe|brief|debrief|interview|entrevue)\b/;
function calNeedsGuests(e) {
  if (calGuestsToFind(e) > 0) return true;   // consigne explicite dans le titre
  if (e.allDay || e.guests.length) return false;
  const kinds = calKinds(e);
  // Un match se joue à plusieurs ; un rendez-vous client suppose le client.
  if (kinds.indexOf("client") > -1 || kinds.indexOf("sport") > -1) return true;
  // Trajet, salon, conférence : on peut parfaitement y aller seul.
  if (kinds.length) return false;
  return MEETING_RE.test(noAccents(e.title || ""));
}
// Synthèse des événements à venir : avec qui, invités à trouver, préparation.
function calSynthesis() {
  const up = calUpcoming();
  const meetings = up.filter((e) => !e.allDay);
  const people = new Map();
  up.forEach((e) => calPeople(e).forEach((g) => {
    const p = people.get(g.key) || { key: g.key, name: g.name, email: g.email, n: 0, next: null };
    if (!p.email && g.email) p.email = g.email;
    p.n++; if (!p.next) p.next = e;
    people.set(g.key, p);
  }));
  const contacts = [...people.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "fr"));
  const noGuests = meetings.filter(calNeedsGuests);
  const waiting = up.filter((e) => e.guests.length && e.guests.some((g) => g.status === "needsAction" || g.status === "declined"));
  const prep = up.map((e) => ({ e, reasons: calPrep(e).todo })).filter((x) => x.reasons.length);
  return { up, meetings, contacts, noGuests, waiting, prep };
}
// Bandeau d'explication quand l'agenda n'est pas (encore) lisible.
function calNotice(quiet) {
  const err = calendar.error;
  if (!err) return "";
  if (quiet && err.code === "off") return "";
  const box = (title, body, btn) => `<div class="card cal-notice">
    <strong>${title}</strong><div class="muted" style="font-size:14px;margin-top:4px">${body}</div>
    <div style="margin-top:10px">${btn}</div></div>`;
  if (err.code === "off") {
    return box("Relier ton agenda Google",
      "choice peut afficher ici les événements de ton agenda Google, <strong>en lecture seule</strong> : rien n'y sera jamais modifié. Tu peux délier l'agenda à tout moment.",
      '<button class="btn small" data-cal-enable>Relier mon agenda Google</button>');
  }
  if (err.code === "scope") {
    return box("Agenda Google : autorisation à renouveler",
      "Google n'a pas accordé l'accès en lecture à l'agenda. Appuie sur « Relier mon agenda », puis laisse la case « Consulter les événements de votre agenda » cochée.",
      '<button class="btn small" data-cal-enable>Relier mon agenda Google</button>');
  }
  if (err.code === "api") {
    return box("Agenda Google : API à activer",
      "L'API Google Calendar n'est pas encore activée pour le projet Google de l'application. Une fois activée (console Google Cloud → « API et services » → Google Calendar API → Activer), appuie sur « Réessayer ».",
      '<button class="btn small" data-cal-refresh>Réessayer</button>');
  }
  return box("Agenda Google indisponible", esc(err.msg), '<button class="btn small" data-cal-refresh>Réessayer</button>');
}
const calLinked = () => !!(window.DriveSync && DriveSync.calendarGranted && DriveSync.calendarGranted());
// Grille : une ligne discrète quand l'agenda n'est pas relié (le gros encadré reste
// réservé aux onglets Agenda et Rendez-vous).
function calHint() {
  if (calLinked()) return calFooter();
  return `<div class="inline muted" style="font-size:13px;margin-top:12px"><span class="grow">Agenda Google non relié : les rendez-vous de ton agenda n'apparaissent pas dans la grille.</span><button class="btn ghost small" data-cal-enable>Relier mon agenda</button></div>`;
}
function calFooter() {
  if (!calLinked()) return "";
  const when = calendar.at ? new Date(calendar.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : null;
  const cals = (window.DriveSync && DriveSync.calendars) ? DriveSync.calendars() : [];
  const nOn = cals.filter((c) => !DriveSync.calendarOff(c.id)).length;
  const list = cals.length ? `<details class="cal-list"><summary class="muted" style="cursor:pointer;font-size:13px">Agendas lus : ${nOn}/${cals.length}</summary>
      <div class="chip-row" style="margin-top:6px">${cals.map((c) => `<label class="inline-check" style="margin:0;font-size:13px"><input type="checkbox" data-cal-toggle="${esc(c.id)}" ${DriveSync.calendarOff(c.id) ? "" : "checked"}/> <span>${esc(c.summary)}</span></label>`).join("")}</div></details>` : "";
  return `<div class="inline muted" style="font-size:13px;margin-top:12px;flex-wrap:wrap">
    <span class="grow">${calBusy ? "Lecture de l'agenda Google…" : (when ? `Agenda synchronisé à ${when} · ${calendar.events.length} événement(s).` : "Agenda Google non chargé.")}</span>
    <button class="btn ghost small" data-cal-refresh>↻ Actualiser l'agenda</button>
    <button class="btn ghost small" data-cal-unlink>Délier l'agenda</button></div>${list}`;
}
// Demande d'autorisation de l'agenda : uniquement sur un clic de l'utilisateur.
function enableCalendar() {
  if (!(window.DriveSync && DriveSync.enableCalendar)) return;
  Promise.resolve(DriveSync.enableCalendar()).then((ok) => {
    if (ok === null) return;          // redirection vers Google en cours (iOS)
    calNextTry = 0;
    calendar = { events: calendar.events, at: 0, error: null };
    loadCalendar(true);
    toast("Agenda Google relié ✓");
  }).catch((e) => {
    calNextTry = 0;
    calendar = { events: [], at: calendar.at, error: { code: "off", msg: "" } };
    render();
    alert("Impossible de relier l'agenda : " + e.message
      + "\n\nSur iPhone (Safari), autorise les fenêtres surgissantes pour ce site, puis réessaie.");
  });
}
function unlinkCalendar() {
  if (!(window.DriveSync && DriveSync.disableCalendar)) return;
  DriveSync.disableCalendar();
  calNextTry = 0;
  calendar = { events: [], at: 0, error: { code: "off", msg: "" } };
  saveCalCache();
  render();
  toast("Agenda Google délié.");
}
// Fiche d'un événement (lecture seule) affichée depuis Rendez-vous ou Planning.
function renderCalEventDetail(eid) {
  const e = calendar.events.find((x) => x.id === eid);
  if (!e) { view.detailId = null; return renderRendezvous(); }
  const people = calPeople(e);
  const byEmail = {};
  e.guests.forEach((g) => { byEmail[g.email || noAccents(calGuestName(g))] = g; });
  const toFind = calGuestsToFind(e);
  const guests = people.length
    ? people.map((p) => {
        const g = byEmail[p.key];
        const sub = g ? [g.email || "", g.status ? calStatusLabel(g.status) : ""].filter(Boolean).join(" · ")
                      : "nom lu dans le titre de l'événement";
        return `<div class="row" style="cursor:default;border-left-color:var(--positive)">
          <div class="grow"><div class="r-title">${esc(p.name)}</div>
          <div class="r-sub">${esc(sub)}</div></div></div>`;
      }).join("")
    : `<div class="muted" style="padding:4px 2px;font-size:14px">Personne d'identifié${toFind ? "" : " — ni invité Google, ni nom dans le titre"}.</div>`;
  const prep = calPrep(e);
  const links = [
    e.meet ? `<a class="btn secondary small" href="${esc(e.meet)}" target="_blank" rel="noopener">Rejoindre la visio</a>` : "",
    e.link ? `<a class="btn ghost small" href="${esc(e.link)}" target="_blank" rel="noopener">Ouvrir dans Google Agenda</a>` : ""
  ].filter(Boolean).join(" ");
  return `<button class="back" data-back-rdv>‹ Rendez-vous</button>
    <div class="page-title">${esc(e.title)}</div>
    <div class="muted" style="font-size:13px;margin:-8px 0 12px">Événement de ton agenda Google — lecture seule.</div>
    <div class="card">
      <div><strong>${esc(calWhen(e))}</strong>${e.mins ? ` <span class="muted">· ${fmtDurationShort(e.mins * 60)}</span>` : ""}</div>
      ${e.location ? `<div class="muted" style="margin-top:6px">📍 ${esc(e.location)}</div>` : ""}
      ${e.organizer ? `<div class="muted" style="margin-top:6px">Organisé par ${esc(e.organizer)}</div>` : ""}
      ${e.calName ? `<div class="muted" style="margin-top:6px">Agenda : ${esc(e.calName)}</div>` : ""}
      ${prep.kinds.length ? `<div style="margin-top:8px">${prep.kinds.map((k) => `<span class="cal-kind">${esc(calKindLabel(k))}</span>`).join(" ")}</div>` : ""}
      ${prep.todo.length
        ? `<div style="margin-top:8px"><span class="cal-tag">À préparer</span><ul class="cal-todo">${prep.todo.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>`
        : (prep.kinds.length ? `<div class="muted" style="margin-top:8px;font-size:14px">Rien à préparer.</div>` : "")}
      ${links ? `<div class="inline" style="margin-top:10px">${links}</div>` : ""}
    </div>
    ${e.notes ? `<div class="section-h">Description</div><div class="card"><div class="cal-notes">${esc(e.notes)}</div></div>` : ""}
    <div class="section-h">Participants <span class="muted">(${people.length}${toFind ? ` · ${toFind} à trouver` : ""})</span></div>
    <div class="list">${guests}</div>
    <div style="margin-top:18px"><button class="btn secondary small" data-cal-import="${esc(e.id)}">+ Créer un rendez-vous dans choice à partir de cet événement</button></div>`;
}
function calStatusLabel(s) {
  return s === "accepted" ? "a accepté" : s === "declined" ? "a décliné" : s === "tentative" ? "peut-être" : "sans réponse";
}
// Reprend un événement Google dans les rendez-vous de l'app (pour y ajouter mission/notes).
function importCalEvent(eid) {
  const e = calendar.events.find((x) => x.id === eid);
  if (!e) return;
  const r = {
    id: uid(), title: e.title, date: e.date, time: e.time || "",
    location: e.location || e.meet || "", withName: calPeople(e).map((p) => p.name).join(", "),
    contactId: null, missionId: null, notes: e.notes || "", createdAt: Date.now()
  };
  state.rendezvous.push(r);
  save();
  openDetail("rendezvous", r.id);
  toast("Rendez-vous créé depuis l'agenda ✓");
}
// Synthèse affichée dans Planning.
function renderCalSummary() {
  const s = calSynthesis();
  const notice = calNotice();
  if (!calendar.events.length) {
    const empty = !calLinked() ? "" : `<div class="center-empty">${calBusy ? "Lecture de l'agenda Google…" : "Aucun événement d'agenda chargé."}</div>`;
    return `${notice}${empty}${calFooter()}`;
  }
  const evRow = (e, sub) => `<div class="row" data-cal-open="${esc(e.id)}" style="border-left-color:var(--positive)">
    <span class="ic">🗓️</span>
    <div class="grow"><div class="r-title">${esc(e.title)}</div><div class="r-sub">${esc(sub || calWhen(e))}</div></div>
    <span class="muted">›</span></div>`;
  const people = s.contacts.length
    ? s.contacts.map((p) => `<div class="row" data-cal-open="${esc(p.next ? p.next.id : "")}" style="border-left-color:var(--primary)">
        <div class="grow"><div class="r-title">${esc(p.name)}</div>
          <div class="r-sub">${p.n} rendez-vous à venir${p.next ? ` · prochain le ${esc(fmtDate(p.next.date))}` : ""}</div></div>
        <span class="muted">›</span></div>`).join("")
    : `<div class="muted" style="padding:4px 2px;font-size:14px">Aucun participant dans les événements à venir.
        Google ne connaît des participants que si tu invites les gens par e-mail depuis ton agenda ;
        un rendez-vous noté pour toi seul n'en a aucun — écris alors le nom dans le titre.</div>`;
  const invit = s.noGuests.length
    ? s.noGuests.map((e) => evRow(e, calWhen(e) + " · aucun invité")).join("")
    : '<div class="muted" style="padding:4px 2px;font-size:14px">Tous les rendez-vous à venir ont au moins un invité. 👌</div>';
  const wait = s.waiting.length
    ? s.waiting.map((e) => {
        const n = e.guests.filter((g) => g.status === "needsAction").length;
        const d = e.guests.filter((g) => g.status === "declined").length;
        const bits = [n ? `${n} sans réponse` : null, d ? `${d} a décliné` : null].filter(Boolean).join(" · ");
        return evRow(e, calWhen(e) + " · " + bits);
      }).join("")
    : "";
  const prep = s.prep.length
    ? s.prep.map((x) => evRow(x.e, calWhen(x.e) + " · " + x.reasons.join(" · "))).join("")
    : '<div class="muted" style="padding:4px 2px;font-size:14px">Rien qui demande une préparation particulière.</div>';
  const stat = (n, lbl) => `<div class="cal-stat"><div class="cal-stat-n">${n}</div><div class="cal-stat-l">${lbl}</div></div>`;
  ttsTexts.synthese = calSummaryText(s);
  return `${notice}
    ${ttsTextControls(ttsTexts.synthese, "synthese", "Lire la synthèse")}
    <div class="cal-stats">
      ${stat(s.up.length, "événements à venir")}
      ${stat(s.contacts.length, "interlocuteurs")}
      ${stat(s.noGuests.length, "invités à trouver")}
      ${stat(s.prep.length, "à préparer")}
    </div>
    <div class="muted" style="font-size:13px;margin:2px 0 10px">Synthèse des événements d'aujourd'hui jusqu'au ${esc(fmtDate(calHorizonISO()))}.</div>
    <div class="section-h">👥 Avec qui ? <span class="muted">(${s.contacts.length})</span></div>
    <div class="list">${people}</div>
    <div class="section-h">🙋 Invités à trouver <span class="muted">(${s.noGuests.length})</span></div>
    <div class="muted" style="font-size:13px;margin-bottom:6px">Rendez-vous à venir sans aucun participant invité.</div>
    <div class="list">${invit}</div>
    ${s.waiting.length ? `<div class="section-h">⏳ Réponses en attente <span class="muted">(${s.waiting.length})</span></div><div class="list">${wait}</div>` : ""}
    <div class="section-h">📝 À préparer <span class="muted">(${s.prep.length})</span></div>
    <div class="muted" style="font-size:13px;margin-bottom:6px">Ce qu'il reste à faire avant chaque événement : billets, dossier, supports, joueurs manquants…</div>
    <div class="list">${prep}</div>
    ${calFooter()}`;
}

// Texte parlé de la synthèse d'agenda et de l'agenda (Planning → lecture à voix haute).
const sayDate = (iso) => { const d = new Date(iso + "T12:00:00"), t = todayISO(); if (iso === t) return "aujourd'hui"; const tm = new Date(); tm.setDate(tm.getDate() + 1); if (iso === localISO(tm)) return "demain"; return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }); };
const sayTime = (t) => t ? " à " + String(t).replace(/^0/, "").replace(":", " heures ").replace(/ 00$/, "") : "";
const sayFullDate = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });   // « 5 janvier 2020 » (fmtDate abrège : « 05 janv. »)
function calSummaryText(s) {
  const parts = [`Synthèse de l'agenda jusqu'au ${sayFullDate(calHorizonISO())}. ${s.up.length} événement${s.up.length > 1 ? "s" : ""} à venir, ${s.contacts.length} interlocuteur${s.contacts.length > 1 ? "s" : ""}.`];
  if (s.contacts.length) parts.push("Avec qui : " + s.contacts.slice(0, 12).map((p) => `${p.name}, ${p.n} rendez-vous${p.next ? ", le prochain " + sayDate(p.next.date) : ""}`).join(". ") + ".");
  parts.push(s.noGuests.length ? `Invités à trouver, ${s.noGuests.length} : ` + s.noGuests.slice(0, 10).map((e) => `${e.title}, ${calWhen(e)}`).join(". ") + "." : "Tous les rendez-vous à venir ont au moins un invité.");
  if (s.waiting.length) parts.push(`Réponses en attente : ` + s.waiting.slice(0, 10).map((e) => e.title).join(", ") + ".");
  parts.push(s.prep.length ? `À préparer, ${s.prep.length} : ` + s.prep.slice(0, 10).map((x) => `${x.e.title}, ${calWhen(x.e)} : ${x.reasons.join(", ")}`).join(". ") + "." : "Rien qui demande une préparation particulière.");
  return parts.join("\n\n");
}
function agendaText(upcoming, overdue) {
  const parts = [];
  if (overdue.length) parts.push(`En retard, ${overdue.length} : ` + overdue.slice(0, 10).map((e) => `${e.title}, prévu le ${sayFullDate(e.date)}`).join(". ") + ".");
  const byDay = {};
  upcoming.slice(0, 40).forEach((e) => (byDay[e.date] = byDay[e.date] || []).push(e));
  Object.keys(byDay).sort().forEach((d) => parts.push(`${sayDate(d).charAt(0).toUpperCase() + sayDate(d).slice(1)} : ` + byDay[d].map((e) => `${e.kind ? e.kind + ", " : ""}${e.title}${sayTime(e.time)}`).join(". ") + "."));
  return parts.length ? parts.join("\n\n") : "Rien de planifié.";
}
// ----------------------------- Rendez-vous -----------------------------
function rdvWhen(r) {
  if (!r.date) return "Date à définir";
  return fmtDate(r.date) + (r.time ? ` · ${r.time}` : "");
}
function renderRendezvous() {
  if (view.detailId && String(view.detailId).indexOf("gcal:") === 0) return renderCalEventDetail(String(view.detailId).slice(5));
  if (view.detailId) return renderRendezvousDetail(view.detailId);
  const today = todayISO();
  const sorted = [...state.rendezvous].sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999") || (a.time || "").localeCompare(b.time || ""));
  const upcoming = sorted.filter((r) => (r.date || "9999") >= today);
  const past = sorted.filter((r) => (r.date || "0") < today).reverse();
  // Événements de l'agenda Google (lecture seule), à côté des rendez-vous saisis ici.
  const gAll = calSorted();
  const gUp = gAll.filter((e) => e.date >= today);
  const gPast = gAll.filter((e) => e.date < today).reverse();
  const gCard = (e) => {
    const who = calPeople(e).map((p) => p.name).join(", ") || e.organizer || "";
    const sub = [calWhen(e), who, e.location ? `📍 ${e.location}` : null].filter(Boolean).join(" · ");
    return `<div class="row" data-cal-open="${esc(e.id)}" style="border-left-color:var(--positive)">
      <span class="ic">🗓️</span>
      <div class="grow"><div class="r-title">${esc(e.title)}</div><div class="r-sub">${esc(sub)}</div></div>
      <span class="muted">›</span></div>`;
  };
  const card = (r) => {
    const who = r.withName || (r.contactId ? contactName(state.contacts.find((c) => c.id === r.contactId) || {}) : "");
    const sub = [who, r.location ? `📍 ${esc(r.location)}` : null, r.missionId ? esc(missionTitle(r.missionId)) : null].filter(Boolean).join(" · ");
    return `<div class="row" data-open-rdv="${r.id}" style="border-left-color:var(--primary)">
      <div class="grow"><div class="r-title">${esc(r.title || "Rendez-vous")}</div>
        <div class="r-sub">${esc(rdvWhen(r))}${sub ? ` · ${sub}` : ""}</div></div>
      <span class="muted">›</span></div>`;
  };
  return `<div class="toolbar"><div class="page-title grow" style="margin:0">Rendez-vous</div>
      <button class="btn" data-add-rdv>+ Nouveau rendez-vous</button></div>
    ${calNotice()}
    <div class="section-h">À venir <span class="muted">(${upcoming.length})</span></div>
    <div class="list">${upcoming.length ? upcoming.map(card).join("") : '<div class="muted" style="padding:4px 2px">Aucun rendez-vous à venir.</div>'}</div>
    ${calLinked() ? `<div class="section-h">🗓️ Agenda Google · à venir <span class="muted">(${gUp.length})</span></div>
    <div class="list">${gUp.length ? gUp.map(gCard).join("") : `<div class="muted" style="padding:4px 2px;font-size:14px">${calBusy ? "Lecture de l'agenda Google…" : "Aucun événement à venir dans l'agenda Google."}</div>`}</div>` : ""}
    ${past.length ? `<div class="section-h">Passés <span class="muted">(${past.length})</span></div><div class="list">${past.map(card).join("")}</div>` : ""}
    ${calLinked() && gPast.length ? `<div class="section-h">🗓️ Agenda Google · passés <span class="muted">(${gPast.length})</span></div><div class="list">${gPast.slice(0, 60).map(gCard).join("")}</div>` : ""}
    ${calFooter()}
    <button class="btn fab" data-add-rdv>+</button>`;
}
function renderRendezvousDetail(id) {
  const r = state.rendezvous.find((x) => x.id === id);
  if (!r) { view.detailId = null; return renderRendezvous(); }
  const ctOpts = ['<option value="">— Saisie libre —</option>'].concat(
    state.contacts.map((c) => `<option value="${c.id}" ${c.id === r.contactId ? "selected" : ""}>${esc(contactName(c))}</option>`)
  ).join("");
  return `<button class="back" data-back-rdv>‹ Rendez-vous</button>
    <div class="page-title">${esc(r.title || "Rendez-vous")}</div>
    <div class="card">
      <label class="field"><span>Objet</span><input data-bind="rendezvous|${r.id}|title" value="${esc(r.title)}" placeholder="Ex. Point mensuel"/></label>
      <label class="field"><span>Date</span><input type="date" data-bind="rendezvous|${r.id}|date" value="${esc(r.date || "")}"/></label>
      <label class="field"><span>Heure</span><input type="time" data-bind="rendezvous|${r.id}|time" value="${esc(r.time || "")}"/></label>
      <label class="field"><span>Lieu / lien</span><input data-bind="rendezvous|${r.id}|location" value="${esc(r.location)}" placeholder="Adresse, visio…"/></label>
      <label class="field"><span>Avec (contact)</span><select data-rdv-contact="${r.id}" data-rerender>${ctOpts}</select></label>
      <label class="field"><span>Avec (libre)</span><input data-bind="rendezvous|${r.id}|withName" value="${esc(r.withName)}"/></label>
      <label class="field"><span>Projet</span>${missionSelect(`rendezvous|${r.id}|missionId`, r.missionId)}</label>
      <label class="field"><span>Notes</span><textarea data-bind="rendezvous|${r.id}|notes">${esc(r.notes)}</textarea></label>
    </div>
    <div style="margin-top:18px"><button class="btn danger small" data-del-rdv="${r.id}">Supprimer le rendez-vous</button></div>`;
}

// ----------------------------- Planning (agenda consolidé) -----------------------------
function planningEvents() {
  const ev = [];
  state.tasks.forEach((t) => {
    if ((t.status || "aFaire") === "termine") return;
    if (taskIsMultiDay(t)) {
      // Tâche étalée : présente chaque jour de son étendue avec sa part de charge, l'échéance en dernier.
      // Les jours déjà passés ne sont pas repris (seule l'échéance dépassée compte comme retard).
      const sp = taskSpan(t), share = taskDailyLoad(t), today = todayISO();
      taskLoadDays(t).filter((d) => d >= today || d === sp.end).forEach((d) => ev.push({ date: d, time: "", kind: d === sp.end ? "Tâche · échéance" : `Tâche · ${share ? fmtEstim(share) + " ce jour" : "en cours"}`, ic: d === sp.end ? "✅" : "🛠️", title: t.title || "Tâche", color: deadlineColor(daysUntil(sp.end)), section: "tasks", detailId: t.id, taskId: t.id }));
      return;
    }
    if (!t.dueDate) return;
    ev.push({ date: t.dueDate, time: "", kind: "Tâche" + (t.estimationMin ? ` · ${fmtEstim(t.estimationMin)}` : ""), ic: "✅", title: t.title || "Tâche", color: deadlineColor(daysUntil(t.dueDate)), section: "tasks", detailId: t.id, taskId: t.id });
  });
  state.actions.forEach((a) => {
    if (!a.dueDate || a.closed) return;
    ev.push({ date: a.dueDate, time: "", kind: "Action", ic: "🎫", title: a.title || "Action", color: deadlineColor(daysUntil(a.dueDate)), section: "actions", detailId: a.id });
  });
  state.rendezvous.forEach((r) => {
    if (!r.date) return;
    ev.push({ date: r.date, time: r.time || "", kind: "RDV", ic: "📅", title: r.title || "Rendez-vous", color: "var(--primary)", section: "rendezvous", detailId: r.id });
  });
  // Agenda Google : uniquement à partir d'aujourd'hui, pour ne pas gonfler « En retard ».
  const today = todayISO();
  calendar.events.forEach((e) => {
    if (!e.date || e.date < today) return;
    const who = calPeople(e).map((p) => p.name).join(", ");
    ev.push({
      date: e.date, time: e.time || "", kind: who ? `Agenda · ${who}` : "Agenda", ic: "🗓️",
      title: e.title, color: "var(--positive)", section: "rendezvous", detailId: "gcal:" + e.id
    });
  });
  return ev.sort((a, b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || ""));
}
let planningTab = "rdv", planningDate = todayISO();
// « Planning » regroupe les rendez-vous (saisis ici et agenda Google), l'emploi du temps, l'agenda et la synthèse.
const PLANNING_TABS = [["rdv", "Rendez-vous"], ["grille", "Emploi du temps"], ["agenda", "Agenda"], ["synthese", "Synthèse agenda"]];
function renderPlanningHub() {
  if (view.detailId) return renderRendezvous();   // fiche d'un rendez-vous ou d'un événement Google
  const tabs = PLANNING_TABS.map(([id, lbl]) => `<button class="chip ${planningTab === id ? "active" : ""}" data-ptab="${id}">${lbl}</button>`).join("");
  const body = planningTab === "rdv" ? renderRendezvous().replace('<div class="page-title grow" style="margin:0">Rendez-vous</div>', '<span class="grow"></span>')
    : planningTab === "grille" ? renderTimetable() : planningTab === "synthese" ? renderCalSummary() : renderAgenda();
  return `<div class="page-title">Planning</div><div class="chip-row" style="margin-bottom:14px">${tabs}</div>${body}${planningTab === "grille" ? calHint() : ""}${tts.kind === "text" ? ttsBarHtml() : ""}`;
}
function renderPlanning() { return renderPlanningHub(); }
function renderAgenda() {
  const today = todayISO();
  const all = planningEvents();
  const overdue = all.filter((e) => e.date < today);
  const upcoming = all.filter((e) => e.date >= today);
  const evRow = (e) => {
    const extra = [e.time || null, e.kind].filter(Boolean).join(" · ");
    return `<div class="row" data-plan-open="${e.section}" data-plan-id="${e.detailId || ""}" style="border-left-color:${e.color}">
      <span class="ic">${e.ic}</span>
      <div class="grow"><div class="r-title">${esc(e.title)}</div><div class="r-sub">${esc(extra)}</div></div></div>`;
  };
  // Regroupement des à-venir par date
  let groupsHtml = "";
  let curDate = null, buf = [];
  const flush = () => { if (buf.length) { const load = dayLoad(curDate); groupsHtml += `<div class="plan-day">${esc(fmtDate(curDate))}${curDate === today ? " · aujourd'hui" : ""}${load ? ` <span class="muted" style="font-weight:400">· charge estimée ${esc(fmtEstim(load))}</span>` : ""}</div><div class="list">${buf.join("")}</div>`; buf = []; } };
  upcoming.forEach((e) => { if (e.date !== curDate) { flush(); curDate = e.date; } buf.push(evRow(e)); });
  flush();
  const overdueHtml = overdue.length
    ? `<div class="section-h" style="color:#d23c3c">En retard <span class="muted">(${overdue.length})</span></div><div class="list">${overdue.map(evRow).join("")}</div>`
    : "";
  const empty = !all.length ? '<div class="center-empty">Rien de planifié.<br>Ajoute des échéances aux tâches/actions ou crée des rendez-vous.</div>' : "";
  ttsTexts.agenda = agendaText(upcoming, overdue);
  return `<div class="toolbar"><span class="grow"></span>
      <button class="btn" data-add-rdv>+ Rendez-vous</button></div>
    ${all.length ? ttsTextControls(ttsTexts.agenda, "agenda", "Lire l'agenda") : ""}
    <div class="muted" style="font-size:13px;margin-bottom:12px">Échéances des tâches et des actions ouvertes, rendez-vous et événements de l'agenda Google — par ordre chronologique.</div>
    ${calNotice()}
    ${empty}${overdueHtml}
    ${upcoming.length ? `<div class="section-h">À venir <span class="muted">(${upcoming.length})</span></div>${groupsHtml}` : ""}
    ${calFooter()}`;
}

// ----------------------------- Emploi du temps (grille + glisser-déposer) -----------------------------
const DAY_START = 390;      // 6h30 en minutes
const DAY_END = 1350;       // 22h30
const SNAP = 5;             // pas de 5 minutes
const DEFAULT_DUR = 45;     // durée par défaut d'un créneau
const MIN_DUR = 5;          // durée minimale
const PX_PER_MIN = 1.05;    // échelle verticale
const snap = (m) => Math.round(m / SNAP) * SNAP;
const clampStart = (m) => Math.max(DAY_START, Math.min(DAY_END - MIN_DUR, m));
function fmtMin(m) { const h = Math.floor(m / 60), mn = m % 60; return `${h}:${String(mn).padStart(2, "0")}`; }
function slotEnd(s) { return (s.start || DAY_START) + (s.duration || DEFAULT_DUR); }
function daySlots(date) { return state.slots.filter((s) => s.date === date).sort((a, b) => (a.start || 0) - (b.start || 0)); }
// Répartition en colonnes des créneaux qui se chevauchent.
function layoutSlots(slots) {
  const out = []; let cluster = [], clusterEnd = -1;
  const flush = () => {
    if (!cluster.length) return;
    const cols = [];
    cluster.forEach((s) => {
      let ci = cols.findIndex((col) => col.every((o) => slotEnd(o) <= s.start || o.start >= slotEnd(s)));
      if (ci === -1) { cols.push([s]); ci = cols.length - 1; } else cols[ci].push(s);
      s._col = ci;
    });
    cluster.forEach((s) => out.push({ s, col: s._col, cols: cols.length }));
    cluster = []; clusterEnd = -1;
  };
  slots.forEach((s) => {
    if (cluster.length && s.start >= clusterEnd) flush();
    cluster.push(s); clusterEnd = Math.max(clusterEnd, slotEnd(s));
  });
  flush();
  return out;
}
function slotTask(s) { return s && s.taskId ? state.tasks.find((t) => t.id === s.taskId) : null; }
function toggleSlotTask(slotId) {
  const s = state.slots.find((x) => x.id === slotId); const t = slotTask(s);
  if (!t) return;
  const done = (t.status || "aFaire") === "termine";
  t.status = done ? "enCours" : "termine";
  save(); render();
  toast(done ? "Tâche rouverte." : "Tâche marquée terminée ✓");
}
// Petit message de confirmation éphémère.
function toast(msg) {
  const old = document.getElementById("toast"); if (old) old.remove();
  const el = document.createElement("div");
  el.id = "toast"; el.className = "toast"; el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => { if (el.parentNode) el.remove(); }, 2600);
}
function unscheduledTasks() {
  const planned = new Set(state.slots.filter((s) => s.taskId).map((s) => s.taskId));
  return state.tasks.filter((t) => (t.status || "aFaire") !== "termine" && !planned.has(t.id))
    .sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
}
// Pseudo-créneaux (non modifiables) construits à partir de l'agenda Google,
// pour que les événements se placent dans la grille sans recouvrir les créneaux.
function calDaySlots(date) {
  return calendar.events
    .filter((e) => e.date === date && !e.allDay && e.time)
    .map((e) => {
      const [h, mn] = e.time.split(":").map(Number);
      const start = clampStart(snap(h * 60 + mn));
      const duration = Math.max(MIN_DUR, Math.min(snap(e.mins || DEFAULT_DUR), DAY_END - start));
      return { id: "gcal:" + e.id, cal: e, start, duration, title: e.title };
    })
    .sort((a, b) => a.start - b.start);
}
const calAllDay = (date) => calendar.events.filter((e) => e.date === date && e.allDay);
function renderTimetable() {
  const date = planningDate, today = todayISO();
  const slots = daySlots(date);
  const gslots = calDaySlots(date);
  const laid = layoutSlots([...slots, ...gslots].sort((a, b) => (a.start || 0) - (b.start || 0)));
  const height = Math.round((DAY_END - DAY_START) * PX_PER_MIN);
  // lignes et libellés horaires
  let lines = "", labels = "";
  for (let m = DAY_START; m <= DAY_END; m += 30) {
    const y = Math.round((m - DAY_START) * PX_PER_MIN);
    const full = m % 60 === 0;
    lines += `<div class="tt-line ${full ? "full" : ""}" style="top:${y}px"></div>`;
    if (full) labels += `<div class="tt-label" style="top:${y}px">${fmtMin(m)}</div>`;
  }
  // créneaux
  const blocks = laid.map(({ s, col, cols }) => {
    const top = Math.round(((s.start || DAY_START) - DAY_START) * PX_PER_MIN);
    const h = Math.max(Math.round((s.duration || DEFAULT_DUR) * PX_PER_MIN), 12);
    const w = 100 / cols, left = col * w;
    if (s.cal) {
      const e = s.cal;
      const who = calPeople(e).map((p) => p.name).join(", ") || e.organizer || "";
      return `<div class="tt-slot tt-cal" data-cal-slot="${esc(e.id)}" style="top:${top}px;height:${h}px;left:calc(${left}% + 2px);width:calc(${w}% - 4px)">
        <div class="tt-slot-t">🗓️ ${esc(e.title)}</div>
        <div class="tt-slot-h">${esc(e.time)}${e.endTime ? "–" + esc(e.endTime) : ""}${who ? " · " + esc(who) : ""}</div></div>`;
    }
    const t = slotTask(s), done = !!t && (t.status || "aFaire") === "termine";
    const color = done ? "var(--positive)" : (s.taskId ? "var(--primary)" : "var(--activity)");
    const tick = t ? `<button class="tt-done" data-slot-done="${s.id}" title="${done ? "Rouvrir la tâche" : "Marquer la tâche terminée"}">${done ? "✓" : "○"}</button>` : "";
    return `<div class="tt-slot${done ? " done" : ""}" data-slot="${s.id}" style="top:${top}px;height:${h}px;left:calc(${left}% + 2px);width:calc(${w}% - 4px);border-left-color:${color}">
      ${tick}<div class="tt-slot-t">${esc(s.title || "Créneau")}</div>
      <div class="tt-slot-h">${fmtMin(s.start)} – ${fmtMin(slotEnd(s))} · ${s.duration} min${done ? " · terminée" : ""}</div>
      <div class="tt-resize" data-resize="${s.id}"></div></div>`;
  }).join("");
  // trait de l'heure courante
  let nowLine = "";
  if (date === today) {
    const n = new Date(); const cur = n.getHours() * 60 + n.getMinutes();
    if (cur >= DAY_START && cur <= DAY_END) nowLine = `<div class="tt-now" style="top:${Math.round((cur - DAY_START) * PX_PER_MIN)}px"></div>`;
  }
  // tâches à planifier
  const chips = unscheduledTasks().map((t) => {
    const c = t.dueDate ? deadlineColor(daysUntil(t.dueDate)) : "var(--line)";
    return `<div class="tt-chip" data-drag-task="${t.id}" style="border-left-color:${c}">${esc(t.title || "Tâche")}${t.dueDate ? `<span class="muted"> · ${fmtDate(t.dueDate)}</span>` : ""}</div>`;
  }).join("");
  const total = slots.reduce((t, s) => t + (s.duration || 0), 0);
  const d = new Date(date + "T12:00:00");
  const dLabel = d.toLocaleDateString("fr-FR", { weekday: "long", day: "2-digit", month: "long" });
  const allDay = calAllDay(date);
  const allDayHtml = allDay.length
    ? `<div class="tt-allday">${allDay.map((e) => `<div class="tt-allday-i" data-cal-slot="${esc(e.id)}">🗓️ ${esc(e.title)}</div>`).join("")}</div>`
    : "";
  const gCount = gslots.length + allDay.length;
  return `<div class="toolbar">
      <button class="btn ghost small" data-day="-1">‹</button>
      <div class="grow" style="text-align:center"><strong style="text-transform:capitalize">${esc(dLabel)}</strong>
        <div class="muted" style="font-size:12px">${slots.length} créneau(x) · ${fmtDuration(total * 60)}${gCount ? ` · ${gCount} événement(s) d'agenda` : ""}</div></div>
      <button class="btn ghost small" data-day="1">›</button>
      <button class="btn secondary small" data-day-today>Aujourd'hui</button>
      <button class="btn small" data-add-slot>+ Créneau</button></div>
    <div class="tt-help muted">Glisse une tâche dans la grille pour la planifier · clique un créneau vide pour en créer un (45 min) · glisse un créneau pour le déplacer, sa base pour le redimensionner (pas de 5 min). Les blocs 🗓️ viennent de ton agenda Google (lecture seule).</div>
    ${calNotice(true)}${allDayHtml}
    <div class="tt-layout">
      <div class="tt-side">
        <div class="section-h" style="margin-top:0">À planifier <span class="muted">(${unscheduledTasks().length})</span></div>
        <div class="tt-chips">${chips || '<div class="muted" style="font-size:13px">Aucune tâche en attente.</div>'}</div>
      </div>
      <div class="tt-wrap">
        <div class="tt-gutter" style="height:${height}px">${labels}</div>
        <div class="tt-grid" id="ttGrid" style="height:${height}px">${lines}${nowLine}${blocks}</div>
      </div>
    </div>`;
}
function slotEditor(id) {
  const s = state.slots.find((x) => x.id === id); if (!s) return;
  const task = s.taskId ? state.tasks.find((t) => t.id === s.taskId) : null;
  const misOpts = ['<option value="">Aucun projet</option>'].concat(sortedMissions().map((m) => `<option value="${m.id}" ${m.id === s.missionId ? "selected" : ""}>${esc(m.title || "Sans titre")}</option>`)).join("");
  showModal(`<div class="modal-head"><strong class="grow">Créneau</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <label class="field"><span>Intitulé</span><input id="slTitle" value="${esc(s.title)}"/></label>
    <label class="field"><span>Date</span><input type="date" id="slDate" value="${esc(s.date)}"/></label>
    <div class="inline">
      <label class="field grow"><span>Début</span><input type="time" id="slStart" step="300" value="${String(Math.floor(s.start / 60)).padStart(2, "0")}:${String(s.start % 60).padStart(2, "0")}"/></label>
      <label class="field grow"><span>Durée (min)</span><input type="number" id="slDur" min="${MIN_DUR}" step="${SNAP}" value="${s.duration}"/></label>
    </div>
    <label class="field"><span>Projet</span><select id="slMission">${misOpts}</select></label>
    <label class="field"><span>Notes</span><textarea id="slNotes">${esc(s.notes)}</textarea></label>
    ${task ? `<div class="muted" style="font-size:13px">Lié à la tâche « ${esc(task.title || "")} » · statut : <strong>${esc(taskStatusLabel(task.status))}</strong>.</div>` : ""}
    <div class="inline" style="margin-top:12px">
      <button class="btn" id="slSave">Enregistrer</button>
      ${task ? `<button class="btn secondary small" id="slDone">${(task.status || "aFaire") === "termine" ? "↺ Rouvrir la tâche" : "✓ Marquer la tâche terminée"}</button>` : ""}
      <span class="grow"></span>
      <button class="btn danger small" id="slDel">Supprimer</button></div>`);
  document.querySelector("[data-modal-close]").onclick = closeModal;
  document.getElementById("slSave").onclick = () => {
    s.title = document.getElementById("slTitle").value;
    s.date = document.getElementById("slDate").value || s.date;
    const tv = document.getElementById("slStart").value;
    if (tv) { const [h, mn] = tv.split(":").map(Number); s.start = clampStart(snap(h * 60 + mn)); }
    s.duration = Math.max(MIN_DUR, snap(parseInt(document.getElementById("slDur").value, 10) || DEFAULT_DUR));
    if (s.start + s.duration > DAY_END) s.duration = DAY_END - s.start;
    s.missionId = document.getElementById("slMission").value || null;
    s.notes = document.getElementById("slNotes").value;
    save(); closeModal(); render();
  };
  const done = document.getElementById("slDone");
  if (done) done.onclick = () => { closeModal(); toggleSlotTask(id); };
  document.getElementById("slDel").onclick = () => { state.slots = state.slots.filter((x) => x.id !== id); save(); closeModal(); render(); };
}

// ----------------------------- Interactions -----------------------------
function findMission(id) { return state.missions.find((m) => m.id === id); }
function findEntry(m, id) { return (m.entries || []).find((e) => e.id === id); }

function wire() {
  const c = document.getElementById("content");

  // liaison générique des champs top-niveau : data-bind="collection|id|field"
  c.querySelectorAll("[data-bind]").forEach((el) => {
    const [coll, id, field] = el.dataset.bind.split("|");
    const h = () => { const o = (state[coll] || []).find((x) => x.id === id); if (!o) return; const nv = el.type === "number" ? (parseFloat(el.value) || 0) : el.value; if (coll === "missions" && field === "statusCode" && o[field] !== nv) journalLog(id, "projet", `Statut du projet : ${statusLabel(nv)}`); o[field] = nv; if (coll === "recordings" && field === "title") journalRecording(o); save(); if (el.dataset.rerender !== undefined) render(); };
    el.addEventListener("change", h); el.addEventListener("blur", h);
  });

  // ouvertures
  c.querySelectorAll("[data-open-mission]").forEach((r) => r.onclick = () => openDetail("missions", r.dataset.openMission));
  c.querySelectorAll("[data-open-contact]").forEach((r) => r.onclick = () => openDetail("contacts", r.dataset.openContact));
  c.querySelectorAll("[data-open-company]").forEach((r) => r.onclick = () => openDetail("groupe", r.dataset.openCompany));
  c.querySelectorAll("[data-open-invoice]").forEach((r) => r.onclick = (e) => { if (r.tagName === "A") e.preventDefault(); openDetail("finances", r.dataset.openInvoice); });
  const back = c.querySelector("[data-back]"); if (back) back.onclick = () => { view.detailId = null; render(); };
  const backInv = c.querySelector("[data-back-invoice]"); if (backInv) backInv.onclick = () => { view.detailId = null; render(); };

  // ajouts
  c.querySelectorAll("[data-add-mission]").forEach((b) => b.onclick = () => { const m = { id: uid(), title: "", statusCode: "aDemarrer", companyId: null, startDate: todayISO(), createdAt: Date.now(), entries: [] }; state.missions.push(m); save(); openDetail("missions", m.id); });
  c.querySelectorAll("[data-add-contact]").forEach((b) => b.onclick = () => { const x = { id: uid(), firstName: "", lastName: "", organization: "", jobTitle: "", email: "", phone: "", address: "", linkedIn: "", category: "client", notes: "", companyId: null }; state.contacts.push(x); save(); openDetail("contacts", x.id); });
  c.querySelectorAll("[data-add-company]").forEach((b) => b.onclick = () => { const x = { id: uid(), name: "", legalForm: "", role: "filiale", notes: "", initialCashBalance: 0, cashBalanceDate: todayISO(), activities: [] }; state.companies.push(x); save(); openDetail("groupe", x.id); });
  c.querySelectorAll("[data-add-invoice]").forEach((b) => b.onclick = () => { const x = { id: uid(), title: "", reference: "", direction: "recette", status: "aEmettre", amount: 0, vatRate: 20, startDate: todayISO(), hasDueDate: false, dueDate: "", paymentDate: "", companyId: null, contactId: null, categoryName: "", payMode: "compte", accountId: null, associateId: null, receiptUrl: "", noReceipt: false }; state.invoices.push(x); save(); openDetail("finances", x.id); });

  // suppressions
  c.querySelectorAll("[data-del-mission]").forEach((b) => b.onclick = () => { if (confirm("Supprimer ce projet ? Ses tâches sont conservées, sans projet.")) { state.tasks.forEach((t) => { if (t.missionId === b.dataset.delMission) t.missionId = null; }); state.missions = state.missions.filter((m) => m.id !== b.dataset.delMission); save(); go("missions"); } });
  c.querySelectorAll("[data-del-contact]").forEach((b) => b.onclick = () => { if (confirm("Supprimer ce contact ?")) { state.contacts = state.contacts.filter((x) => x.id !== b.dataset.delContact); save(); go("contacts"); } });
  c.querySelectorAll("[data-del-company]").forEach((b) => b.onclick = () => { if (confirm("Supprimer cette société ?")) { state.companies = state.companies.filter((x) => x.id !== b.dataset.delCompany); save(); go("groupe"); } });
  c.querySelectorAll("[data-inv-remplacer]").forEach((b) => b.onclick = () => ouvrirRemplacer(b.dataset.invRemplacer));
  c.querySelectorAll("[data-del-invoice]").forEach((b) => b.onclick = () => { if (confirm("Supprimer cette facture ?")) { state.invoices = state.invoices.filter((x) => x.id !== b.dataset.delInvoice); save(); view.detailId = null; go("finances"); } });

  // activités (société)
  c.querySelectorAll("[data-add-act]").forEach((b) => b.onclick = () => { const co = state.companies.find((x) => x.id === b.dataset.addAct); if (!co) return; (co.activities = co.activities || []).push({ id: uid(), name: "", detail: "" }); save(); render(); });
  c.querySelectorAll("[data-del-act]").forEach((b) => b.onclick = () => { const co = state.companies.find((x) => x.id === b.dataset.c); if (!co) return; co.activities = (co.activities || []).filter((a) => a.id !== b.dataset.delAct); save(); render(); });
  c.querySelectorAll("[data-actfield]").forEach((el) => { const h = () => { const co = state.companies.find((x) => x.id === el.dataset.c); const a = (co.activities || []).find((z) => z.id === el.dataset.a); if (a) { a[el.dataset.actfield] = el.value; save(); } }; el.addEventListener("change", h); el.addEventListener("blur", h); });

  // onglets Finances
  c.querySelectorAll("[data-ftab]").forEach((b) => b.onclick = () => { financeTab = b.dataset.ftab; render(); });
  c.querySelectorAll("[data-go]").forEach((b) => b.onclick = () => go(b.dataset.go));
  wireBanque(c);
  wireTransactions(c);
  wireRapprochement(c);
  wireResultat(c);
  wireInvoiceDetail(c);
  // pilotage
  const py = c.querySelector("[data-period-year]"); if (py) py.onchange = () => { cdrPeriod.year = Number(py.value) || 0; if (!cdrPeriod.year) cdrPeriod.month = 0; render(); };
  const pm = c.querySelector("[data-period-month]"); if (pm) pm.onchange = () => { cdrPeriod.month = Number(pm.value) || 0; render(); };
  c.querySelectorAll("[data-tva]").forEach((el) => el.onchange = () => { const k = el.dataset.tva; tvaPeriod[k] = k === "mode" || k === "regime" ? el.value : Number(el.value); if (k === "mode") tvaPeriod.index = el.value === "mois" ? new Date().getMonth() + 1 : Math.floor(new Date().getMonth() / 3) + 1; render(); });
  c.querySelectorAll("[data-export-tva]").forEach((b) => b.onclick = () => printReport("choice - TVA " + tvaLabel(tvaPeriod), "TVA · " + tvaLabel(tvaPeriod), reportTVA()));
  // Contrôle de la TVA : ouvrir un groupe, aligner une écriture ou tout le groupe, régler les catégories.
  c.querySelectorAll("[data-tvac-ouvrir]").forEach((b) => b.onclick = () => { const k = b.dataset.tvacOuvrir; tvaCtrlOuverts[k] = !tvaCtrlOuverts[k]; render(); });
  c.querySelectorAll("[data-tvac]").forEach((b) => b.onclick = () => {
    const [k, id] = b.dataset.tvac.split("|"), g = TVA_GROUPES.find((x) => x[0] === k), x = g && (tvaControle(tvaPeriod.year)[k] || []).find((y) => y.v.id === id);
    if (x && tvaAligner(x, g[2])) { save(); render(); toast(g[2] === "lue" ? `TVA de ${euros(x.tvaCible)} récupérée ✓` : "TVA retirée : la dépense compte son TTC ✓"); }
  });
  c.querySelectorAll("[data-tvac-tout]").forEach((b) => b.onclick = () => {
    const k = b.dataset.tvacTout, g = TVA_GROUPES.find((x) => x[0] === k); if (!g) return;
    const l = (tvaControle(tvaPeriod.year)[k] || []).filter((x) => k !== "aRecuperer" || x.applicable);
    if (!l.length || !confirm(g[2] === "lue" ? `Prendre la TVA lue sur le justificatif pour ${l.length} dépenses ? Leur montant TTC ne change pas.` : `Retirer la TVA de ${l.length} dépenses ? Leur montant TTC ne change pas.`)) return;
    let n = 0; l.forEach((x) => { if (tvaAligner(x, g[2])) n++; });
    save(); render(); toast(`${n} écriture${n > 1 ? "s" : ""} alignée${n > 1 ? "s" : ""} ✓`);
  });
  c.querySelectorAll("[data-tvac-cats]").forEach((a) => a.onclick = (e) => { e.preventDefault(); financeTab = "categories"; render(); window.scrollTo(0, 0); });
  c.querySelectorAll("[data-pay-sel]").forEach((el) => el.onchange = () => { paySel[el.dataset.paySel] = el.checked; render(); });
  const sa = c.querySelector("[data-sepa-acc]"); if (sa) sa.onchange = () => { sepaAccount = sa.value; };
  c.querySelectorAll("[data-pay-done]").forEach((b) => b.onclick = () => { const v = state.invoices.find((x) => x.id === b.dataset.payDone); if (!v) return; v.status = "payee"; v.paymentDate = todayISO(); if (!v.accountId && sepaAccount) v.accountId = sepaAccount; delete paySel[v.id]; save(); render(); });
  c.querySelectorAll("[data-sepa-gen]").forEach((b) => b.onclick = () => {
    const r = generateSepa(); if (!r) return;
    if (confirm(`Fichier de ${r.items.length} virement(s) téléchargé. Marquer ces factures payées aujourd'hui ?`)) { r.items.forEach((v) => { v.status = "payee"; v.paymentDate = todayISO(); v.accountId = sepaAccount; delete paySel[v.id]; }); save(); }
    render();
  });
  const by = c.querySelector("[data-budget-year]"); if (by) by.onchange = () => { budgetYear = Number(by.value); render(); };
  c.querySelectorAll("[data-budget]").forEach((el) => { const h = () => { setBudget(el.dataset.budget, budgetYear, el.value); }; el.addEventListener("change", () => { h(); render(); }); });

  // comptes bancaires (fiche société)
  c.querySelectorAll("[data-add-acc]").forEach((b) => b.onclick = () => { state.accounts.push({ id: uid(), companyId: b.dataset.addAcc, name: "", initialBalance: 0, balanceDate: todayISO() }); save(); render(); });
  c.querySelectorAll("[data-del-acc]").forEach((b) => b.onclick = () => {
    const id = b.dataset.delAcc, used = state.invoices.filter((v) => v.accountId === id).length;
    if (!confirm(`Supprimer ce compte ?${used ? `\n${used} facture(s) y sont rattachées : elles repasseront « compte non précisé ».` : ""}`)) return;
    if (used) state.invoices.forEach((v) => { if (v.accountId === id) v.accountId = null; });
    state.accounts = state.accounts.filter((a) => a.id !== id); save(); render();
  });
  c.querySelectorAll("[data-accfield]").forEach((el) => { const h = () => { const a = state.accounts.find((x) => x.id === el.dataset.acc); if (!a) return; a[el.dataset.accfield] = el.type === "number" ? (parseFloat(el.value) || 0) : el.value; save(); if (el.type === "number") render(); }; el.addEventListener("change", h); el.addEventListener("blur", h); });

  // règlement d'une facture
  c.querySelectorAll("[data-pay-mode]").forEach((sel) => sel.onchange = () => { const v = state.invoices.find((x) => x.id === sel.dataset.payMode); if (!v) return; v.payMode = sel.value; if (v.payMode === "associe") v.accountId = null; else v.associateId = null; save(); render(); });
  c.querySelectorAll("[data-pay-account]").forEach((sel) => sel.onchange = () => { const v = state.invoices.find((x) => x.id === sel.dataset.payAccount); if (v) { v.accountId = sel.value || null; save(); render(); } });
  c.querySelectorAll("[data-pay-assoc]").forEach((sel) => sel.onchange = () => { const v = state.invoices.find((x) => x.id === sel.dataset.payAssoc); if (v) { v.associateId = sel.value || null; save(); render(); } });

  // compte courant d'associé
  c.querySelectorAll("[data-add-cca]").forEach((b) => b.onclick = () => ccaEditor(null, b.dataset.addCca));
  c.querySelectorAll("[data-edit-cca]").forEach((b) => b.onclick = () => ccaEditor(b.dataset.editCca));
  c.querySelectorAll("[data-cca-pas]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); rapDec()["va:" + b.dataset.ccaPas] = "non"; save(); render(); toast("Virement retiré du compte courant."); });

  // salaires
  const salMonth = c.querySelector("#salMonth"); if (salMonth) salMonth.onchange = () => { salaryMonth = salMonth.value; render(); };
  const shiftMonth = (delta) => { const cur = salaryMonth || (state.salaries.map((s) => s.month).sort().reverse()[0]) || new Date().toISOString().slice(0, 7); const d = new Date(cur + "-01T12:00:00"); d.setMonth(d.getMonth() + delta); salaryMonth = d.toISOString().slice(0, 7); render(); };
  const sp = c.querySelector("[data-sal-month-prev]"); if (sp) sp.onclick = () => shiftMonth(-1);
  const sn = c.querySelector("[data-sal-month-next]"); if (sn) sn.onclick = () => shiftMonth(1);
  const addSal = c.querySelector("[data-add-sal]"); if (addSal) addSal.onclick = () => salaryEditor(null);
  c.querySelectorAll("[data-edit-sal]").forEach((b) => b.onclick = () => salaryEditor(b.dataset.editSal));
  const genSal = c.querySelector("[data-sal-generate]");
  if (genSal) genSal.onclick = () => {
    const month = salaryMonth || (state.salaries.map((s) => s.month).sort().reverse()[0]);
    let n = 0; state.salaries.filter((s) => s.month === month).forEach((s) => { if (salaryGenerate(s)) n++; });
    save(); render(); toast(n ? `${n} écriture(s) générée(s).` : "Rien à générer.");
  };

  // catégories
  c.querySelectorAll("[data-add-cat]").forEach((b) => b.onclick = () => { ensureCatIds(); state.categories.push({ id: uid(), name: "", nature: b.dataset.addCat, sortIndex: state.categories.length }); save(); render(); });
  c.querySelectorAll("[data-del-cat]").forEach((b) => b.onclick = () => {
    const cat = state.categories.find((x) => x.id === b.dataset.delCat); if (!cat) return;
    const used = catUsage(cat.name);
    if (!confirm(`Supprimer la catégorie « ${cat.name || "sans nom"} » ?${used ? `\n${used} facture(s) l'utilisent : elles repasseront « à catégoriser ».` : ""}`)) return;
    if (used) state.invoices.forEach((v) => { if (v.categoryName === cat.name) v.categoryName = ""; });
    state.categories = state.categories.filter((x) => x.id !== b.dataset.delCat); save(); render();
  });
  c.querySelectorAll("[data-catfield]").forEach((el) => {
    const h = () => {
      const cat = state.categories.find((x) => x.id === el.dataset.cat); if (!cat) return;
      const field = el.dataset.catfield;
      if (field === "name") {
        const oldName = el.dataset.old, newName = el.value.trim();
        if (newName && newName !== oldName) state.invoices.forEach((v) => { if (v.categoryName === oldName) v.categoryName = newName; });
        cat.name = newName; el.dataset.old = newName; save();
      } else if (field === "tvaRecup") { cat.tvaRecup = el.checked; save(); render(); }
      else { cat.nature = el.value; save(); render(); }
    };
    el.addEventListener("change", h); el.addEventListener("blur", h);
  });

  // exports PDF / CSV
  const onclick = (sel, fn) => c.querySelectorAll(sel).forEach((b) => b.onclick = fn);
  onclick("[data-export-cdr]", () => printReport("choice - Compte de resultat", "Compte de résultat", reportCDR()));
  onclick("[data-export-treso]", () => printReport("choice - Tresorerie", "Trésorerie", reportTresorerie()));
  onclick("[data-export-dashboard]", () => printReport("choice - Tableau de bord", "Tableau de bord", reportDashboard()));
  onclick("[data-export-temps-pdf]", openTempsPdfDialog);
  onclick("[data-export-temps-csv]", exportTempsCSV);
  // Temps : bascule semaine/mois et navigation dans les périodes
  c.querySelectorAll("[data-ttab]").forEach((b) => b.onclick = () => { timeTab = b.dataset.ttab; render(); });
  c.querySelectorAll("[data-time-project]").forEach((b) => b.onclick = () => { timeProject = b.dataset.timeProject; render(); });
  const tBack = c.querySelector("[data-time-back]"); if (tBack) tBack.onclick = () => { timeProject = null; render(); };
  const tNav = c.querySelectorAll("[data-time-nav]");
  tNav.forEach((b) => b.onclick = () => {
    const step = Number(b.dataset.timeNav);
    const d = new Date(timeRef + "T12:00:00");
    if (timeTab === "annee") d.setFullYear(d.getFullYear() + step); else if (timeTab === "mois") d.setMonth(d.getMonth() + step); else d.setDate(d.getDate() + 7 * step);
    timeRef = iso(d); render();
  });
  const tNow = c.querySelector("[data-time-now]"); if (tNow) tNow.onclick = () => { timeRef = todayISO(); render(); };
  const lvS = c.querySelector("[data-leave-settings]"); if (lvS) lvS.onclick = leaveSettings;
  const lvA = c.querySelector("[data-leave-adjust]"); if (lvA) lvA.onclick = leaveAdjust;
  onclick("[data-export-factures]", exportFacturesCSV);

  // outils PDF
  c.querySelectorAll("[data-pdftab]").forEach((b) => b.onclick = () => { pdfTool = b.dataset.pdftab; pdfLog = ""; render(); });
  c.querySelectorAll("[data-doctab]").forEach((b) => b.onclick = () => { docTab = b.dataset.doctab; render(); });
  const pdfAdd = c.querySelector("[data-pdf-add]");
  if (pdfAdd) pdfAdd.onclick = () => {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = ".pdf,application/pdf"; inp.multiple = (pdfTool === "fusion");
    inp.onchange = async () => {
      const files = Array.from(inp.files || []);
      if (!files.length) return;
      if (pdfTool !== "fusion") pdfFiles = [];
      for (const f of files) {
        const buf = new Uint8Array(await f.arrayBuffer());
        pdfFiles.push({ name: f.name, size: buf.length, bytes: buf });
      }
      pdfLog = ""; render();
    };
    inp.click();
  };
  c.querySelectorAll("[data-pdf-del]").forEach((b) => b.onclick = () => { pdfFiles.splice(Number(b.dataset.pdfDel), 1); render(); });
  c.querySelectorAll("[data-pdf-move]").forEach((b) => b.onclick = () => {
    const i = Number(b.dataset.i), j = i + Number(b.dataset.pdfMove);
    if (j < 0 || j >= pdfFiles.length) return;
    const [x] = pdfFiles.splice(i, 1); pdfFiles.splice(j, 0, x); render();
  });
  const pdfClear = c.querySelector("[data-pdf-clear]"); if (pdfClear) pdfClear.onclick = () => { pdfFiles = []; pdfLog = ""; render(); };
  const pdfRun = c.querySelector("[data-pdf-run]");
  if (pdfRun) pdfRun.onclick = () => {
    if (pdfTool === "fusion") pdfMerge(); else pdfToMarkdown();
  };

  // bascule Markdown / PDF du lecteur
  c.querySelectorAll("[data-rkind]").forEach((b) => b.onclick = () => { reader.kind = b.dataset.rkind; saveReader(); render(); });

  // lecteur PDF
  if (view.section === "reader" && reader.kind === "pdf") {
    if (!pdfBusyR && !pdfLib.docs.length && window.DriveSync && DriveSync.isConnected()) refreshPdfs();
    const curP = currentPdf();
    if (curP && (!pdfOpen || pdfOpen.id !== curP.id) && !pdfBusyR && !pdfError) openPdf(curP.id);
    if (pdfOpen) paintPdfPages();
  }
  const pdfrRef = c.querySelector("[data-pdfr-refresh]"); if (pdfrRef) pdfrRef.onclick = () => refreshPdfs();
  const pdfrImp = c.querySelector("[data-pdfr-import]");
  if (pdfrImp) pdfrImp.onclick = () => {
    if (!(window.DriveSync && DriveSync.isConnected())) { alert("Connecte-toi d'abord à Google Drive : les PDF y sont enregistrés pour être disponibles sur tous tes appareils."); return; }
    const inp = document.createElement("input");
    inp.type = "file"; inp.multiple = true; inp.accept = ".pdf,application/pdf";
    inp.onchange = async () => {
      const files = Array.from(inp.files || []);
      if (!files.length) return;
      pdfBusyR = true; render();
      let added = 0, failed = 0;
      for (const f of files) {
        try {
          const bytes = new Uint8Array(await f.arrayBuffer());
          const id = await DriveSync.uploadPdf(f.name, bytes);
          pdfLib.docs.push({ id, name: f.name, size: bytes.length });
          pdfOrder().push(id);
          if (!state.pdfCurrent) state.pdfCurrent = id;
          added++;
        } catch (e) { failed++; }
      }
      save(); pdfBusyR = false; render();
      toast(added + " PDF ajouté(s) sur le Drive" + (failed ? ` · ${failed} en échec` : ""));
    };
    inp.click();
  };
  c.querySelectorAll("[data-pdfr-open]").forEach((el) => el.onclick = (ev) => {
    if (ev.target.closest("button")) return;
    state.pdfCurrent = el.dataset.pdfrOpen; pdfError = ""; save(); render();
  });
  c.querySelectorAll("[data-pdfr-del]").forEach((b) => b.onclick = async () => {
    const id = b.dataset.pdfrDel;
    const d = pdfLib.docs.find((x) => x.id === id);
    if (!confirm(`Retirer « ${d ? d.name : "ce PDF"} » ? Le fichier sera supprimé de ton Drive.`)) return;
    try { await DriveSync.deleteDoc(id); } catch (e) {}
    pdfLib.docs = pdfLib.docs.filter((x) => x.id !== id);
    state.pdfOrder = pdfOrder().filter((x) => x !== id);
    if (state.pdfCurrent === id) { state.pdfCurrent = pdfLib.docs.length ? orderedPdfs()[0].id : null; pdfOpen = null; pdfPainted = ""; }
    save(); render();
  });
  c.querySelectorAll("[data-pdfr-move]").forEach((b) => b.onclick = () => {
    const ids = orderedPdfs().map((d) => d.id);
    const i = ids.indexOf(b.dataset.d), j = i + Number(b.dataset.pdfrMove);
    if (i < 0 || j < 0 || j >= ids.length) return;
    const [x] = ids.splice(i, 1); ids.splice(j, 0, x);
    state.pdfOrder = ids; save(); render();
  });
  const pdfStep = (dir) => {
    const ids = orderedPdfs().map((d) => d.id);
    const j = ids.indexOf(state.pdfCurrent) + dir;
    if (j < 0 || j >= ids.length) return;
    state.pdfCurrent = ids[j]; pdfError = ""; save(); render();
    const el = document.getElementById("content"); if (el) el.scrollTop = 0;
  };
  const pdfrPrev = c.querySelector("[data-pdfr-prev]"); if (pdfrPrev) pdfrPrev.onclick = () => pdfStep(-1);
  const pdfrNext = c.querySelector("[data-pdfr-next]"); if (pdfrNext) pdfrNext.onclick = () => pdfStep(1);
  const pdfZoomSel = c.querySelector("#pdfZoom");
  if (pdfZoomSel) pdfZoomSel.onchange = () => { reader.pdfZoom = parseFloat(pdfZoomSel.value) || 1; saveReader(); pdfPainted = ""; render(); };
  const pdfPageNo = c.querySelector("#pdfPageNo");
  if (pdfPageNo) {
    pdfPageNo.onchange = () => goToPdfPage(pdfPageNo.value);
    pdfPageNo.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); goToPdfPage(pdfPageNo.value); } };
  }
  c.querySelectorAll("[data-pdf-page]").forEach((b) => b.onclick = () => goToPdfPage(pdfPageNow + Number(b.dataset.pdfPage)));
  // suivi de la page visible pendant le défilement
  const contentEl = document.getElementById("content");
  if (contentEl) contentEl.onscroll = (view.section === "reader" && reader.kind === "pdf" && pdfOpen) ? syncPdfPageNumber : null;

  const pdfrRetry = c.querySelector("[data-pdfr-retry]");
  if (pdfrRetry) pdfrRetry.onclick = () => { pdfError = ""; pdfOpen = null; pdfPainted = ""; const d = currentPdf(); if (d) openPdf(d.id); };
  const pdfrDl = c.querySelector("[data-pdfr-download]");
  if (pdfrDl) pdfrDl.onclick = () => { const d = currentPdf(); if (pdfOpen && d) downloadBytes(d.name, pdfOpen.bytes); };

  // lecteur Markdown — les documents sont des fichiers sur le Drive
  if (view.section === "reader" && docTab === "lecteur" && !readerBusy && !readerFetched && !readerLib.docs.length && window.DriveSync && DriveSync.isConnected()) refreshDocs();
  wireTts(c);
  const mdRef = c.querySelector("[data-md-refresh]"); if (mdRef) mdRef.onclick = () => refreshDocs(true);
  const mdPrint = c.querySelector("[data-md-print]"); if (mdPrint) mdPrint.onclick = printCurrentDoc;
  const mdImp = c.querySelector("[data-md-import]");
  if (mdImp) mdImp.onclick = () => {
    if (!(window.DriveSync && DriveSync.isConnected())) { alert("Connecte-toi d'abord à Google Drive : les documents y sont enregistrés pour être disponibles sur tous tes appareils."); return; }
    const inp = document.createElement("input");
    inp.type = "file"; inp.multiple = true;
    inp.accept = ".md,.markdown,.txt,text/markdown,text/plain";
    inp.onchange = async () => {
      const files = Array.from(inp.files || []);
      if (!files.length) return;
      readerBusy = true; render();
      let added = 0, failed = 0;
      for (const f of files) {
        try {
          const text = await f.text();
          const id = await DriveSync.uploadDoc(f.name, text);
          readerLib.docs.push({ id, name: f.name, size: text.length });
          readerLib.texts[id] = text;
          readerOrder().push(id);
          if (!state.readerCurrent) state.readerCurrent = id;
          added++;
        } catch (e) { failed++; }
      }
      saveCache(); save();
      readerBusy = false; render();
      toast(added + " document(s) ajouté(s) sur le Drive" + (failed ? ` · ${failed} en échec` : ""));
    };
    inp.click();
  };
  c.querySelectorAll("[data-md-open]").forEach((el) => el.onclick = async (ev) => {
    if (ev.target.closest("button")) return;
    state.readerCurrent = el.dataset.mdOpen; save(); render();
    await ensureDocText(state.readerCurrent);
  });
  c.querySelectorAll("[data-md-del]").forEach((b) => b.onclick = async () => {
    const id = b.dataset.mdDel;
    const d = readerLib.docs.find((x) => x.id === id);
    if (!confirm(`Retirer « ${d ? d.name : "ce document"} » ? Le fichier sera supprimé de ton Drive.`)) return;
    try { await DriveSync.deleteDoc(id); } catch (e) {}
    readerLib.docs = readerLib.docs.filter((x) => x.id !== id);
    delete readerLib.texts[id];
    state.readerOrder = readerOrder().filter((x) => x !== id);
    if (state.readerCurrent === id) state.readerCurrent = readerLib.docs.length ? orderedDocs()[0].id : null;
    saveCache(); save(); render();
  });
  c.querySelectorAll("[data-md-move]").forEach((b) => b.onclick = () => {
    const ids = orderedDocs().map((d) => d.id);
    const i = ids.indexOf(b.dataset.d), j = i + Number(b.dataset.mdMove);
    if (i < 0 || j < 0 || j >= ids.length) return;
    const [x] = ids.splice(i, 1); ids.splice(j, 0, x);
    state.readerOrder = ids; save(); render();
  });
  const mdClear = c.querySelector("[data-md-clear]");
  if (mdClear) mdClear.onclick = async () => {
    if (!confirm("Retirer tous les documents ? Les fichiers seront supprimés de ton Drive.")) return;
    readerBusy = true; render();
    for (const d of [...readerLib.docs]) { try { await DriveSync.deleteDoc(d.id); } catch (e) {} }
    readerLib = { docs: [], texts: {} }; state.readerOrder = []; state.readerCurrent = null;
    saveCache(); save(); readerBusy = false; render();
  };
  const step = async (dir) => {
    const ids = orderedDocs().map((d) => d.id);
    const j = ids.indexOf(state.readerCurrent) + dir;
    if (j < 0 || j >= ids.length) return;
    state.readerCurrent = ids[j]; save(); render();
    const el = document.getElementById("content"); if (el) el.scrollTop = 0;
    await ensureDocText(state.readerCurrent);
  };
  const mdPrev = c.querySelector("[data-md-prev]"); if (mdPrev) mdPrev.onclick = () => step(-1);
  const mdNext = c.querySelector("[data-md-next]"); if (mdNext) mdNext.onclick = () => step(1);
  const mdFont = c.querySelector("#mdFont"); if (mdFont) mdFont.onchange = () => { reader.font = mdFont.value; saveReader(); render(); };
  const mdSize = c.querySelector("#mdSize"); if (mdSize) mdSize.onchange = () => { reader.size = Math.max(12, Math.min(28, parseInt(mdSize.value, 10) || 17)); saveReader(); render(); };
  c.querySelectorAll("[data-md-bg]").forEach((b) => b.onclick = () => { reader.bg = b.dataset.mdBg; reader.customBg = ""; saveReader(); render(); });
  const mdCustom = c.querySelector("#mdCustom"); if (mdCustom) mdCustom.onchange = () => { reader.customBg = mdCustom.value; saveReader(); render(); };

  // à traiter (événements du Mac mini)
  c.querySelectorAll("[data-ev-refresh]").forEach((b) => b.onclick = loadEvenements);
  c.querySelectorAll("[data-ev-open]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); openEvent(b.dataset.evOpen); });
  c.querySelectorAll("[data-ev-nav]").forEach((b) => b.onclick = () => { if (b.dataset.evNav) openDetail("atraiter", b.dataset.evNav); });
  const backEv = c.querySelector("[data-back-ev]"); if (backEv) backEv.onclick = () => { view.detailId = null; render(); };
  c.querySelectorAll("[data-open-task]").forEach((b) => b.onclick = () => openTask(b.dataset.openTask));
  c.querySelectorAll("[data-gt-scale]").forEach((b) => b.onclick = () => { gtScale = b.dataset.gtScale; try { localStorage.setItem(GT_SCALE_KEY, gtScale); } catch (e) {} render(); });
  // La frise s'ouvre centrée sur aujourd'hui (un tiers de la largeur visible à gauche du trait rouge).
  c.querySelectorAll(".gt-wrap[data-gt-today]").forEach((w) => { const sc = w.querySelector(".gt-scroll"); if (sc) sc.scrollLeft = Math.max(0, Number(w.dataset.gtToday) - sc.clientWidth / 3); });
  // le mail lui-même (Gmail, lecture seule)
  c.querySelectorAll("[data-gmail-enable]").forEach((b) => b.onclick = () => enableGmail());
  c.querySelectorAll("[data-gmail-unlink]").forEach((b) => b.onclick = () => { if (confirm("Retirer l'accès de choice à ta boîte Gmail ?")) unlinkGmail(); });
  c.querySelectorAll("[data-gmail-add]").forEach((b) => b.onclick = () => addGmailAccount(b.dataset.gmailAdd));
  // expéditeurs prioritaires
  c.querySelectorAll("[data-vip-del]").forEach((b) => b.onclick = () => { removeVip(b.dataset.vipDel); render(); });
  c.querySelectorAll("[data-vip-form]").forEach((f) => f.onsubmit = (e) => { e.preventDefault(); const inp = f.querySelector("[data-vip-input]"); const v = addVip(inp && inp.value); if (v) { render(); toast(`${v.label} : messages en Immédiat ✓`); } else if (inp) inp.value = ""; });
  c.querySelectorAll("[data-vip-toggle]").forEach((b) => b.onclick = () => {
    const ev = currentDetailEvent(); if (!ev) return;
    const cur = vipEntryFor(ev);
    if (cur) { removeVip(cur.id); toast("Expéditeur retiré des prioritaires."); }
    else { const f = eventFrom(ev); const v = addVip(f.nom || f.adresse); if (v) toast(`${v.label} : messages en Immédiat ✓`); }
    render();
  });
  c.querySelectorAll("[data-gmail-unlink-account]").forEach((b) => b.onclick = () => { if (confirm(`Retirer l'accès de choice à la boîte ${b.dataset.gmailUnlinkAccount} ?`)) removeGmailAccount(b.dataset.gmailUnlinkAccount); });
  c.querySelectorAll("[data-mail-retry]").forEach((b) => b.onclick = () => { const ev = currentDetailEvent(); if (ev) { loadMail(ev, true); render(); } });
  c.querySelectorAll("[data-mail-images]").forEach((b) => b.onclick = () => { const ev = currentDetailEvent(); if (ev) { b.disabled = true; b.textContent = "…"; showMailImages(ev); } });
  c.querySelectorAll("[data-mail-att]").forEach((b) => b.onclick = async () => {
    const ev = currentDetailEvent(); const cache = ev && mailCache[mailKey(ev)]; if (!cache || !cache.data) return;
    b.disabled = true;
    const box = mailBoxFor(ev);
    try { const r = await DriveSync.readAttachment(cache.data.id, b.dataset.mailAtt, box.primary ? null : box.email); downloadBytes(b.dataset.name || "piece-jointe", r.bytes, b.dataset.mime || "application/octet-stream"); }
    catch (e) { alert("Téléchargement impossible : " + e.message); }
    b.disabled = false;
  });
  c.querySelectorAll("[data-mail-frame]").forEach((f) => {
    const fit = () => { try { const d = f.contentDocument; if (!d || !d.documentElement) return; const h = Math.max(d.documentElement.scrollHeight, d.body ? d.body.scrollHeight : 0); f.style.height = Math.min(Math.max(h + 24, 120), 6000) + "px"; } catch (e) {} };
    f.onload = fit; setTimeout(fit, 400);
  });
  {
    const ev = currentDetailEvent();
    if (ev && mailReadable(ev) && mailBoxFor(ev).linked) { const cache = mailCache[mailKey(ev)] || {}; if (!cache.data && !cache.error && !cache.loading) loadMail(ev); }
  }
  c.querySelectorAll("[data-evfilter]").forEach((s) => s.onchange = () => { eventFilter[s.dataset.evfilter] = s.value; render(); });
  c.querySelectorAll("[data-ev-canal]").forEach((b) => b.onclick = () => { eventFilter.canal = b.dataset.evCanal; eventFilter.source = ""; eventFilter.compte = ""; try { localStorage.setItem(EV_CANAL_KEY, eventFilter.canal); } catch (e) {} render(); });
  c.querySelectorAll("[data-ev-group]").forEach((cb) => cb.onchange = () => { eventGroup = cb.checked; try { localStorage.setItem(EV_GROUP_KEY, eventGroup ? "1" : "0"); } catch (e) {} render(); });
  c.querySelectorAll("[data-ev-cluster]").forEach((d) => d.addEventListener("toggle", () => { evClusterOpen[d.dataset.evCluster] = d.open; }));
  // Boutons placés dans le résumé d'un bloc : ne pas déplier/replier le bloc au clic.
  c.querySelectorAll("[data-ev-filter-sender]").forEach((b) => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); eventFilter.expediteur = b.dataset.evFilterSender; render(); });
  c.querySelectorAll("[data-ev-bulk]").forEach((b) => b.onclick = (e) => {
    e.preventDefault(); e.stopPropagation();
    const ids = (b.dataset.ids || "").split(",").filter(Boolean); if (!ids.length) return;
    const statut = b.dataset.evBulk;
    if (statut === "ignore" && !confirm(`Ignorer ces ${ids.length} messages ?`)) return;
    if (statut === "traite") { markTraite(ids); return; }
    setEventStatuts(ids, statut); toast(`${ids.length} message(s) ignoré(s) ✓`);
  });
  c.querySelectorAll("[data-ev-statut]").forEach((b) => b.onclick = () => b.dataset.evStatut === "traite" ? markTraite([b.dataset.id]) : setEventStatut(b.dataset.id, b.dataset.evStatut));
  c.querySelectorAll("[data-ev-trash]").forEach((b) => b.onclick = () => trashMail(b.dataset.evTrash));
  c.querySelectorAll("[data-ev-ignore-sender]").forEach((b) => b.onclick = () => {
    const ev = eventsAll().find((e) => e.id === b.dataset.evIgnoreSender); if (!ev) return;
    const n = eventsFromSameSender(ev).length, who = eventFrom(ev).nom || eventFrom(ev).adresse || "cet expéditeur";
    if (!confirm(`Ignorer les ${n} événements nouveaux de ${who} ?`)) return;
    ignoreSender(ev); toast(`${n} événement(s) ignoré(s) ✓`);
  });
  c.querySelectorAll("[data-ev-action]").forEach((b) => b.onclick = () => {
    const ev = eventsAll().find((e) => e.id === b.dataset.evAction); if (!ev) return;
    const x = eventToAction(ev); recordClassement(ev, {}); setEventStatut(ev.id, "traite"); openDetail("actions", x.id); toast("Action créée à partir de l'événement ✓");
  });
  c.querySelectorAll("[data-ev-task]").forEach((b) => b.onclick = () => {
    const ev = eventsAll().find((e) => e.id === b.dataset.evTask); if (ev) openTaskDialog(ev, "simple");
  });
  c.querySelectorAll("[data-ev-copy]").forEach((b) => b.onclick = () => {
    const ev = eventsAll().find((e) => e.id === b.dataset.evCopy); const txt = ev ? eventReply(ev) : ""; if (!txt) return;
    try { navigator.clipboard.writeText(txt); toast("Brouillon copié"); } catch (e) { alert("Copie impossible sur cet appareil."); }
  });
  c.querySelectorAll("[data-ev-request]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); const ev = eventsAll().find((x) => x.id === b.dataset.evRequest); if (ev) openReplyRequestDialog(ev); });
  c.querySelectorAll("[data-ev-edit]").forEach((b) => b.onclick = () => { evEditing = b.dataset.evEdit; delete evDraft[evEditing]; render(); const ta = document.querySelector("[data-ev-reply-text]"); if (ta) ta.focus(); });
  c.querySelectorAll("[data-ev-reply-text]").forEach((ta) => ta.oninput = () => { evDraft[ta.dataset.evReplyText] = ta.value; });
  c.querySelectorAll("[data-ev-save]").forEach((b) => b.onclick = () => {
    const ev = eventsAll().find((e) => e.id === b.dataset.evSave); const ta = document.querySelector("[data-ev-reply-text]"); if (!ev || !ta) return;
    saveEventReply(ev, ta.value); delete evDraft[ev.id]; evEditing = null; render(); toast("Réponse enregistrée : c'est ta version qui sera copiée ou envoyée");
  });
  c.querySelectorAll("[data-ev-cancel]").forEach((b) => b.onclick = () => { delete evDraft[b.dataset.evCancel]; evEditing = null; render(); });
  c.querySelectorAll("[data-ev-reset]").forEach((b) => b.onclick = () => {
    const id = b.dataset.evReset; if (state.evEdits) { delete state.evEdits[id]; save(); } delete evDraft[id]; evEditing = null; render(); toast("Proposition de l'assistant rétablie");
  });
  c.querySelectorAll("[data-ev-ptask]").forEach((b) => b.onclick = () => {
    const ev = eventsAll().find((e) => e.id === b.dataset.evPtask); if (ev) openTaskDialog(ev, "proposed");
  });
  c.querySelectorAll("[data-ev-psteps]").forEach((b) => b.onclick = () => {
    const ev = eventsAll().find((e) => e.id === b.dataset.evPsteps); if (ev) openTaskDialog(ev, "steps");
  });
  c.querySelectorAll("[data-ev-step]").forEach((cb) => cb.onchange = () => { toggleStep(cb.dataset.evStep, Number(cb.dataset.i)); render(); });
  if (eventsReady() && !eventLoading && Date.now() - eventLoadedAt > (eventStore ? EVENT_FRESH : EVENT_RETRY)) loadEvenements();
  if (assistantReady() && !assistantLoading && Date.now() - assistantLoadedAt > (assistantStore ? EVENT_FRESH : EVENT_RETRY)) loadAssistant();

  // assistant : estimations et brief
  c.querySelectorAll("[data-taskestim]").forEach((el) => { const h = () => { const t = state.tasks.find((x) => x.id === el.dataset.taskestim); if (!t) return; const v = parseEstim(el.value); if (v === null && el.value.trim()) { el.value = t.estimationMin ? fmtEstim(t.estimationMin) : ""; return; } t.estimationMin = v; save(); el.value = v ? fmtEstim(v) : ""; }; el.addEventListener("change", h); el.addEventListener("blur", h); });
  c.querySelectorAll("[data-accept-estim]").forEach((b) => b.onclick = () => { acceptEstimation(b.dataset.acceptEstim); toast("Estimation acceptée ✓"); });
  c.querySelectorAll("[data-brief-open]").forEach((r) => r.onclick = () => openBriefElement(r.dataset.briefOpen, r.dataset.id));
  c.querySelectorAll("[data-brief-done]").forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); markBriefDone(b.dataset.briefDone, b.dataset.id); toast("Marqué comme fait ✓"); });
  c.querySelectorAll("[data-todo-card]").forEach((d) => d.addEventListener("toggle", () => { try { localStorage.setItem(TODO_OPEN_KEY, d.open ? "1" : "0"); } catch (e) {} }));
  c.querySelectorAll("[data-todo-all-late]").forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); go("tasks"); });

  // relances (mails) — et correspondance des projets
  c.querySelectorAll("[data-mail-refresh]").forEach((b) => b.onclick = loadMails);
  if (mailVisible() && !mailLoading && Date.now() - mailLoadedAt > (mailData ? MAIL_FRESH : MAIL_RETRY) && window.DriveSync && DriveSync.isConnected()) loadMails();
  const addMb = c.querySelector("[data-add-mailbox]");
  if (addMb) addMb.onclick = () => addMailbox((document.getElementById("mbLabel") || {}).value, (document.getElementById("mbEmail") || {}).value);
  c.querySelectorAll("[data-del-mailbox]").forEach((b) => b.onclick = () => {
    if (!confirm("Retirer cette boîte ? Le fichier d'analyse reste sur ton Drive.")) return;
    state.mailboxes = (state.mailboxes || []).filter((x) => x.id !== b.dataset.delMailbox); delete mailStore[b.dataset.delMailbox]; save(); render();
  });
  c.querySelectorAll("[data-mailbox-help]").forEach((b) => b.onclick = () => { const mb = (state.mailboxes || []).find((x) => x.id === b.dataset.mailboxHelp); if (mb) mailboxHelp(mb); });

  // ---- Projet : onglets, chronos, gestion, correspondance --------------------
  // Attribut distinct de celui des onglets de Planning : les deux gestionnaires
  // écrivaient sinon sur le même onclick, et le dernier l'emportait.
  c.querySelectorAll("[data-projtab]").forEach((b) => b.onclick = () => { projectTab = b.dataset.projtab; render(); });
  wireReunions(c);
  // Journal de bord
  c.querySelectorAll("textarea[data-autogrow]").forEach((ta) => { const fit = () => { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px"; }; ta.addEventListener("input", fit); fit(); });
  c.querySelectorAll("[data-jn-filter]").forEach((b) => b.onclick = () => { journalFilter = b.dataset.jnFilter; render(); });
  c.querySelectorAll("[data-jn-create]").forEach((b) => b.onclick = () => { const m = findMission(b.dataset.jnCreate); if (m) openJournalDialog(m, "create"); });
  c.querySelectorAll("[data-jn-move]").forEach((b) => b.onclick = () => { const m = findMission(b.dataset.jnMove); if (m) openJournalDialog(m, "move"); });
  c.querySelectorAll("[data-jn-regen]").forEach((b) => b.onclick = () => { writeJournal(b.dataset.jnRegen); toast("Fichier en cours de réécriture…"); });
  c.querySelectorAll("[data-jn-read]").forEach((b) => b.onclick = () => { const id = b.dataset.jnRead; state.readerCurrent = id; reader.kind = "md"; saveReader(); save({ silent: true }); go("reader"); ensureDocText(id); });
  c.querySelectorAll("[data-jn-text]").forEach((ta) => { const keep = () => { const at = c.querySelector("[data-jn-at]"); saveJournalDraft(ta.dataset.m, ta.value, at ? at.value : ""); }; ta.addEventListener("input", keep); const at = c.querySelector("[data-jn-at]"); if (at) at.addEventListener("change", keep); });
  c.querySelectorAll("[data-jn-discard]").forEach((b) => b.onclick = () => { if (!confirm("Effacer le brouillon non consigné ?")) return; saveJournalDraft(b.dataset.jnDiscard, "", ""); render(); });
  c.querySelectorAll("[data-jn-attach]").forEach((inp) => inp.onchange = () => { const f = inp.files && inp.files[0], m = findMission(inp.dataset.jnAttach); if (!f || !m) return; const r = new FileReader(); r.onload = () => attachJournalDoc(m, f.name, String(r.result || "")); r.readAsText(f); });
  c.querySelectorAll("[data-jn-add]").forEach((b) => b.onclick = () => { const ta = c.querySelector("[data-jn-text]"), at = c.querySelector("[data-jn-at]"); const txt = ((ta && ta.value) || "").trim(); if (!txt) { toast("Écris d'abord ta note"); if (ta) ta.focus(); return; } const when = at && at.value ? new Date(at.value).toISOString() : new Date().toISOString(); journalLog(b.dataset.jnAdd, "note", txt, null, { manual: true, at: when }); saveJournalDraft(b.dataset.jnAdd, "", ""); save(); render(); toast("Consigné ✓"); });
  c.querySelectorAll("[data-jn-del]").forEach((b) => b.onclick = () => { const i = (state.journalEntries || []).findIndex((e) => e.id === b.dataset.jnDel); if (i < 0) return; if (!confirm("Retirer cette entrée du journal ?")) return; const e = state.journalEntries.splice(i, 1)[0]; scheduleJournalWrite(e.missionId); save(); render(); });
  c.querySelectorAll("[data-jn-edit]").forEach((b) => b.onclick = () => { const e = (state.journalEntries || []).find((x) => x.id === b.dataset.jnEdit); if (!e) return; const v = prompt("Modifier la note", e.text); if (v == null || !v.trim()) return; e.text = v.trim(); scheduleJournalWrite(e.missionId); save(); render(); });
  c.querySelectorAll("[data-jn-open]").forEach((r) => r.onclick = (ev) => { if (ev.target.closest("button, a, summary, details")) return; const k = r.dataset.jnOpen, id = r.dataset.jnId; if (k === "task" && state.tasks.some((t) => t.id === id)) openTask(id); else if (k === "action" && state.actions.some((a) => a.id === id)) openDetail("actions", id); else if (k === "recording" && (state.recordings || []).some((r) => r.id === id)) openDetail("reunions", id); else if (k === "doc" && id) openJournalDoc(id); else if (k === "event") go("atraiter"); });
  c.querySelectorAll("[data-goto-gestion]").forEach((r) => r.onclick = () => { projectTab = "gestion"; render(); });
  c.querySelectorAll("[data-project-timer]").forEach((b) => b.onclick = () => { const m = findMission(b.dataset.projectTimer); if (!m) return; startProjectTimer(m, null); save(); render(); toast("Chrono lancé sur le projet ▶"); });
  c.querySelectorAll("[data-task-timer]").forEach((b) => b.onclick = () => {
    const m = findMission(b.dataset.m); if (!m) return;
    const run = (m.entries || []).find((e) => e.taskId === b.dataset.taskTimer && e.timerStartedAt);
    if (run) { stopEntry(run, m); toast("Chrono arrêté ■"); } else { startProjectTimer(m, b.dataset.taskTimer); toast("Chrono lancé sur la tâche ▶"); }
    save(); render();
  });
  c.querySelectorAll("[data-stop-entry]").forEach((b) => b.onclick = () => { const m = findMission(b.dataset.m); const e = findEntry(m, b.dataset.stopEntry); if (e) { stopEntry(e, m); save(); render(); } });
  c.querySelectorAll("[data-add-ptask]").forEach((b) => b.onclick = () => {
    const t = { id: uid(), title: "", status: b.dataset.status || "aFaire", missionId: b.dataset.addPtask, section: b.dataset.section || "", assignee: "", progress: 0, origin: "manuel", dueDate: "", createdAt: Date.now(), priority: "moyenne", labels: [] };
    state.tasks.push(t); ensureTaskKeys(); save();
    // Dans les vues Backlog et Kanban du projet, l'intitulé se saisit sur la fiche : on l'ouvre.
    if (view.section === "missions" && projectTab === "gestion" && pgView === "backlog") { openDetail("tasks", t.id); const inp = document.querySelector(".tk-title"); if (inp) inp.focus(); }
    else render();
  });
  c.querySelectorAll("[data-import-tasks]").forEach((b) => b.onclick = () => importTasksClick(b.dataset.importTasks));
  c.querySelectorAll("[data-notify]").forEach((el) => el.onchange = () => {
    const m = findMission(el.dataset.m); if (!m) return;
    setProjectNotify(m, el.dataset.notify, el.checked);
    save(); refreshNotifications(); render();
    toast(el.checked ? "Notifications activées pour ce projet 🔔" : "Notifications désactivées");
  });
  c.querySelectorAll("[data-add-section]").forEach((b) => b.onclick = () => {
    const name = (prompt("Nom de la section") || "").trim(); if (!name) return;
    const m = findMission(b.dataset.addSection); if (!m) return;
    m.sections = m.sections || []; if (m.sections.indexOf(name) === -1) m.sections.push(name);
    save(); render();
  });
  c.querySelectorAll("[data-section-name]").forEach((el) => el.onchange = () => {
    const m = findMission(el.dataset.m); if (!m) return;
    const from = el.dataset.sectionName, to = el.value.trim(); if (!to || to === from) { render(); return; }
    m.sections = (m.sections || []).map((x) => (x === from ? to : x));
    if (m.sections.indexOf(to) === -1) m.sections.push(to);
    projectTasks(m).forEach((t) => { if ((t.section || "") === from) t.section = to; });
    save(); render();
  });
  c.querySelectorAll("[data-del-section]").forEach((b) => b.onclick = () => {
    const m = findMission(b.dataset.m); if (!m) return;
    const name = b.dataset.delSection;
    m.sections = (m.sections || []).filter((x) => x !== name);
    projectTasks(m).forEach((t) => { if ((t.section || "") === name) t.section = ""; });
    save(); render();
  });
  c.querySelectorAll("[data-taskprog]").forEach((el) => el.onchange = () => { const t = state.tasks.find((x) => x.id === el.dataset.taskprog); if (t) { setTaskProgress(t, el.value); save(); render(); } });
  c.querySelectorAll("[data-task-mission]").forEach((el) => el.onchange = () => { const t = state.tasks.find((x) => x.id === el.dataset.taskMission); if (t) { t.key = ""; setTaskField(t, "missionId", el.value || null); ensureTaskKeys(); save(); render(); } });
  c.querySelectorAll("[data-mail-task]").forEach((b) => b.onclick = () => {
    const m = findMission(b.dataset.m); const th = mailThreads().find((x) => x.id === b.dataset.mailTask); if (!m || !th) return;
    const nt = { id: uid(), title: th.subject || "Mail", status: "aFaire", missionId: m.id, section: "", assignee: "", progress: 0, origin: "mail", mailLink: th.link || "", mailThreadId: th.id, mailSubject: th.subject || "", dueDate: "", createdAt: Date.now() };
    state.tasks.push(nt); journalLog(m.id, "tache", `Tâche créée depuis le mail « ${nt.title} »${th.fromName ? " de " + th.fromName : ""}`, { kind: "task", id: nt.id });
    save(); projectTab = "gestion"; render(); toast("Tâche créée à partir du mail ✓");
  });
  c.querySelectorAll("[data-mail-entry]").forEach((b) => b.onclick = () => {
    const m = findMission(b.dataset.m); const th = mailThreads().find((x) => x.id === b.dataset.mailEntry); if (!m || !th) return;
    m.entries = m.entries || [];
    m.entries.push({ id: uid(), kind: "email", title: th.subject || "Mail", content: th.snippet || "", date: (th.date || "").slice(0, 10) || todayISO(), url: th.link || "", accumulatedSeconds: 0, timerStartedAt: null, createdAt: Date.now() });
    save(); render(); toast("Mail ajouté à l'historique ✓");
  });
  c.querySelectorAll("[data-mail-assign]").forEach((el) => el.onchange = () => {
    const v = el.value; if (!v) return;
    const id = el.dataset.mailAssign;
    if (v === "none") { setMailLink(id, ""); toast("Fil écarté de tous les projets"); }
    else { setMailLink(id, v); const target = findMission(v); const th = mailThreads().find((x) => x.id === id); if (th) journalLog(v, "message", `Fil classé : « ${th.subject || "Sans objet"} »${th.fromName ? " · " + th.fromName : ""}`, { kind: "mail", id }); toast(v === el.dataset.m ? "Fil classé dans ce projet ✓" : `Fil classé dans « ${target ? target.title : "?"} »`); }
    save(); render();
  });
  c.querySelectorAll("[data-mail-addemail]").forEach((b) => b.onclick = () => {
    const m = findMission(b.dataset.m); if (!m) return;
    const cur = String(m.mailEmails || "").trim();
    m.mailEmails = cur ? cur.replace(/[,\s]+$/, "") + ", " + b.dataset.mailAddemail : b.dataset.mailAddemail;
    save(); render();
  });
  c.querySelectorAll("[data-mail-exclude]").forEach((b) => b.onclick = () => {
    const m = findMission(b.dataset.m); if (!m) return;
    m.mailExclude = m.mailExclude || []; if (m.mailExclude.indexOf(b.dataset.mailExclude) === -1) m.mailExclude.push(b.dataset.mailExclude);
    save(); render();
  });

  // recherche globale
  const gs = c.querySelector("#globalSearch");
  if (gs) { gs.oninput = () => { searchQ = gs.value; render(); }; if (searchQ) { gs.focus(); const v = gs.value; try { gs.setSelectionRange(v.length, v.length); } catch (e) {} } }
  c.querySelectorAll("[data-search-open]").forEach((r) => r.onclick = () => { const sec = r.dataset.searchOpen, id = r.dataset.searchId; if (id) openDetail(sec, id); else go(sec); });
  wirePipelines(c); wireCRM(c);
  c.querySelectorAll("[data-open-contact-link]").forEach((a) => a.onclick = (ev) => { ev.preventDefault(); openDetail("contacts", a.dataset.openContactLink); });
  const sbox = c.querySelector("[data-sugg-box]"); if (sbox) sbox.ontoggle = () => { suggOpen = sbox.open; };
  c.querySelectorAll("[data-deal-for-contact]").forEach((b) => b.onclick = () => { const p = currentPipeline(); if (!p) { alert("Crée d'abord un pipeline."); return; } const ct = state.contacts.find((x) => x.id === b.dataset.dealForContact); const d = newDeal(p, { contactId: ct.id, title: ct.organization ? `${ct.organization} · ${contactName(ct)}` : contactName(ct) }); openDetail("pipelines", d.id); });

  // filtres factures
  const fs = c.querySelector("#factureSearch");
  if (fs) { fs.oninput = () => { factureFilter.q = fs.value; render(); }; if (factureFilter.q) { fs.focus(); const v = fs.value; try { fs.setSelectionRange(v.length, v.length); } catch (e) {} } }
  const fCo = c.querySelector("#factureCompany"); if (fCo) fCo.onchange = () => { factureFilter.companyId = fCo.value; render(); };
  const fSt = c.querySelector("#factureStatus"); if (fSt) fSt.onchange = () => { factureFilter.status = fSt.value; render(); };
  const fFr = c.querySelector("#factureFrom"); if (fFr) fFr.onchange = () => { factureFilter.from = fFr.value; render(); };
  const fTo = c.querySelector("#factureTo"); if (fTo) fTo.onchange = () => { factureFilter.to = fTo.value; render(); };
  const fNr = c.querySelector("[data-facture-noreceipt]"); if (fNr) fNr.onclick = () => { factureFilter.noReceipt = !factureFilter.noReceipt; render(); };
  const fRe = c.querySelector("[data-facture-reset]"); if (fRe) fRe.onclick = () => { factureFilter = { q: "", companyId: "", status: "", from: "", to: "", noReceipt: false }; render(); };
  c.querySelectorAll("[data-no-receipt]").forEach((cb) => cb.onchange = () => { const v = state.invoices.find((x) => x.id === cb.dataset.noReceipt); if (v) { v.noReceipt = cb.checked; save(); render(); } });

  // récurrences
  c.querySelectorAll("[data-add-rec]").forEach((b) => b.onclick = () => { state.recurrences.push({ id: uid(), kind: b.dataset.addRec, active: true, title: "", frequency: "mensuelle", anchorDate: todayISO(), lastGenerated: null, direction: "depense", amount: 0, vatRate: 20, categoryName: "", companyId: null, missionId: null }); save(); render(); });
  c.querySelectorAll("[data-del-rec]").forEach((b) => b.onclick = () => { if (confirm("Supprimer cette récurrence ? Les éléments déjà générés sont conservés.")) { state.recurrences = state.recurrences.filter((x) => x.id !== b.dataset.delRec); save(); render(); } });
  c.querySelectorAll("[data-recfield]").forEach((el) => { const h = () => { const rec = state.recurrences.find((x) => x.id === el.dataset.rec); if (!rec) return; const f = el.dataset.recfield; if (el.type === "checkbox") rec[f] = el.checked; else if (el.type === "number") rec[f] = parseFloat(el.value) || 0; else rec[f] = el.value; save(); if (f === "active") render(); }; el.addEventListener("change", h); if (el.tagName === "INPUT" && el.type !== "checkbox") el.addEventListener("blur", h); });
  const genRec = c.querySelector("[data-gen-rec]"); if (genRec) genRec.onclick = () => { const n = generateRecurrences(); save(); render(); alert(n ? `${n} échéance(s) générée(s).` : "Aucune échéance due pour l'instant."); };

  // import bancaire
  const bankComp = c.querySelector("#bankCompany"); if (bankComp) bankComp.onchange = () => { bankImport.companyId = bankComp.value; };
  const bankFile = c.querySelector("#bankFile"); if (bankFile) bankFile.onchange = () => {
    const f = bankFile.files && bankFile.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      let text; const buf = r.result;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); }
      catch (e) { try { text = new TextDecoder("windows-1252").decode(buf); } catch (e2) { text = new TextDecoder().decode(buf); } }
      bankImport.rows = parseBankFile(text, f.name); bankImport.fileName = f.name;
      if (!bankImport.rows.length) alert("Aucune opération détectée. Vérifie que le fichier est bien un relevé au format CSV ou OFX.");
      render();
    };
    r.readAsArrayBuffer(f);
  };
  const bankClear = c.querySelector("[data-bank-clear]"); if (bankClear) bankClear.onclick = () => { bankImport.rows = []; bankImport.fileName = ""; render(); };
  const bankImp = c.querySelector("[data-bank-csv-import]"); if (bankImp) bankImp.onclick = doBankImport;

  // import / export / reset
  c.querySelectorAll("[data-import]").forEach((b) => b.onclick = importClick);
  c.querySelectorAll("[data-export]").forEach((b) => b.onclick = exportJSON);
  c.querySelectorAll("[data-reset]").forEach((b) => b.onclick = () => { if (confirm("Effacer TOUTES les données de la web app ? (irréversible)")) { state = blankState(); save(); go("missions"); } });

  // entrées d'historique
  c.querySelectorAll("[data-add-entry]").forEach((b) => b.onclick = () => { const m = findMission(b.dataset.m); if (!m) return; m.entries.push({ id: uid(), kind: b.dataset.addEntry, title: "", content: "", date: todayISO(), url: "", accumulatedSeconds: 0, timerStartedAt: null, createdAt: Date.now() }); entryOpen[m.entries[m.entries.length - 1].id] = true; save(); render(); });
  c.querySelectorAll("[data-toggle]").forEach((h) => h.onclick = (ev) => { if (ev.target.closest("a,button,input,select,textarea")) return; const m = findMission(h.dataset.m); const e = findEntry(m, h.dataset.toggle); if (e) { entryOpen[e.id] = !entryOpen[e.id]; render(); } });
  c.querySelectorAll("[data-efield]").forEach((el) => { const h = () => { const m = findMission(el.dataset.m); const e = findEntry(m, el.dataset.e); if (!e) return; e[el.dataset.efield] = el.value; save(); if (el.dataset.efield === "kind") render(); }; el.addEventListener("change", h); el.addEventListener("blur", h); });
  c.querySelectorAll("[data-timer]").forEach((b) => b.onclick = () => { const m = findMission(b.dataset.m); const e = findEntry(m, b.dataset.timer); if (!e) return; if (e.timerStartedAt) { stopEntry(e, m); } else { e.timerStartedAt = Date.now(); } save(); render(); });

  // Saisie / correction manuelle du temps d'un élément d'historique
  const durInputs = (el) => {
    const body = el.closest(".entry-body") || document;
    const h = body.querySelector(`[data-dur-h][data-e="${el.dataset.e}"]`);
    const mn = body.querySelector(`[data-dur-m][data-e="${el.dataset.e}"]`);
    return { h, mn };
  };
  const applyDuration = (el, seconds) => {
    const m = findMission(el.dataset.m), e = findEntry(m, el.dataset.e);
    if (!e) return;
    setEntryDuration(e, seconds);
    save(); render();
  };
  c.querySelectorAll("[data-dur-h],[data-dur-m]").forEach((el) => {
    const h = () => {
      const { h: hi, mn } = durInputs(el);
      const secs = (parseInt(hi && hi.value, 10) || 0) * 3600 + (parseInt(mn && mn.value, 10) || 0) * 60;
      applyDuration(el, secs);
    };
    el.addEventListener("change", h);
  });
  c.querySelectorAll("[data-dur-add]").forEach((b) => b.onclick = () => {
    const m = findMission(b.dataset.m), e = findEntry(m, b.dataset.e);
    if (!e) return;
    applyDuration(b, entryElapsed(e) + Number(b.dataset.durAdd) * 60);
  });
  c.querySelectorAll("[data-dur-zero]").forEach((b) => b.onclick = () => applyDuration(b, 0));
  c.querySelectorAll("[data-del-entry]").forEach((b) => b.onclick = () => { const m = findMission(b.dataset.m); if (!m) return; m.entries = m.entries.filter((e) => e.id !== b.dataset.delEntry); save(); render(); });
  c.querySelectorAll("[data-mview]").forEach((b) => b.onclick = () => { missionView = b.dataset.mview; render(); });
  const mSort = c.querySelector("#missionSort"); if (mSort) mSort.onchange = () => { missionSort = mSort.value; render(); };
  const dbox = c.querySelector("[data-done-box]"); if (dbox) dbox.ontoggle = () => { doneOpen = dbox.open; try { localStorage.setItem("op01_doneOpen", doneOpen ? "1" : "0"); } catch (e) {} };
  c.querySelectorAll("[data-mission-move]").forEach((b) => b.onclick = (ev) => {
    ev.stopPropagation();
    const m = findMission(b.dataset.m); if (!m) return;
    const i = STATUSES.findIndex((s) => s.code === (m.statusCode || "aDemarrer"));
    const j = Math.max(0, Math.min(STATUSES.length - 1, i + Number(b.dataset.missionMove)));
    if (j !== i) { m.statusCode = STATUSES[j].code; save(); render(); }
  });
  const stopAll = c.querySelector("[data-stop-all]");
  if (stopAll) stopAll.onclick = () => {
    let n = 0;
    state.missions.forEach((m) => (m.entries || []).forEach((e) => {
      if (e.timerStartedAt) { e.accumulatedSeconds = (e.accumulatedSeconds || 0) + (Date.now() - e.timerStartedAt) / 1000; e.timerStartedAt = null; n++; }
    }));
    save(); render(); toast(`${n} chronomètre(s) arrêté(s).`);
  };

  // Tâches
  c.querySelectorAll("[data-add-task]").forEach((b) => b.onclick = () => { const st = b.dataset.addTask || "aFaire"; state.tasks.push({ id: uid(), title: "", status: st, missionId: null, dueDate: "", createdAt: Date.now() }); save(); render(); });
  c.querySelectorAll("[data-taskfield]").forEach((el) => { const h = () => { const t = state.tasks.find((x) => x.id === el.dataset.t); if (t && setTaskField(t, el.dataset.taskfield, el.value)) save(); }; el.addEventListener("change", h); el.addEventListener("blur", h); });
  c.querySelectorAll("[data-taskdue]").forEach((el) => el.onchange = () => { const t = state.tasks.find((x) => x.id === el.dataset.taskdue); if (t) { setTaskField(t, "dueDate", el.value); save(); render(); } });
  c.querySelectorAll("[data-task-status]").forEach((sel) => sel.onchange = () => { const t = state.tasks.find((x) => x.id === sel.dataset.taskStatus); if (t) { setTaskField(t, "status", sel.value); save(); render(); } });
  // Fiche tâche
  c.querySelectorAll("[data-tfield]").forEach((el) => { const h = () => { const t = state.tasks.find((x) => x.id === el.dataset.t); if (!t) return; const f = el.dataset.tfield; const v = (f === "estimationMin" || f === "durationDays") ? (Math.round(Number(el.value)) || null) : el.value; if (setTaskField(t, f, v)) { save(); if (f !== "title" && f !== "notes") render(); } }; el.addEventListener("change", h); if (el.tagName !== "TEXTAREA" && el.type !== "date") el.addEventListener("blur", h); });
  c.querySelectorAll("[data-tsel]").forEach((el) => el.onchange = () => { const t = state.tasks.find((x) => x.id === el.dataset.t); if (!t) return; const f = el.dataset.tsel, v = el.value || (f === "missionId" || f === "parentId" ? null : el.value); if (f === "missionId" && v !== t.missionId) { t.key = ""; } setTaskField(t, f, v); if (f === "missionId") ensureTaskKeys(); save(); render(); });
  c.querySelectorAll("[data-tlabels]").forEach((el) => el.onchange = () => { const t = state.tasks.find((x) => x.id === el.dataset.tlabels); if (!t) return; t.labels = el.value.split(",").map((x) => x.trim()).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i); save(); render(); });
  c.querySelectorAll("[data-sub-add]").forEach((b) => b.onclick = () => { const t = state.tasks.find((x) => x.id === b.dataset.subAdd); const inp = c.querySelector(`[data-sub-title="${b.dataset.subAdd}"]`); if (!t || !inp || !inp.value.trim()) return; newTaskLike(t, { title: inp.value.trim(), parentId: t.id, dueDate: t.dueDate || "" }); save(); render(); });
  c.querySelectorAll("[data-sub-title]").forEach((inp) => inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); const b = c.querySelector(`[data-sub-add="${inp.dataset.subTitle}"]`); if (b) b.onclick(); } });
  c.querySelectorAll("[data-block-pick]").forEach((sel) => sel.onchange = () => { const t = state.tasks.find((x) => x.id === sel.dataset.blockPick); if (!t || !sel.value) return; t.blockedBy = (t.blockedBy || []).concat(sel.value).filter((x, i, a) => a.indexOf(x) === i); logTask(t, "blockedBy", "", sel.value); save(); render(); });
  c.querySelectorAll("[data-unblock]").forEach((b) => b.onclick = () => { const t = state.tasks.find((x) => x.id === b.dataset.t); if (!t) return; t.blockedBy = (t.blockedBy || []).filter((x) => x !== b.dataset.unblock); save(); render(); });
  c.querySelectorAll("[data-comment-add]").forEach((b) => b.onclick = () => { const t = state.tasks.find((x) => x.id === b.dataset.commentAdd); const ta = c.querySelector(`[data-comment-text="${b.dataset.commentAdd}"]`); if (!t || !ta || !ta.value.trim()) return; t.comments = (t.comments || []).concat({ id: uid(), at: new Date().toISOString(), text: ta.value.trim() }); save(); render(); });
  c.querySelectorAll("[data-share-task]").forEach((b) => b.onclick = () => { const t = state.tasks.find((x) => x.id === b.dataset.shareTask); if (t) openShareDialog("Partager la tâche", taskShareText(t), `${t.key ? t.key + " · " : ""}${t.title || "Tâche"}`); });
  c.querySelectorAll("[data-share-project]").forEach((b) => b.onclick = () => { const m = findMission(b.dataset.shareProject); if (m) openShareDialog("Partager le planning", projectShareText(m), `${m.title || "Projet"} — planning`); });
  c.querySelectorAll("[data-task-clone]").forEach((b) => b.onclick = () => { const t = state.tasks.find((x) => x.id === b.dataset.taskClone); if (!t) return; const n = newTaskLike(t, { title: (t.title || "") + " (copie)", priority: t.priority || "moyenne", labels: taskLabels(t).slice(), notes: t.notes || "", estimationMin: t.estimationMin || null, dueDate: t.dueDate || "", parentId: t.parentId || null }); save(); openDetail("tasks", n.id); });
  c.querySelectorAll("[data-tkf]").forEach((el) => { const h = () => { taskFilter[el.dataset.tkf] = el.value; render(); const again = document.querySelector(`[data-tkf="${el.dataset.tkf}"]`); if (again && el.dataset.tkf === "q") { again.focus(); again.setSelectionRange(again.value.length, again.value.length); } }; el.addEventListener("change", h); if (el.dataset.tkf === "q") el.addEventListener("input", h); });
  c.querySelectorAll("[data-tkf-clear]").forEach((b) => b.onclick = () => { taskFilter = { q: "", mission: "", priority: "", label: "", assignee: "" }; render(); });
  c.querySelectorAll("[data-pg-view]").forEach((b) => b.onclick = () => { pgView = b.dataset.pgView; try { localStorage.setItem(PG_VIEW_KEY, pgView); } catch (e) {} render(); });
  c.querySelectorAll("[data-task-view]").forEach((b) => b.onclick = () => { taskViewMode = b.dataset.taskView; try { localStorage.setItem(TASK_VIEW_KEY, taskViewMode); } catch (e) {} render(); });
  c.querySelectorAll("[data-bl-mission]").forEach((b) => b.onclick = () => { const v = b.dataset.blMission; taskFilter.mission = taskFilter.mission === v ? "" : v; render(); });
  c.querySelectorAll("[data-bl-toggle]").forEach((b) => b.onclick = () => { blCollapsed[b.dataset.blToggle] = !blCollapsed[b.dataset.blToggle]; render(); });
  c.querySelectorAll("[data-bl-sel]").forEach((cb) => cb.onchange = () => { if (cb.checked) blSelected[cb.dataset.blSel] = true; else delete blSelected[cb.dataset.blSel]; render(); });
  c.querySelectorAll("[data-bl-bulk]").forEach((el) => el.onchange = () => {
    const f = el.dataset.blBulk, v = el.value; if (!v) return;
    state.tasks.filter((t) => blSelected[t.id]).forEach((t) => { if (f === "missionId") { t.key = ""; } setTaskField(t, f, v); });
    if (f === "missionId") ensureTaskKeys();
    save(); render(); toast(`${Object.keys(blSelected).length} tâche(s) mise(s) à jour`);
  });
  c.querySelectorAll("[data-bl-bulk-clear]").forEach((b) => b.onclick = () => { blSelected = {}; render(); });
  c.querySelectorAll("[data-bl-bulk-del]").forEach((b) => b.onclick = () => {
    const ids = Object.keys(blSelected); if (!ids.length || !confirm(`Supprimer ${ids.length} tâche(s) ?`)) return;
    state.tasks = state.tasks.filter((t) => ids.indexOf(t.id) === -1 && ids.indexOf(t.parentId) === -1);
    state.tasks.forEach((x) => { if (x.blockedBy) x.blockedBy = x.blockedBy.filter((bid) => ids.indexOf(bid) === -1); });
    blSelected = {}; save(); render();
  });
  // Kanban : déplacement d'une colonne à l'autre par les flèches
  c.querySelectorAll("[data-task-move]").forEach((b) => b.onclick = () => {
    const t = state.tasks.find((x) => x.id === b.dataset.t); if (!t) return;
    const i = TASK_STATUSES.findIndex((s) => s.code === (t.status || "aFaire"));
    const j = Math.max(0, Math.min(TASK_STATUSES.length - 1, i + Number(b.dataset.taskMove)));
    if (j !== i) { setTaskField(t, "status", TASK_STATUSES[j].code); save(); render(); }
  });
  wireKanban(c);
  c.querySelectorAll("[data-del-task]").forEach((b) => b.onclick = () => {
    const t = state.tasks.find((x) => x.id === b.dataset.delTask); if (!t) return;
    const subs = subtasksOf(t);
    if (subs.length && !confirm(`Supprimer « ${t.title || t.key} » et ses ${subs.length} sous-tâche(s) ?`)) return;
    const gone = [t.id].concat(subs.map((x) => x.id));
    state.tasks = state.tasks.filter((x) => gone.indexOf(x.id) === -1);
    state.tasks.forEach((x) => { if (x.blockedBy) x.blockedBy = x.blockedBy.filter((bid) => gone.indexOf(bid) === -1); });
    if (view.section === "tasks" && view.detailId === t.id) view.detailId = null;
    save(); render();
  });

  // Actions (tickets)
  c.querySelectorAll("[data-open-action]").forEach((r) => r.onclick = () => openDetail("actions", r.dataset.openAction));
  const backAct = c.querySelector("[data-back-action]"); if (backAct) backAct.onclick = () => { view.detailId = null; render(); };
  c.querySelectorAll("[data-add-action]").forEach((b) => b.onclick = () => { const x = { id: uid(), title: "", projectName: "", missionId: null, request: "", contactId: null, recipientName: "", recipientEmail: "", dueDate: "", reminderDaily: true, closed: false, closedAt: null, createdAt: Date.now() }; state.actions.push(x); save(); openDetail("actions", x.id); });
  c.querySelectorAll("[data-action-contact]").forEach((sel) => sel.onchange = () => { const a = state.actions.find((x) => x.id === sel.dataset.actionContact); if (!a) return; a.contactId = sel.value || null; const ct = state.contacts.find((x) => x.id === a.contactId); if (ct) { a.recipientName = contactName(ct); if (ct.email) a.recipientEmail = ct.email; } save(); render(); });
  c.querySelectorAll("[data-action-reminder]").forEach((cb) => cb.onchange = () => { const a = state.actions.find((x) => x.id === cb.dataset.actionReminder); if (a) { a.reminderDaily = cb.checked; save(); render(); } });
  c.querySelectorAll("[data-close-action]").forEach((b) => b.onclick = () => { const a = state.actions.find((x) => x.id === b.dataset.closeAction); if (a) { a.closed = true; a.closedAt = Date.now(); if (a.missionId) journalLog(a.missionId, "action", `Action clôturée : « ${a.title || "Sans titre"} »${a.recipientName ? " · " + a.recipientName : ""}`, { kind: "action", id: a.id }); save(); render(); } });
  c.querySelectorAll("[data-reopen-action]").forEach((b) => b.onclick = () => { const a = state.actions.find((x) => x.id === b.dataset.reopenAction); if (a) { a.closed = false; a.closedAt = null; save(); render(); } });
  c.querySelectorAll("[data-del-action]").forEach((b) => b.onclick = () => { if (confirm("Supprimer cette action ?")) { state.actions = state.actions.filter((x) => x.id !== b.dataset.delAction); save(); view.detailId = null; go("actions"); } });

  // Rendez-vous
  c.querySelectorAll("[data-open-rdv]").forEach((r) => r.onclick = () => openDetail("rendezvous", r.dataset.openRdv));
  const backRdv = c.querySelector("[data-back-rdv]"); if (backRdv) backRdv.onclick = () => { view.detailId = null; render(); };
  c.querySelectorAll("[data-add-rdv]").forEach((b) => b.onclick = () => { const x = { id: uid(), title: "", date: todayISO(), time: "", location: "", contactId: null, withName: "", missionId: null, notes: "", createdAt: Date.now() }; state.rendezvous.push(x); save(); openDetail("rendezvous", x.id); });
  c.querySelectorAll("[data-rdv-contact]").forEach((sel) => sel.onchange = () => { const r = state.rendezvous.find((x) => x.id === sel.dataset.rdvContact); if (!r) return; r.contactId = sel.value || null; const ct = state.contacts.find((x) => x.id === r.contactId); if (ct) r.withName = contactName(ct); save(); render(); });
  c.querySelectorAll("[data-del-rdv]").forEach((b) => b.onclick = () => { if (confirm("Supprimer ce rendez-vous ?")) { state.rendezvous = state.rendezvous.filter((x) => x.id !== b.dataset.delRdv); save(); view.detailId = null; go("rendezvous"); } });

  // Planning : ouvrir l'élément dans sa section
  c.querySelectorAll("[data-plan-open]").forEach((r) => r.onclick = () => { const sec = r.dataset.planOpen, id = r.dataset.planId; if (id) openDetail(sec, id); else go(sec); });
  c.querySelectorAll("[data-ptab]").forEach((b) => b.onclick = () => { planningTab = b.dataset.ptab; render(); });
  c.querySelectorAll("[data-attab]").forEach((b) => b.onclick = () => { atTab = b.dataset.attab; render(); });

  // ---- Agenda Google -----------------------------------------------------
  if (calVisible() && !calBusy && window.DriveSync && DriveSync.isConnected()) loadCalendar(false);
  c.querySelectorAll("[data-cal-open]").forEach((r) => r.onclick = () => {
    const id = r.dataset.calOpen; if (id) openDetail("rendezvous", "gcal:" + id);
  });
  c.querySelectorAll("[data-cal-slot]").forEach((el) => el.addEventListener("click", (ev) => {
    ev.stopPropagation(); openDetail("rendezvous", "gcal:" + el.dataset.calSlot);
  }));
  c.querySelectorAll("[data-cal-refresh]").forEach((b) => b.onclick = () => loadCalendar(true));
  c.querySelectorAll("[data-cal-enable]").forEach((b) => b.onclick = () => enableCalendar());
  c.querySelectorAll("[data-cal-unlink]").forEach((b) => b.onclick = () => unlinkCalendar());
  c.querySelectorAll("[data-cal-toggle]").forEach((cb) => cb.onchange = () => { DriveSync.setCalendarOff(cb.dataset.calToggle, !cb.checked); calendar = { events: calendar.events, at: 0, error: null }; loadCalendar(true); });
  const calImp = c.querySelector("[data-cal-import]");
  if (calImp) calImp.onclick = () => importCalEvent(calImp.dataset.calImport);
  wireTimetable(c);
}

// ---- Kanban : glisser-déposer d'une carte vers une autre colonne ----
// Glisser-déposer générique entre colonnes d'un tableau (tâches, missions…).
//   cardAttr : attribut portant l'identifiant de la carte
//   colAttr  : attribut portant le code de la colonne
//   label    : libellé affiché pendant le glissement
//   current  : code de colonne actuel d'un identifiant
//   onDrop   : appelé si la carte change de colonne
function wireBoardDnD(c, cardAttr, colAttr, label, current, onDrop) {
  const cols = Array.from(c.querySelectorAll("[" + colAttr + "]"));
  if (!cols.length) return;
  const colCode = (el) => el.getAttribute(colAttr);
  c.querySelectorAll("[" + cardAttr + "]").forEach((card) => {
    card.addEventListener("pointerdown", (ev) => {
      // on ne démarre pas de glissement depuis un champ ou un bouton
      if (ev.target.closest("input,select,textarea,button,a")) return;
      const id = card.getAttribute(cardAttr);
      const txt = label(id);
      if (txt == null) return;
      ev.preventDefault(); card.setPointerCapture(ev.pointerId);
      const ghost = document.createElement("div");
      ghost.className = "tt-ghost"; ghost.textContent = txt;
      ghost.style.left = ev.clientX + 8 + "px"; ghost.style.top = ev.clientY + 8 + "px";
      document.body.appendChild(ghost);
      let moved = false;
      const highlight = (el) => cols.forEach((k) => k.classList.toggle("kb-over", k === el));
      const colAt = (x, y) => cols.find((k) => { const r = k.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; }) || null;
      const onMove = (e) => {
        moved = true;
        ghost.style.left = e.clientX + 8 + "px"; ghost.style.top = e.clientY + 8 + "px";
        highlight(colAt(e.clientX, e.clientY));
      };
      const onUp = (e) => {
        card.removeEventListener("pointermove", onMove); card.removeEventListener("pointerup", onUp); card.removeEventListener("pointercancel", onUp);
        ghost.remove(); highlight(null);
        if (!moved) return;
        const target = colAt(e.clientX, e.clientY);
        if (target && colCode(target) !== current(id)) onDrop(id, colCode(target));
      };
      card.addEventListener("pointermove", onMove); card.addEventListener("pointerup", onUp); card.addEventListener("pointercancel", onUp);
    });
  });
}
function wireKanban(c) {
  // tableau des tâches
  wireBoardDnD(c, "data-task-card", "data-kanban-col",
    (id) => { const t = state.tasks.find((x) => x.id === id); return t ? (t.title || "Tâche") : null; },
    (id) => { const t = state.tasks.find((x) => x.id === id); return t ? (t.status || "aFaire") : ""; },
    (id, code) => { const t = state.tasks.find((x) => x.id === id); if (t) { setTaskField(t, "status", code); save(); render(); } });
  // tableau des missions
  wireBoardDnD(c, "data-mission-card", "data-mission-col",
    (id) => { const m = findMission(id); return m ? (m.title || "Projet") : null; },
    (id) => { const m = findMission(id); return m ? (m.statusCode || "aDemarrer") : ""; },
    (id, code) => { const m = findMission(id); if (m) { m.statusCode = code; save(); render(); } });
}

// ---- Emploi du temps : glisser-déposer, redimensionnement, création ----
function wireTimetable(c) {
  const grid = c.querySelector("#ttGrid");
  c.querySelectorAll("[data-day]").forEach((b) => b.onclick = () => { const d = new Date(planningDate + "T12:00:00"); d.setDate(d.getDate() + Number(b.dataset.day)); planningDate = d.toISOString().slice(0, 10); render(); });
  const todayBtn = c.querySelector("[data-day-today]"); if (todayBtn) todayBtn.onclick = () => { planningDate = todayISO(); render(); };
  const addSlot = c.querySelector("[data-add-slot]");
  if (addSlot) addSlot.onclick = () => { const s = newSlot(planningDate, defaultFreeStart(planningDate), DEFAULT_DUR, "Créneau"); save(); render(); slotEditor(s.id); };
  if (!grid) return;

  const minFromY = (clientY) => {
    const r = grid.getBoundingClientRect();
    return clampStart(snap(DAY_START + (clientY - r.top) / PX_PER_MIN));
  };

  // Cocher / décocher la tâche liée directement sur le créneau
  grid.querySelectorAll("[data-slot-done]").forEach((b) => {
    b.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    b.addEventListener("click", (ev) => { ev.stopPropagation(); toggleSlotTask(b.dataset.slotDone); });
  });

  // Déplacer / redimensionner un créneau existant
  grid.querySelectorAll("[data-slot]").forEach((el) => {
    const id = el.dataset.slot;
    el.addEventListener("pointerdown", (ev) => {
      if (ev.target.hasAttribute("data-slot-done")) return;   // clic sur la pastille ✓
      const s = state.slots.find((x) => x.id === id); if (!s) return;
      const resizing = ev.target.hasAttribute("data-resize");
      ev.preventDefault(); el.setPointerCapture(ev.pointerId);
      const y0 = ev.clientY, start0 = s.start, dur0 = s.duration;
      let moved = false;
      const onMove = (e) => {
        const dm = snap((e.clientY - y0) / PX_PER_MIN);
        if (Math.abs(e.clientY - y0) > 3) moved = true;
        if (resizing) {
          const dur = Math.max(MIN_DUR, Math.min(dur0 + dm, DAY_END - start0));
          el.style.height = Math.max(Math.round(dur * PX_PER_MIN), 12) + "px";
          el.dataset.tmpDur = dur;
        } else {
          const st = Math.max(DAY_START, Math.min(start0 + dm, DAY_END - dur0));
          el.style.top = Math.round((st - DAY_START) * PX_PER_MIN) + "px";
          el.dataset.tmpStart = st;
        }
      };
      const onUp = () => {
        el.removeEventListener("pointermove", onMove); el.removeEventListener("pointerup", onUp); el.removeEventListener("pointercancel", onUp);
        if (!moved) { slotEditor(id); return; }
        if (resizing && el.dataset.tmpDur) s.duration = Number(el.dataset.tmpDur);
        else if (!resizing && el.dataset.tmpStart) s.start = Number(el.dataset.tmpStart);
        save(); render();
      };
      el.addEventListener("pointermove", onMove); el.addEventListener("pointerup", onUp); el.addEventListener("pointercancel", onUp);
    });
  });

  // Cliquer une zone vide → nouveau créneau de 45 min
  grid.addEventListener("click", (ev) => {
    if (ev.target.closest("[data-slot],[data-cal-slot]")) return;
    const st = minFromY(ev.clientY);
    const s = newSlot(planningDate, Math.min(st, DAY_END - DEFAULT_DUR), DEFAULT_DUR, "Créneau");
    save(); render(); slotEditor(s.id);
  });

  // Glisser une tâche depuis le panneau vers la grille
  c.querySelectorAll("[data-drag-task]").forEach((chip) => {
    chip.addEventListener("pointerdown", (ev) => {
      const t = state.tasks.find((x) => x.id === chip.dataset.dragTask); if (!t) return;
      ev.preventDefault(); chip.setPointerCapture(ev.pointerId);
      const ghost = document.createElement("div");
      ghost.className = "tt-ghost"; ghost.textContent = t.title || "Tâche";
      ghost.style.left = ev.clientX + 8 + "px"; ghost.style.top = ev.clientY + 8 + "px";
      document.body.appendChild(ghost);
      let moved = false;
      const onMove = (e) => { moved = true; ghost.style.left = e.clientX + 8 + "px"; ghost.style.top = e.clientY + 8 + "px"; };
      const onUp = (e) => {
        chip.removeEventListener("pointermove", onMove); chip.removeEventListener("pointerup", onUp); chip.removeEventListener("pointercancel", onUp);
        ghost.remove();
        const r = grid.getBoundingClientRect();
        if (moved && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          const st = Math.min(minFromY(e.clientY), DAY_END - DEFAULT_DUR);
          newSlot(planningDate, st, DEFAULT_DUR, t.title || "Tâche", t.id, t.missionId || null);
          if ((t.status || "aFaire") === "aFaire") t.status = "enCours";
          save(); render();
        }
      };
      chip.addEventListener("pointermove", onMove); chip.addEventListener("pointerup", onUp); chip.addEventListener("pointercancel", onUp);
    });
  });
}
function newSlot(date, start, duration, title, taskId, missionId) {
  const s = { id: uid(), date, start: clampStart(snap(start)), duration: Math.max(MIN_DUR, snap(duration)), title: title || "Créneau", taskId: taskId || null, missionId: missionId || null, notes: "", createdAt: Date.now() };
  if (s.start + s.duration > DAY_END) s.duration = DAY_END - s.start;
  state.slots.push(s);
  return s;
}
// Premier créneau libre de la journée (sinon 9h).
function defaultFreeStart(date) {
  const slots = daySlots(date);
  let t = Math.max(DAY_START, 540);
  for (const s of slots) { if (t + DEFAULT_DUR <= s.start) break; t = Math.max(t, slotEnd(s)); }
  return Math.min(t, DAY_END - DEFAULT_DUR);
}

// ----------------------------- Import / Export -----------------------------
function normStatus(c) { return STATUSES.some((s) => s.code === c) ? c : "aDemarrer"; }
function normKind(c) { return KINDS.some((k) => k.code === c) ? c : "note"; }
function importClick() {
  const inp = document.createElement("input");
  inp.type = "file"; inp.accept = ".json,application/json";
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => importJSON(String(r.result)); r.readAsText(f); };
  inp.click();
}
function importJSON(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { alert("Fichier JSON invalide."); return; }
  if (Array.isArray(data)) data = { missions: data };
  const replace = confirm("Remplacer TOUTES les données actuelles par ce fichier ?\n\n(OK = remplacer · Annuler = ajouter aux données existantes)");
  if (replace) state = blankState();

  const compByName = {};
  (data.companies || []).forEach((c) => {
    const m = { id: uid(), name: c.name || "", legalForm: c.legalForm || "", role: c.role || "filiale", notes: c.notes || "", initialCashBalance: Number(c.initialCashBalance) || 0, cashBalanceDate: (c.cashBalanceDate || "").slice(0, 10) || todayISO(), activities: (c.activities || []).map((a) => ({ id: uid(), name: a.name || "", detail: a.detail || "" })) };
    state.companies.push(m); if (m.name) compByName[m.name] = m.id;
  });
  (data.categories || []).forEach((c) => { if (c.name && !state.categories.some((x) => x.name === c.name)) state.categories.push({ name: c.name, nature: NATURES.some((n) => n.code === c.nature) ? c.nature : "charge", sortIndex: Number(c.sortIndex) || 0 }); });
  (data.contacts || []).forEach((c) => state.contacts.push({ id: uid(), firstName: c.firstName || "", lastName: c.lastName || "", organization: c.organization || "", jobTitle: c.jobTitle || "", email: c.email || "", phone: c.phone || "", address: c.address || "", linkedIn: c.linkedIn || "", category: (CONTACT_CATS.some((x) => x.code === c.category) ? c.category : "client"), notes: c.notes || "", companyId: compByName[c.companyName] || null }));
  const contactByName = {}; state.contacts.forEach((c) => { contactByName[contactName(c)] = c.id; });
  (data.invoices || []).forEach((v) => state.invoices.push({ id: uid(), title: v.title || "", reference: v.reference || "", direction: v.direction === "depense" ? "depense" : "recette", status: (INV_STATUSES.some((x) => x.code === v.status) ? v.status : "aEmettre"), amount: Number(v.amount) || 0, vatRate: v.vatRate == null ? 20 : Number(v.vatRate), startDate: (v.startDate || "").slice(0, 10) || todayISO(), hasDueDate: !!v.hasDueDate, dueDate: (v.dueDate || "").slice(0, 10), paymentDate: (v.paymentDate || "").slice(0, 10), companyId: compByName[v.companyName] || null, contactId: contactByName[v.contactName] || null, categoryName: v.categoryName || "", payMode: v.payMode === "associe" ? "associe" : "compte", accountId: null, associateId: contactByName[v.associateName] || null, receiptUrl: v.receiptUrl || "", noReceipt: !!v.noReceipt }));
  const missionByTitle = {};
  // En mode « ajouter », une tâche peut viser un projet déjà présent.
  state.missions.forEach((m) => { if (m.title) missionByTitle[m.title] = m.id; });
  (data.missions || []).forEach((m, i) => { const nm = { id: uid(), title: m.title || "", statusCode: normStatus(m.statusCode || m.status), companyId: compByName[m.companyName] || null, startDate: (m.startDate || "").slice(0, 10), createdAt: Date.now() + i, entries: (m.entries || []).map((e) => ({ id: uid(), kind: normKind(e.kind), title: e.title || "", content: e.content || "", date: (e.date || "").slice(0, 10) || todayISO(), url: e.url || e.urlString || "", accumulatedSeconds: Number(e.accumulatedSeconds) || 0, timerStartedAt: null, createdAt: Date.now() })) }; state.missions.push(nm); if (nm.title) missionByTitle[nm.title] = nm.id; });
  (data.tasks || []).forEach((t) => state.tasks.push({ id: uid(), title: t.title || "", status: (TASK_STATUSES.some((s) => s.code === t.status) ? t.status : "aFaire"), missionId: missionByTitle[t.missionTitle] || null, dueDate: (t.dueDate || "").slice(0, 10), section: t.section || "", assignee: t.assignee || "", progress: Number(t.progress) || 0, notes: t.notes || "", origin: t.origin || "manuel", createdAt: Date.now() }));
  (data.actions || []).forEach((a) => state.actions.push({ id: uid(), title: a.title || "", projectName: a.projectName || "", missionId: missionByTitle[a.missionTitle] || null, request: a.request || "", contactId: null, recipientName: a.recipientName || "", recipientEmail: a.recipientEmail || "", dueDate: (a.dueDate || "").slice(0, 10), reminderDaily: a.reminderDaily !== false, closed: !!a.closed, closedAt: a.closedAt || null, createdAt: Date.now() }));
  (data.rendezvous || []).forEach((r) => state.rendezvous.push({ id: uid(), title: r.title || "", date: (r.date || "").slice(0, 10), time: r.time || "", location: r.location || "", contactId: null, withName: r.withName || "", missionId: missionByTitle[r.missionTitle] || null, notes: r.notes || "", createdAt: Date.now() }));
  const accByKey = {};
  (data.accounts || []).forEach((a) => { const na = { id: uid(), companyId: compByName[a.companyName] || null, name: a.name || "", initialBalance: Number(a.initialBalance) || 0, balanceDate: (a.balanceDate || "").slice(0, 10) || todayISO() }; state.accounts.push(na); if (na.name) accByKey[(a.companyName || "") + "|" + na.name] = na.id; });
  const assoByName = {}; state.contacts.forEach((c) => { assoByName[contactName(c)] = c.id; });
  (data.ccaMovements || []).forEach((m) => state.ccaMovements.push({ id: uid(), date: (m.date || "").slice(0, 10) || todayISO(), associateId: assoByName[m.associateName] || null, companyId: compByName[m.companyName] || null, kind: ["apport", "remboursement", "ouverture", "solde", "autre"].indexOf(m.kind) > -1 ? m.kind : "apport", amount: m.kind === "ouverture" || m.kind === "solde" ? Number(m.amount) || 0 : Math.abs(Number(m.amount) || 0), notes: m.notes || "" }));
  (data.salaries || []).forEach((s) => state.salaries.push({ id: uid(), contactId: assoByName[s.contactName] || null, name: s.name || "", companyId: compByName[s.companyName] || null, month: (s.month || "").slice(0, 7) || new Date().toISOString().slice(0, 7), gross: Number(s.gross) || 0, charges: Number(s.charges) || 0, net: Number(s.net) || 0, status: s.status === "paye" ? "paye" : "aPayer", paymentDate: (s.paymentDate || "").slice(0, 10), accountId: null, notes: s.notes || "", invoiceId: null }));
  (data.slots || []).forEach((s) => state.slots.push({ id: uid(), date: (s.date || "").slice(0, 10) || todayISO(), start: clampStart(snap(Number(s.start) || DAY_START)), duration: Math.max(MIN_DUR, snap(Number(s.duration) || DEFAULT_DUR)), title: s.title || "Créneau", taskId: null, missionId: missionByTitle[s.missionTitle] || null, notes: s.notes || "", createdAt: Date.now() }));
  (data.recurrences || []).forEach((r) => state.recurrences.push({ id: uid(), kind: r.kind === "task" ? "task" : "invoice", active: r.active !== false, title: r.title || "", frequency: (FREQS.some((f) => f.code === r.frequency) ? r.frequency : "mensuelle"), anchorDate: (r.anchorDate || "").slice(0, 10) || todayISO(), lastGenerated: (r.lastGenerated || "").slice(0, 10) || null, direction: r.direction === "recette" ? "recette" : "depense", amount: Number(r.amount) || 0, vatRate: r.vatRate == null ? 20 : Number(r.vatRate), categoryName: r.categoryName || "", companyId: compByName[r.companyName] || null, missionId: missionByTitle[r.missionTitle] || null }));

  save();
  alert(`Import terminé : ${state.companies.length} société(s), ${state.contacts.length} contact(s), ${state.invoices.length} facture(s), ${state.missions.length} projet(s).`);
  go("dashboard");
}
function exportJSON() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "operations01-data.json"; a.click(); URL.revokeObjectURL(a.href);
}

// ----------------------------- Google Drive -----------------------------
function renderDriveBar() {
  const el = document.getElementById("driveBar"); if (!el) return;
  const cfgOk = window.OPERATIONS01_CONFIG && OPERATIONS01_CONFIG.googleClientId;
  if (!cfgOk) { el.innerHTML = `<div class="muted" style="font-size:12px;line-height:1.4">Google Drive non configuré.<br>Voir README → « Google Drive ».</div>`; return; }
  // IMPORTANT : tout le HTML est écrit en UNE fois. Un « innerHTML += » ultérieur
  // reconstruirait les nœuds et supprimerait les gestionnaires de clic déjà posés.
  const connected = window.DriveSync && DriveSync.isConnected();
  const reauth = connected && DriveSync.needsAuth();
  const main = connected
    ? `<div style="font-size:13px">☁︎ <strong>Drive</strong> · <span id="driveStatus" class="muted">${reauth ? "reconnexion nécessaire" : "synchronisé"}</span></div>
       <button class="btn ${reauth ? "" : "ghost"} small" id="driveReconnect" style="width:100%;margin-top:6px">Reconnecter</button>
       <button class="btn ghost small" id="driveBackups" style="width:100%;margin-top:6px">${icon("archive")} Sauvegardes</button>`
    : `<button class="btn secondary small" id="driveConnect" style="width:100%">Se connecter à Google Drive</button>`;
  el.innerHTML = main
    + `<div class="app-version"><span>Version ${APP_VERSION}</span><button class="btn ghost small" id="appUpdate">↻ Mettre à jour</button></div>`;
  // Les gestionnaires sont attachés APRÈS l'écriture complète du HTML.
  const bk = el.querySelector("#driveBackups"); if (bk) bk.onclick = openBackups;
  const rb = el.querySelector("#driveReconnect"); if (rb) rb.onclick = reconnectDrive;
  const cn = el.querySelector("#driveConnect"); if (cn) cn.onclick = connectDrive;
  const up = el.querySelector("#appUpdate"); if (up) up.onclick = forceUpdate;
}
// Vide le cache local du navigateur et recharge la dernière version publiée.
async function forceUpdate() {
  try {
    if (window.caches && caches.keys) { const keys = await caches.keys(); await Promise.all(keys.map((k) => caches.delete(k))); }
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch (e) {}
  // paramètre unique pour contourner le cache HTTP de Safari
  location.replace(location.pathname + "?maj=" + Date.now());
}
// ---- Panneau Sauvegardes ----
function closeModal() { const m = document.getElementById("modalOverlay"); if (m) m.remove(); }
function showModal(html) {
  closeModal();
  const ov = document.createElement("div");
  ov.id = "modalOverlay"; ov.className = "modal-overlay";
  ov.innerHTML = `<div class="modal">${html}</div>`;
  ov.addEventListener("click", (e) => { if (e.target === ov) closeModal(); });
  document.body.appendChild(ov);
  return ov;
}
async function openBackups() {
  showModal(`<div class="modal-head"><strong class="grow">Sauvegardes Google Drive</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <div class="muted" style="font-size:13px;margin-bottom:10px">Une sauvegarde automatique est créée chaque jour. Tu peux en restaurer une, ou en créer une maintenant.</div>
    <div class="inline" style="margin-bottom:10px"><button class="btn small" data-backup-now>Sauvegarder maintenant</button></div>
    <div id="backupList" class="muted" style="font-size:14px">Chargement…</div>`);
  document.querySelector("[data-modal-close]").onclick = closeModal;
  document.querySelector("[data-backup-now]").onclick = async () => {
    try { await DriveSync.backupNow(state); await refreshBackupList(); } catch (e) { alert("Sauvegarde impossible : " + e.message); }
  };
  refreshBackupList();
}
async function refreshBackupList() {
  const box = document.getElementById("backupList"); if (!box) return;
  try {
    const files = await DriveSync.listBackups();
    if (!files.length) { box.innerHTML = "Aucune sauvegarde pour l'instant."; return; }
    box.innerHTML = files.map((f) => {
      const conflict = f.name.indexOf("conflit") > -1;
      const when = f.modifiedTime ? new Date(f.modifiedTime).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : "";
      return `<div class="row" style="cursor:default;border-left-color:${conflict ? "var(--alert)" : "var(--primary)"}">
        <div class="grow"><div class="r-title" style="font-size:14px">${conflict ? "⚠️ Conflit" : "🛟 Sauvegarde"} · ${esc(when)}</div>
          <div class="r-sub" style="font-size:12px">${esc(f.name)}</div></div>
        <button class="btn ghost small" data-restore="${f.id}">Restaurer</button></div>`;
    }).join("");
    box.querySelectorAll("[data-restore]").forEach((b) => b.onclick = async () => {
      if (!confirm("Restaurer cette sauvegarde ? Les données actuelles seront remplacées (une sauvegarde de sécurité est créée avant).")) return;
      try {
        await DriveSync.backupNow(state); // filet de sécurité avant restauration
        const restored = await DriveSync.restore(b.dataset.restore);
        state = Object.assign(blankState(), restored);
        save(); closeModal(); go("dashboard");
        alert("Sauvegarde restaurée.");
      } catch (e) { alert("Restauration impossible : " + e.message); }
    });
  } catch (e) { box.innerHTML = "Impossible de charger les sauvegardes : " + esc(e.message); }
}
// Reconnexion depuis le bouton : ouvre la fenêtre Google (obligatoire sur Safari,
// qui bloque le renouvellement silencieux). L'appel part directement du clic.
function reconnectDrive() {
  if (!(window.DriveSync && DriveSync.configured())) { alert("Google Drive n'est pas configuré (identifiant client manquant dans config.js)."); return; }
  const p = DriveSync.reconnect();
  p.then((remote) => {
    if (remote === null && DriveSync.redirecting && DriveSync.redirecting()) return; // redirection en cours
    applyRemote(remote);
    renderDriveBar(); render(); loadMails(); loadCalendar(true);
    toast("Google Drive reconnecté ✓");
  }).catch((e) => {
    renderDriveBar();
    alert("Reconnexion impossible : " + e.message
      + "\n\nSur iPhone (Safari) :\n• autorise les fenêtres surgissantes pour ce site (Réglages → Safari → Bloquer les pop-up : désactivé) ;\n• puis appuie de nouveau sur « Reconnecter ».\n\nTes données restent enregistrées sur l'appareil : rien n'est perdu.");
  });
}
async function connectDrive() {
  if (!(window.DriveSync && DriveSync.configured())) { alert("Google Drive n'est pas configuré (identifiant client manquant dans config.js)."); return; }
  try {
    const remote = await DriveSync.connect();
    if (remote === null && !DriveSync.isConnected()) return; // redirection vers Google en cours
    applyRemote(remote);
    if (generateRecurrences() > 0) save();
    renderDriveBar(); render();
    loadMails(); loadCalendar(true);
  } catch (e) { alert("Connexion Google Drive impossible : " + e.message); }
}

// ----------------------------- Graphiques (SVG, sans librairie) -----------------------------
function fmtK(v) { const a = Math.abs(v); if (a >= 1000) return (v / 1000).toFixed(a >= 10000 ? 0 : 1).replace(".", ",") + "k"; return Math.round(v) + ""; }
function svgLineChart(series, opts) {
  opts = opts || {}; const w = opts.w || 560, h = opts.h || 170, pad = { l: 46, r: 14, t: 12, b: 24 }, color = opts.color || "#18c1d8";
  if (series.length < 2) return '<div class="muted" style="font-size:13px">Pas assez de données.</div>';
  const xs = series.map((p) => p.x), ys = series.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  let minY = Math.min(...ys, 0), maxY = Math.max(...ys, 0); if (minY === maxY) maxY = minY + 1;
  const X = (x) => pad.l + (maxX === minX ? 0 : (x - minX) / (maxX - minX)) * (w - pad.l - pad.r);
  const Y = (y) => pad.t + (1 - (y - minY) / (maxY - minY)) * (h - pad.t - pad.b);
  const line = series.map((p) => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(" ");
  const z = Y(0);
  const area = `${X(minX).toFixed(1)},${z.toFixed(1)} ${line} ${X(maxX).toFixed(1)},${z.toFixed(1)}`;
  const yl = [maxY, 0, minY].filter((v, i, a) => a.indexOf(v) === i);
  const grid = yl.map((v) => `<line x1="${pad.l}" y1="${Y(v).toFixed(1)}" x2="${w - pad.r}" y2="${Y(v).toFixed(1)}" stroke="var(--line)"/><text x="${pad.l - 5}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--muted)">${fmtK(v)}</text>`).join("");
  const xl = (opts.xTicks || []).map((t) => `<text x="${X(t.x).toFixed(1)}" y="${h - 7}" text-anchor="middle" font-size="10" fill="var(--muted)">${esc(t.label)}</text>`).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-width:100%;height:auto" preserveAspectRatio="xMidYMid meet">
    ${grid}<polygon points="${area}" fill="${color}" opacity="0.14"/>
    <polyline points="${line}" fill="none" stroke="${color}" stroke-width="2.5"/>${xl}</svg>`;
}
function svgBarChart(series, opts) {
  opts = opts || {}; const w = opts.w || 560, h = opts.h || 170, pad = { l: 46, r: 14, t: 12, b: 26 }, color = opts.color || "#4dc8bb";
  if (!series.length) return '<div class="muted" style="font-size:13px">Pas de données.</div>';
  const ys = series.map((s) => s.value);
  let minY = Math.min(...ys, 0), maxY = Math.max(...ys, 0); if (minY === maxY) maxY = minY + 1;
  const n = series.length, bw = (w - pad.l - pad.r) / n;
  const Y = (y) => pad.t + (1 - (y - minY) / (maxY - minY)) * (h - pad.t - pad.b);
  const z = Y(0);
  const bars = series.map((s, i) => { const x = pad.l + i * bw + bw * 0.15, bwi = bw * 0.7; const yTop = Y(Math.max(s.value, 0)); const hh = Math.abs(Y(s.value) - z); return `<rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${bwi.toFixed(1)}" height="${Math.max(hh, 1).toFixed(1)}" rx="2" fill="${color}"/><text x="${(x + bwi / 2).toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="9" fill="var(--muted)">${esc(s.label)}</text>`; }).join("");
  const yl = [maxY, 0].filter((v, i, a) => a.indexOf(v) === i);
  const grid = yl.map((v) => `<line x1="${pad.l}" y1="${Y(v).toFixed(1)}" x2="${w - pad.r}" y2="${Y(v).toFixed(1)}" stroke="var(--line)"/><text x="${pad.l - 5}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--muted)">${fmtK(v)}</text>`).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-width:100%;height:auto">${grid}${bars}</svg>`;
}
function last12MonthsCA() {
  const now = new Date(); const arr = []; const idx = {};
  for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; idx[key] = arr.length; arr.push({ key, label: d.toLocaleDateString("fr-FR", { month: "short" }), value: 0 }); }
  state.invoices.filter((v) => v.direction === "recette").forEach((v) => { const k = (v.startDate || "").slice(0, 7); if (k in idx) arr[idx[k]].value += (v.amount || 0); });
  return arr;
}

// ----------------------------- Exports (PDF via impression + CSV) -----------------------------
const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 210" width="150" height="49" role="img" aria-label="choice">
  <defs><linearGradient id="choiceGrad" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#0FB6D8"/><stop offset="0.5" stop-color="#7FC96B"/><stop offset="1" stop-color="#F2D64B"/></linearGradient></defs>
  <text x="8" y="165" font-family="'Baloo 2','Quicksand','Nunito','Segoe UI',Helvetica,Arial,sans-serif" font-weight="800" font-size="200" fill="url(#choiceGrad)">choice</text></svg>`;
function reportHeader(subtitle) {
  const d = new Date().toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
  // « Suivi du temps · Projet » : le rapport sur la première ligne, le complément (projet, période) sur la seconde.
  const i = String(subtitle || "").indexOf(" · "), t1 = i > -1 ? subtitle.slice(0, i) : subtitle, t2 = i > -1 ? subtitle.slice(i + 3) : "";
  return `<div class="rep-head"><div>${LOGO_SVG}</div>
    <div style="flex:1"></div>
    <div style="text-align:right"><div class="rep-title">${esc(t1)}</div>${t2 ? `<div class="rep-title2">${esc(t2)}</div>` : ""}<div class="rep-date">Édité le ${d} · choice</div></div></div>`;
}
function printReport(fileTitle, subtitle, bodyHtml) {
  let pa = document.getElementById("printArea");
  if (!pa) { pa = document.createElement("div"); pa.id = "printArea"; document.body.appendChild(pa); }
  pa.innerHTML = reportHeader(subtitle) + bodyHtml;
  const prev = document.title; document.title = fileTitle;
  const restore = () => { document.title = prev; window.removeEventListener("afterprint", restore); };
  window.addEventListener("afterprint", restore);
  window.print();
}
const repNum = (v) => euros(v);
function reportTresorerie() {
  const now = new Date();
  const ents = treasuryEntities();
  const rows = ents.map((c) => `<tr><td>${esc(c.name || "Sans nom")}</td><td class="num">${repNum(companyBalance(c, now))}</td></tr>`).join("");
  return `<table class="rep-table"><tbody>
      <tr class="rep-total"><td>Trésorerie consolidée (aujourd'hui)</td><td class="num">${repNum(treasuryNow(now))}</td></tr></tbody></table>
    <div class="rep-section">Prévisionnel</div>
    <table class="rep-table"><tbody>
      <tr><td>À 30 jours</td><td class="num">${repNum(treasuryProjected(now, 30))}</td></tr>
      <tr><td>À 60 jours</td><td class="num">${repNum(treasuryProjected(now, 60))}</td></tr>
      <tr><td>À 90 jours</td><td class="num">${repNum(treasuryProjected(now, 90))}</td></tr></tbody></table>
    <div class="rep-section">Par société</div>
    <table class="rep-table"><thead><tr><th>Société</th><th class="num">Solde</th></tr></thead><tbody>${rows || '<tr><td colspan="2">—</td></tr>'}</tbody></table>`;
}
// Libellé de la période affichée dans Temps (semaine, mois, année).
function tempsPeriodeLabel(r) {
  if (r.kind === "annee") return `Année ${r.label}`;
  if (r.kind === "mois") return r.label.charAt(0).toUpperCase() + r.label.slice(1);
  return `Semaine du ${fmtDate(iso(r.start))} au ${fmtDate(iso(new Date(r.end - 86400000)))}`;
}
const repH = (sec) => (sec / 3600).toFixed(2).replace(".", ",");
// Vue globale : une ligne par projet (année : une colonne par mois en plus).
function reportTemps() {
  const r = timeRange();
  const { total, per } = timeBreakdown(r.start, r.end);
  let months = [], perMonth = [];
  if (r.kind === "annee") {
    const y = r.start.getFullYear();
    months = Array.from({ length: 12 }, (_, i) => new Date(y, i, 1).toLocaleDateString("fr-FR", { month: "short" }).replace(".", ""));
    perMonth = Array.from({ length: 12 }, (_, i) => timeBreakdown(new Date(y, i, 1), new Date(y, i + 1, 1)));
  }
  const mcells = (fn) => months.map((_, i) => `<td class="num rep-small">${fn(perMonth[i])}</td>`).join("");
  const rows = per.map((p) => `<tr><td>${esc(p.title)}</td>${mcells((pm) => { const q = pm.per.find((z) => z.id === p.id); return q ? repH(q.s) : ""; })}<td class="num">${repH(p.s)}</td><td class="num">${fmtDuration(p.s)}</td></tr>`).join("");
  return `<div class="rep-date">${esc(tempsPeriodeLabel(r))} · vue globale par projet</div>
    <table class="rep-table"><thead><tr><th>Projet</th>${months.map((m) => `<th class="num rep-small">${esc(m)}</th>`).join("")}<th class="num">Heures</th><th class="num">Durée</th></tr></thead><tbody>
    ${rows || `<tr><td colspan="${3 + months.length}">Aucun temps sur cette période.</td></tr>`}
    <tr class="rep-total"><td>Total</td>${mcells((pm) => pm.total ? repH(pm.total) : "")}<td class="num">${repH(total)}</td><td class="num">${fmtDuration(total)}</td></tr></tbody></table>`;
}
// Vue détaillée : pour chaque projet, les journées et leurs éléments (titre, précisions), avec les sous-totaux.
function reportTempsDetail(ids) {
  const r = timeRange();
  const { per } = timeBreakdown(r.start, r.end);
  const list = per.filter((p) => !ids || ids.indexOf(p.id) > -1);
  if (!list.length) return `<div class="rep-date">${esc(tempsPeriodeLabel(r))}</div><p>Aucun temps sur cette période.</p>`;
  const dayLabel = (d) => { const t = new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: r.kind === "annee" ? "numeric" : undefined }); return t.charAt(0).toUpperCase() + t.slice(1); };
  const blocks = list.map((p, idx) => {
    const m = findMission(p.id); if (!m) return "";
    const days = timeDetail(m, r.start, r.end).sort((a, b) => a.date.localeCompare(b.date));
    const rows = days.map((d) => `<tr class="rep-day"><td colspan="2">${esc(dayLabel(d.date))}</td><td class="num">${fmtDuration(d.total)}</td></tr>` +
      d.items.sort((a, b) => (a.e.createdAt || 0) - (b.e.createdAt || 0)).map(({ e, s }) => `<tr><td class="rep-kind">${esc(kindMeta(e.kind).label)}</td><td><div>${esc(e.title || kindMeta(e.kind).label)}</div>${e.content ? `<div class="rep-sub">${esc(String(e.content)).replace(/\n/g, "<br>")}</div>` : ""}</td><td class="num">${fmtDuration(s)}</td></tr>`).join("")).join("");
    return `<div class="rep-project${idx ? " rep-break" : ""}"><div class="rep-section">${esc(m.title || "Sans titre")} <span class="rep-h">${fmtDuration(p.s)} · ${repH(p.s)} h</span></div>
      <table class="rep-table rep-detail"><thead><tr><th style="width:16%">Type</th><th>Élément</th><th class="num" style="width:14%">Durée</th></tr></thead><tbody>${rows}
      <tr class="rep-total"><td colspan="2">Total ${esc(m.title || "")}</td><td class="num">${fmtDuration(p.s)}</td></tr></tbody></table></div>`;
  }).join("");
  const total = list.reduce((t, p) => t + p.s, 0);
  const recap = list.length > 1 ? `<table class="rep-table"><thead><tr><th>Projet</th><th class="num">Heures</th><th class="num">Durée</th></tr></thead><tbody>${list.map((p) => `<tr><td>${esc(p.title)}</td><td class="num">${repH(p.s)}</td><td class="num">${fmtDuration(p.s)}</td></tr>`).join("")}<tr class="rep-total"><td>Total</td><td class="num">${repH(total)}</td><td class="num">${fmtDuration(total)}</td></tr></tbody></table>` : "";
  return `<div class="rep-date">${esc(tempsPeriodeLabel(r))} · ${list.length > 1 ? "vue détaillée par projet" : "détail du projet"}</div>${recap}${blocks}`;
}
// Choix de l'export PDF du suivi de temps : global, détaillé (tous les projets) ou un projet.
function openTempsPdfDialog() {
  const r = timeRange(), { per } = timeBreakdown(r.start, r.end);
  const sel = timeProject && per.some((p) => p.id === timeProject) ? timeProject : (per[0] ? per[0].id : "");
  const opts = per.map((p) => `<option value="${p.id}" ${p.id === sel ? "selected" : ""}>${esc(p.title)} · ${fmtDuration(p.s)}</option>`).join("");
  const mode0 = timeProject ? "projet" : "global";
  showModal(`<div class="modal-head"><strong class="grow">Exporter le suivi de temps en PDF</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <div class="muted" style="font-size:13px;margin-bottom:10px">${esc(tempsPeriodeLabel(r))} · ${per.length} projet${per.length > 1 ? "s" : ""}</div>
    <label class="field inline-check"><input type="radio" name="tpdf" value="global" ${mode0 === "global" ? "checked" : ""}/><span><strong>Vue globale</strong> · une ligne par projet, heures et durée</span></label>
    <label class="field inline-check"><input type="radio" name="tpdf" value="detail" ${mode0 === "detail" ? "checked" : ""}/><span><strong>Vue détaillée, tous les projets</strong> · récapitulatif puis, projet par projet, les journées et leurs éléments</span></label>
    <label class="field inline-check"><input type="radio" name="tpdf" value="projet" ${mode0 === "projet" ? "checked" : ""} ${per.length ? "" : "disabled"}/><span><strong>Détail d'un projet</strong></span></label>
    <select data-tpdf-projet style="margin:0 0 8px 26px;width:calc(100% - 26px)" ${per.length ? "" : "disabled"}>${opts}</select>
    <div class="inline" style="justify-content:flex-end;margin-top:12px;gap:8px"><button class="btn secondary" data-modal-close>Annuler</button><button class="btn" data-tpdf-ok>${icon("file-text")} Générer le PDF</button></div>`);
  document.querySelectorAll("[data-modal-close]").forEach((b) => b.onclick = closeModal);
  const selEl = document.querySelector("[data-tpdf-projet]"); if (selEl) selEl.onfocus = () => { const rb = document.querySelector('input[name="tpdf"][value="projet"]'); if (rb) rb.checked = true; };
  document.querySelector("[data-tpdf-ok]").onclick = () => {
    const mode = (document.querySelector('input[name="tpdf"]:checked') || {}).value || "global";
    const periode = tempsPeriodeLabel(r);
    closeModal();
    if (mode === "detail") printReport(`choice - Suivi du temps détaillé - ${periode}`, `Suivi du temps · ${periode}`, reportTempsDetail(null));
    else if (mode === "projet" && selEl && selEl.value) { const m = findMission(selEl.value); printReport(`choice - Suivi du temps - ${m ? m.title : ""} - ${periode}`, `Suivi du temps · ${m ? m.title : ""}`, reportTempsDetail([selEl.value])); }
    else printReport(`choice - Suivi du temps - ${periode}`, `Suivi du temps · ${periode}`, reportTemps());
  };
}
function reportDashboard() {
  const now = new Date();
  const caFacture = sumAmount(recettes().filter((v) => (v.status === "emise" || v.status === "payee") && cdrEstProduit(v)));
  const caEncaisse = sumAmount(recettes().filter((v) => v.status === "payee" && cdrEstProduit(v)));
  const produits = sumLines(cdrLinesIn("produit", 0, 0));
  const charges = sumLines(cdrLinesIn("charge", 0, 0));   // achats immobilisés : par leurs dotations
  const line = (k, v) => `<tr><td>${k}</td><td class="num">${v}</td></tr>`;
  return `<div class="rep-section">Activité (HT)</div><table class="rep-table"><tbody>
      ${line("CA facturé (émises + payées)", repNum(caFacture))}${line("CA encaissé (payées)", repNum(caEncaisse))}
      ${line("Produits", repNum(produits))}${line("Charges", repNum(charges))}
      <tr class="rep-total"><td>Résultat à date</td><td class="num">${repNum(produits - charges)}</td></tr></tbody></table>
    <div class="rep-section">Trésorerie (TTC)</div><table class="rep-table"><tbody>
      ${line("Disponible aujourd'hui", repNum(treasuryNow(now)))}${line("Prévisionnel 30 j", repNum(treasuryProjected(now, 30)))}
      ${line("Prévisionnel 60 j", repNum(treasuryProjected(now, 60)))}${line("Prévisionnel 90 j", repNum(treasuryProjected(now, 90)))}</tbody></table>
    <div class="rep-section">Structure</div><table class="rep-table"><tbody>
      ${line("Sociétés", state.companies.length)}${line("Contacts", state.contacts.length)}
      ${line("Projets en cours", state.missions.filter((m) => m.statusCode === "enCours").length)}</tbody></table>`;
}
// --- CSV ---
function csvCell(s) { return '"' + String(s == null ? "" : s).replace(/"/g, '""') + '"'; }
const csvNum = (v) => (+v || 0).toFixed(2).replace(".", ",");
function downloadFile(name, content, type) { const blob = new Blob([content], { type }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href); }
function contactNameById(id) { const c = state.contacts.find((x) => x.id === id); return c ? contactName(c) : ""; }
function exportFacturesCSV() {
  const H = ["Date", "Intitulé", "Société", "Catégorie", "Nature", "Sens", "Statut", "Montant HT", "TVA %", "Montant TTC", "Échéance", "Payée le", "Tiers", "Justificatif", "Amortie sur (ans)", "Mise en service"];
  const rows = [...state.invoices].sort((a, b) => (b.startDate || "").localeCompare(a.startDate || "")).map((v) => [
    v.startDate || "", v.title || "", companyName(v.companyId), v.categoryName || "", invImmo(v) ? "immobilisation" : invNature(v), v.direction === "recette" ? "Recette" : "Dépense", invStatusLabel(v.status),
    csvNum(v.amount), v.vatRate == null ? "" : v.vatRate, csvNum(invTTC(v)), v.dueDate || "", v.paymentDate || "", contactNameById(v.contactId), v.receiptUrl || (v.noReceipt ? "(non requis)" : "MANQUANT"),
    invImmo(v) ? String(Number(v.amort.years)).replace(".", ",") : "", invImmo(v) ? amortStart(v) : ""]);
  const csv = "﻿" + [H, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n");
  downloadFile("operations01-factures.csv", csv, "text/csv;charset=utf-8");
}
function exportTempsCSV() {
  const r = timeRange();
  const { total, per } = timeBreakdown(r.start, r.end);
  const h2 = (sec) => (sec / 3600).toFixed(2).replace(".", ",");
  let H = ["Projet", "Heures", "Durée"], rows, entete;
  if (r.kind === "annee") {
    const y = r.start.getFullYear(), months = Array.from({ length: 12 }, (_, i) => new Date(y, i, 1).toLocaleDateString("fr-FR", { month: "short" }));
    const pm = Array.from({ length: 12 }, (_, i) => timeBreakdown(new Date(y, i, 1), new Date(y, i + 1, 1)));
    H = ["Projet"].concat(months, ["Heures", "Durée"]);
    rows = per.map((p) => [p.title].concat(pm.map((x) => { const q = x.per.find((z) => z.id === p.id); return h2(q ? q.s : 0); }), [h2(p.s), fmtDuration(p.s)]));
    rows.push(["TOTAL"].concat(pm.map((x) => h2(x.total)), [h2(total), fmtDuration(total)]));
    entete = [["Année", r.label].concat(Array(H.length - 2).fill(""))];
  } else {
    rows = per.map((p) => [p.title, h2(p.s), fmtDuration(p.s)]);
    rows.push(["TOTAL", h2(total), fmtDuration(total)]);
    entete = [[r.kind === "mois" ? "Mois" : "Semaine", r.label, ""]];
  }
  const csv = "\ufeff" + [...entete, [], H, ...rows].map((x) => x.map(csvCell).join(";")).join("\r\n");
  downloadFile(`operations01-temps-${r.kind}.csv`, csv, "text/csv;charset=utf-8");
}


// ----------------------------- Chronos live -----------------------------
// Notifications : au lancement puis toutes les 5 minutes (les échéances changent
// de jour, les mails arrivent par les analyses).
refreshNotifications();
setInterval(refreshNotifications, 5 * 60000);
if (pendingRequests().length) scheduleRequestPoll();
// Événements du Mac mini : relecture périodique pour tenir la pastille à jour.
// v155 : rien n'est relu tant que l'onglet est caché (batterie, données) ; au retour au premier plan,
// tout ce qui est périmé est relu d'un coup.
function periodicReads() {
  if (document.visibilityState === "hidden") return;
  if (eventsReady() && Date.now() - eventLoadedAt > EVENT_FRESH) loadEvenements();
  if (assistantReady() && Date.now() - assistantLoadedAt > EVENT_FRESH) loadAssistant();
  loadLivraisons(false);
}
setInterval(periodicReads, 60000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { periodicReads(); if (view.section === "reunions") loadTranscriptions(false); } });
setInterval(() => {
  document.querySelectorAll("[data-entry-time]").forEach((span) => {
    const id = span.dataset.entryTime;
    for (const m of state.missions) { const e = (m.entries || []).find((x) => x.id === id); if (e && e.timerStartedAt) span.textContent = fmtDuration(entryElapsed(e)); }
  });
  document.querySelectorAll("[data-total]").forEach((span) => { const m = findMission(span.dataset.total); if (m && (m.entries || []).some((e) => e.timerStartedAt)) span.textContent = fmtDuration(missionTotal(m)); });
  document.querySelectorAll("[data-week]").forEach((span) => { const m = findMission(span.dataset.week); if (m && (m.entries || []).some((e) => e.timerStartedAt)) span.textContent = fmtDuration(projectWeekSeconds(m)); });
  // compteur « Temps » du menu : suit le chrono en cours
  if (state.missions.some((m) => (m.entries || []).some((e) => e.timerStartedAt))) {
    const el = document.getElementById("navCount-time");
    if (el) el.textContent = fmtDurationShort(weekWorkedSeconds());
  }
}, 1000);

// Les menus « ⋯ » se referment quand on touche ailleurs.
document.addEventListener("click", (e) => {
  document.querySelectorAll("details.more[open]").forEach((d) => { if (!d.contains(e.target)) d.open = false; });
});

// ----------------------------- Installation (PWA) -----------------------------
let deferredPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredPrompt = e; document.getElementById("installBanner").style.display = "flex"; });
document.getElementById("installBtn").onclick = () => { document.getElementById("installBanner").style.display = "none"; if (deferredPrompt) { deferredPrompt.prompt(); deferredPrompt = null; } };
document.getElementById("installClose").onclick = () => { document.getElementById("installBanner").style.display = "none"; };

// ----------------------------- Démarrage -----------------------------
if (generateRecurrences() > 0) save();
seedVip(); seedLexique();
seedBilan();
seedPipelines();
handleAddContactParam();
// La TVA reversée à l'État, ou remboursée par lui, n'est ni une charge ni un produit : la catégorie « TVA » est hors
// résultat (jusqu'en v176, l'app la créait en charge). Enregistrement « silencieux » : une correction faite au
// démarrage ne doit pas dater la copie locale comme récente — une copie ancienne passerait alors pour la bonne
// et écraserait le Drive à la fusion. Les calculs n'en dépendent pas (catNature).
// Une même catégorie en plusieurs exemplaires (créée sur plusieurs appareils avant leur synchronisation) n'en garde
// qu'un : l'identifiant fixe s'il existe, sinon le plus petit — le même choix sur chaque appareil, pour qu'il en
// reste toujours un après la fusion. Les écritures désignent leur catégorie par son nom : rien d'autre ne change.
(function categoriesPropres() {
  let n = 0; state.categories.forEach((c) => { if (c && normName(c.name) === "TVA" && c.nature !== "bilan") { c.nature = "bilan"; n++; } });
  const groupes = {};
  state.categories.forEach((c) => { if (!c || !String(c.name || "").trim()) return; const k = c.name + "\u0000" + catNature(c); (groupes[k] = groupes[k] || []).push(c); });
  const retirer = new Set();
  Object.keys(groupes).forEach((k) => {
    const g = groupes[k]; if (g.length < 2) return;
    const garde = g.find((c) => c.id === catIdDe(c.name)) || g.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)))[0];
    g.forEach((c) => { if (c !== garde) retirer.add(c); });
  });
  if (retirer.size) { state.categories = state.categories.filter((c) => !retirer.has(c)); n += retirer.size; }
  if (n) save({ silent: true });
})();
// Passage à IndexedDB (v176) : l'état et la base y sont recopiés tels quels — l'état d'abord —, puis la base,
// la copie la plus lourde, quitte localStorage, ce qui y libère la place des réglages et des jetons.
(function migrerStockage() {
  const S = window.Stockage; if (!(S && S.actif())) return;
  const ini = stockageInitial();
  let lsBase = null; try { lsBase = localStorage.getItem(BASE_KEY); } catch (e) {}
  let etat = Promise.resolve(true);
  if (!ini.etat) { try { const json = JSON.stringify(state); stateStamp = Math.max(Date.now(), stateStamp + 1); etat = S.ecrire("etat", { t: stateStamp, json }); } catch (e) {} }
  if (!lsBase) return;
  const base = ini.base ? Promise.resolve(true) : etat.then(() => S.ecrire("base", { t: Date.now(), json: lsBase }));
  base.then((ok) => { if (ok) { try { localStorage.removeItem(BASE_KEY); } catch (e) {} } });
})();
render();
renderDriveBar();
if (window.DriveSync && DriveSync.setMerger) DriveSync.setMerger((remote, local) => mergeStates(syncBase, local, remote));
if (window.DriveSync && DriveSync.onRemote) DriveSync.onRemote((merged) => adoptRemote(merged, "Modifications d'un autre appareil fusionnées ✓"));
if (window.DriveSync && DriveSync.onSynced) DriveSync.onSynced((content) => setSyncBase(content));
// Appareil laissé ouvert : on relit Drive toutes les deux minutes et au retour
// au premier plan, pour reprendre ce que les autres appareils ont écrit.
// Jamais pendant une saisie (le rendu remplacerait le champ en cours).
// Relecture fréquente quand l'app est à l'écran (façon Google Docs : ce qu'on
// fait sur le téléphone apparaît sur le Mac en quelques secondes), plus espacée
// quand elle est en arrière-plan. Une relecture ne coûte qu'un appel de
// métadonnées tant que rien n'a changé.
const PULL_VISIBLE = 20000, PULL_HIDDEN = 2 * 60000;
let lastPull = 0;
async function pullRemote() {
  if (!(window.DriveSync && DriveSync.refresh && DriveSync.isConnected())) return;
  const ae = document.activeElement;
  if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || "")) return;
  lastPull = Date.now();
  try { await DriveSync.refresh(state); } catch (e) {}
}
setInterval(() => {
  const every = document.visibilityState === "hidden" ? PULL_HIDDEN : PULL_VISIBLE;
  if (Date.now() - lastPull >= every - 500) pullRemote();
}, PULL_VISIBLE);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") pullRemote(); });

// Renouvellement invisible du jeton Google (Safari, iPhone) : la page se
// recharge le temps d'un aller-retour chez Google. On ne le fait qu'à un moment
// calme — rien en cours de saisie, aucune fenêtre ouverte, pas de geste depuis
// 20 s — ou quand l'app est en arrière-plan ; et on revient sur le même écran.
const VIEW_KEY = "op01_view";
let lastActivity = Date.now();
["pointerdown", "keydown", "touchstart"].forEach((ev) => document.addEventListener(ev, () => { lastActivity = Date.now(); }, { capture: true, passive: true }));
if (window.DriveSync && DriveSync.setSilentGate) DriveSync.setSilentGate(() => {
  if (document.visibilityState === "hidden") return true;
  if (document.getElementById("modalOverlay")) return false;
  const ae = document.activeElement;
  if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || "")) return false;
  return Date.now() - lastActivity > 20000;
});
// Dans Finances, on retient aussi l'onglet et la pièce ou l'opération ouverte : après un
// aller-retour chez Google (renouvellement, ou accord pour l'aperçu), on retrouve la même pièce.
if (window.DriveSync && DriveSync.onBeforeRedirect) DriveSync.onBeforeRedirect(() => {
  try { localStorage.setItem(VIEW_KEY, JSON.stringify({ view, t: Date.now(), fin: view.section === "finances" ? { financeTab, txOpen, txPreview, rapTab, rapOpen, rapApercu } : null })); } catch (e) {}
});
(function restoreViewAfterRedirect() {
  if (!(window.DriveSync && DriveSync.cameBack && DriveSync.cameBack())) return;
  try {
    const j = JSON.parse(localStorage.getItem(VIEW_KEY) || "null");
    localStorage.removeItem(VIEW_KEY);
    if (j && j.view && Date.now() - (j.t || 0) < 10 * 60000 && SECTIONS.some((s) => s.id === j.view.section)) {
      view = j.view;
      const f = j.view.section === "finances" && j.fin;
      if (f) {
        const texte = (v) => (typeof v === "string" && v ? v : null);
        if (texte(f.financeTab)) financeTab = f.financeTab;
        txOpen = texte(f.txOpen); txPreview = texte(f.txPreview);
        if (texte(f.rapTab)) rapTab = f.rapTab;
        rapOpen = texte(f.rapOpen); rapApercu = texte(f.rapApercu);
      }
      render();
    }
  } catch (e) {}
})();
apercuRetour();
if (window.DriveSync) DriveSync.onStatus((s) => {
  const el = document.getElementById("driveStatus");
  if (el) el.textContent = s;
  // le bouton « Reconnecter » apparaît/disparaît selon l'état
  if (s === "reconnexion nécessaire" || s === "connecté") { renderDriveBar(); renderMoreBadge(); }
});

// Reconnexion automatique à Google Drive (silencieuse) au lancement.
// Le script Google est chargé en différé : on attend qu'il soit prêt.
(function autoReconnect(tries) {
  tries = tries || 0;
  if (!window.DriveSync) return;
  // On attend le script Google, mais sans jamais rester bloqué : au-delà de ~10 s
  // on lance quand même autoConnect, qui basculera sur « reconnexion nécessaire ».
  if (!DriveSync.ready() && tries < 25) { setTimeout(() => autoReconnect(tries + 1), 400); return; }
  DriveSync.autoConnect().then((remote) => {
    if (remote) applyRemote(remote);
    if (generateRecurrences() > 0) save();
    renderDriveBar(); render(); loadMails(); loadCalendar(true);
  }).catch(() => { renderDriveBar(); });
})();

// ----------------------------- Assistant vocal (niveau 1 : sans réseau, sans IA) -----------------------------
// Bouton micro → reconnaissance vocale du navigateur → moteur de réponses sur les données
// de l'app (agenda, brief, tâches, temps, trésorerie) → réponse affichée et lue à voix haute.
// Tout est local : aucun serveur, aucun coût.
let voiceClock = () => new Date();          // remplaçable dans les tests
const VOICE_SPEAK_KEY = "op01_voice_speak";
let voiceSpeak = (() => { try { return localStorage.getItem(VOICE_SPEAK_KEY) !== "0"; } catch (e) { return true; } })();
function voiceMinutes(q) {
  let m;
  if (/demi[- ]heure/.test(q)) return 30;
  if (/quart d heure/.test(q)) return 15;
  if (/trois quarts d heure/.test(q)) return 45;
  if ((m = q.match(/(\d+)\s*h(?:eures?)?\s*(\d+)?/))) return Number(m[1]) * 60 + (Number(m[2]) || 0);
  if (/\b(une|1) heure\b/.test(q)) return 60;
  if (/\bdeux heures\b/.test(q)) return 120;
  if ((m = q.match(/(\d+)\s*(min|minutes?)\b/))) return Number(m[1]);
  return null;
}
// Agenda d'un jour : rendez-vous saisis + agenda Google, triés par heure.
function voiceAgenda(dateISO) {
  const items = state.rendezvous.filter((r) => r.date === dateISO).map((r) => ({ time: r.time || "", title: r.title || "Rendez-vous", who: r.withName || contactNameById(r.contactId) || "" }))
    .concat((calendar.events || []).filter((e) => e.date === dateISO).map((e) => ({ time: e.allDay ? "" : (e.time || ""), title: e.title, who: "" })));
  const seen = new Set();
  return items.filter((x) => { const k = x.time + "|" + voiceNorm(x.title); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => (a.time || "00:00").localeCompare(b.time || "00:00"));
}
function voiceNextEvent() {
  const now = voiceClock(), today = localISO(now), hhmm = now.toTimeString().slice(0, 5);
  return voiceAgenda(today).find((x) => x.time && x.time > hhmm) || null;
}
// Éléments à faire, par ordre de priorité : le brief du matin s'il existe, sinon retards, échéances du jour, messages urgents.
function voicePriorities() {
  const b = BRIEF_ENABLED ? briefOf() : null, today = localISO(voiceClock()), out = [];
  if (b && Array.isArray(b.elements)) {
    b.elements.forEach((el) => {
      if (briefElementState(el).done) return;
      const p = briefLabelParts(el);
      const label = p.action ? `${p.action} ${p.qui} — ${p.sujet}` : p.parent ? `${p.parent}, étape ${p.step} sur ${p.steps} : ${p.sujet}` : p.sujet;
      out.push({ label, min: Number(el.estimationMin) || 0, kind: el.type, id: el.id });
    });
  }
  if (!out.length) {
    state.tasks.filter((t) => !taskDone(t) && t.dueDate && t.dueDate < today).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).forEach((t) => out.push({ label: voiceTaskLabel(t) + " (en retard)", min: voiceTaskEstim(t), kind: "task", id: t.id }));
    state.tasks.filter((t) => !taskDone(t) && t.dueDate === today).forEach((t) => out.push({ label: voiceTaskLabel(t), min: taskIsMultiDay(t) ? taskLoadOn(t, today) : voiceTaskEstim(t), kind: "task", id: t.id }));
    state.tasks.filter((t) => !taskDone(t) && taskIsMultiDay(t) && t.dueDate !== today && taskLoadDays(t).indexOf(today) > -1).forEach((t) => out.push({ label: voiceTaskLabel(t) + " (part du jour)", min: taskLoadOn(t, today), kind: "task", id: t.id }));
    eventsNew().filter((e) => eventUrgence(e) <= 2).forEach((e) => out.push({ label: `${EVENT_ACTION_VERB[e.action] || "Traiter"} ${(e.expediteur && e.expediteur.nom) || ""} — ${e.sujet || ""}`, min: 0, kind: "evenement", id: e.id }));
  }
  return out;
}
// Ce qui tient dans N minutes : éléments prioritaires estimés, puis tâches estimées, en gardant l'ordre.
function voiceFitIn(minutes) {
  const seen = new Set(), pool = [];
  voicePriorities().forEach((x) => { if (x.min > 0) { pool.push(x); seen.add(x.id); } });
  state.tasks.filter((t) => !taskDone(t) && !seen.has(t.id) && voiceTaskEstim(t) > 0)
    .sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"))
    .forEach((t) => pool.push({ label: voiceTaskLabel(t), min: voiceTaskEstim(t), kind: "task", id: t.id }));
  const chosen = []; let left = minutes;
  pool.forEach((x) => { if (chosen.length < 5 && x.min <= left) { chosen.push(x); left -= x.min; } });
  return chosen;
}
function voiceList(intro, items, fmt) {
  const lines = items.map(fmt);
  return { text: intro + (lines.length ? " " + lines.map((l, i) => `${i + 1}. ${l}`).join(". ") + "." : ""),
    html: `<p>${esc(intro)}</p>` + (lines.length ? `<ol>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ol>` : "") };
}
const VOICE_HELP = ["Qu'est-ce que j'ai dans mon agenda aujourd'hui ?", "Qu'est-ce que je dois faire en priorité ?", "J'ai 30 minutes avant mon prochain call, que puis-je faire ?", "Qu'est-ce qui est en retard ?", "Combien de messages à traiter ?", "Combien d'heures cette semaine ?", "Où en est la trésorerie ?"];
function voiceAnswer(question) {
  const q = voiceNorm(question);
  const now = voiceClock(), today = localISO(now);
  if (!q) return { text: "Je t'écoute.", html: "<p>Je t'écoute.</p>" };
  // Créneau : « j'ai 30 minutes », « une demi-heure avant mon prochain call »
  let minutes = voiceMinutes(q);
  const nextRef = /prochain (call|rendez[- ]?vous|rdv|reunion|point|appel)/.test(q);
  const wantsSlot = /j ai|avant|que puis|qu est ce que je peux|faire|avancer|creneau|libre/.test(q);
  if (minutes == null && nextRef && wantsSlot) {
    const nx = voiceNextEvent();
    if (nx) { const [h, m] = nx.time.split(":").map(Number); minutes = Math.max(0, h * 60 + m - (now.getHours() * 60 + now.getMinutes())); }
  }
  if (minutes != null && wantsSlot) {
    const nx = nextRef ? voiceNextEvent() : null;
    const items = voiceFitIn(minutes);
    const intro = `Avec ${fmtEstim(minutes) || "0 min"}${nx ? ` avant « ${nx.title} » à ${voiceHour(nx.time)}` : ""}, tu peux :`;
    if (!items.length) {
      const pr = voicePriorities().slice(0, 3);
      return voiceList(`Aucune tâche estimée ne tient dans ${fmtEstim(minutes) || "ce créneau"}. Les priorités du moment :`, pr, (x) => x.label);
    }
    const total = items.reduce((t, x) => t + x.min, 0);
    const r = voiceList(intro, items, (x) => `${x.label} (${fmtEstim(x.min)})`);
    r.text += ` Soit ${fmtEstim(total)} au total.`; r.html += `<p class="muted">Soit ${esc(fmtEstim(total))} au total.</p>`;
    return r;
  }
  if (nextRef) {
    const nx = voiceNextEvent();
    return nx ? { text: `Ton prochain rendez-vous : ${nx.title} à ${voiceHour(nx.time)}.`, html: `<p>Prochain rendez-vous : <strong>${esc(nx.title)}</strong> à ${esc(voiceHour(nx.time))}.</p>` }
      : { text: "Plus de rendez-vous aujourd'hui.", html: "<p>Plus de rendez-vous aujourd'hui.</p>" };
  }
  if (/agenda|rendez[- ]?vous|rdv|reunion|calendrier|journee|programme/.test(q)) {
    const tomorrow = /demain/.test(q);
    const d = tomorrow ? localISO(new Date(now.getTime() + 86400000)) : today;
    const items = voiceAgenda(d);
    const when = tomorrow ? "Demain" : "Aujourd'hui";
    if (!items.length) return { text: `${when}, rien dans ton agenda.`, html: `<p>${when}, rien dans ton agenda.</p>` };
    return voiceList(`${when}, ${items.length} rendez-vous :`, items, (x) => `${x.time ? "à " + voiceHour(x.time) + ", " : ""}${x.title}${x.who ? " avec " + x.who : ""}`);
  }
  if (/retard/.test(q)) {
    const late = state.tasks.filter((t) => !taskDone(t) && t.dueDate && t.dueDate < today).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    if (!late.length) return { text: "Rien en retard. Bravo.", html: "<p>Rien en retard. Bravo.</p>" };
    return voiceList(`${late.length} tâche${late.length > 1 ? "s" : ""} en retard. Les plus anciennes :`, late.slice(0, 5), (t) => `${voiceTaskLabel(t)}, prévue le ${fmtDate(t.dueDate)}`);
  }
  if (/a traiter|message|mail|courrier|boite/.test(q)) {
    const evs = eventsNew().slice().sort((a, b) => eventUrgence(a) - eventUrgence(b));
    if (!evs.length) return { text: "Aucun message à traiter.", html: "<p>Aucun message à traiter.</p>" };
    return voiceList(`${evs.length} message${evs.length > 1 ? "s" : ""} à traiter. Les plus urgents :`, evs.slice(0, 5), (e) => `${EVENT_ACTION_VERB[e.action] || "Traiter"} ${(e.expediteur && e.expediteur.nom) || ""} — ${e.sujet || ""}`);
  }
  if (/priorit|d abord|en premier|commenc|urgent|dois[- ]je faire|quoi faire|je fais quoi|to ?do|liste du jour|brief|a faire/.test(q)) {
    const pr = voicePriorities();
    if (!pr.length) return { text: "Rien de prioritaire : ni brief, ni retard, ni échéance aujourd'hui.", html: "<p>Rien de prioritaire : ni brief, ni retard, ni échéance aujourd'hui.</p>" };
    return voiceList(`${pr.length} chose${pr.length > 1 ? "s" : ""} à faire. Dans l'ordre :`, pr.slice(0, 5), (x) => x.label + (x.min ? ` (${fmtEstim(x.min)})` : ""));
  }
  if (/temps|travaill|heures|chrono/.test(q)) {
    const secs = weekWorkedSeconds(), running = state.missions.filter(missionRunning).map((m) => m.title || "un projet");
    const t = `Cette semaine, ${secs > 0 ? fmtDurationShort(secs) : "aucun temps"} enregistré${secs > 0 ? "" : ""}.` + (running.length ? ` Un chronomètre tourne sur ${running.join(" et ")}.` : "");
    return { text: t, html: `<p>${esc(t)}</p>` };
  }
  if (/tresorerie|solde|banque|compte|argent|cash/.test(q)) {
    const ents = treasuryEntities();
    if (!ents.length) return { text: "Aucune trésorerie renseignée.", html: "<p>Aucune trésorerie renseignée.</p>" };
    return voiceList("Trésorerie :", ents, (c) => `${c.name || "Société"} : ${voiceEuros(companyBalance(c, now))}`);
  }
  if (/aide|que sais|que peux|comment|bonjour|salut/.test(q)) return voiceList("Tu peux me demander par exemple :", VOICE_HELP, (x) => x);
  return voiceList("Je n'ai pas compris. Essaie par exemple :", VOICE_HELP.slice(0, 4), (x) => x);
}
// --- Voix : synthèse et reconnaissance du navigateur ---
let voiceRec = null, voiceListening = false;
function voiceSpeakText(text) {
  if (!voiceSpeak || typeof speechSynthesis === "undefined" || typeof SpeechSynthesisUtterance === "undefined") return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text).replace(/€/g, "euros").replace(/·/g, ","));
    u.lang = "fr-FR"; u.rate = 1;
    const voices = speechSynthesis.getVoices ? speechSynthesis.getVoices() : [];
    const fr = voices.filter((v) => /^fr/i.test(v.lang));
    const pick = fr.find((v) => /am[ée]lie|audrey|aur[ée]lie|thomas|marie/i.test(v.name)) || fr[0];
    if (pick) u.voice = pick;
    speechSynthesis.speak(u);
  } catch (e) {}
}
const voiceRecognitionAvailable = () => typeof window !== "undefined" && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
function voiceAsk(question) {
  const a = voiceAnswer(question);
  const t = document.getElementById("voiceTranscript"), r = document.getElementById("voiceReply");
  if (t) t.textContent = question;
  if (r) r.innerHTML = a.html;
  voiceSpeakText(a.text);
  return a;
}
// iPhone/iPad : dans l'app installée sur l'écran d'accueil, la reconnaissance vocale de
// Safari est annoncée mais ne démarre jamais. On passe alors par la dictée du clavier iOS
// (touche micro du clavier), qui marche partout.
const voiceIsIOS = () => typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
const voiceIOSStandalone = () => voiceIsIOS() && (navigator.standalone === true || (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches));
function voiceKeyboardDictation(msg) {
  const st = document.getElementById("voiceStatus"), input = document.getElementById("voiceInput");
  if (st) st.innerHTML = msg || (voiceIsIOS() ? "Ici, la dictée passe par le clavier : appuie sur la touche <strong>micro du clavier</strong>, parle, puis « Envoyer »." : "La dictée n'est pas disponible ici : écris ta question ci-dessous.");
  if (input) { try { input.focus(); } catch (e) {} }
}
function voiceStart() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const st = document.getElementById("voiceStatus"), mic = document.getElementById("voiceMic");
  if (!SR || voiceIOSStandalone()) { voiceKeyboardDictation(); return; }
  if (voiceListening && voiceRec) { try { voiceRec.stop(); } catch (e) {} return; }
  try { if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel(); } catch (e) {}
  const rec = new SR(); voiceRec = rec;
  rec.lang = "fr-FR"; rec.interimResults = true; rec.maxAlternatives = 1; rec.continuous = false;
  let finalText = "", started = false, ended = false;
  const alive = () => { started = true; clearTimeout(watchdog); };
  // Garde-fou : si rien ne se passe en 2,5 s (ni démarrage, ni erreur), on bascule sur le clavier.
  const watchdog = setTimeout(() => { if (!started && !ended) { try { rec.abort(); } catch (e) {} voiceListening = false; if (mic) mic.classList.remove("listening"); voiceKeyboardDictation(); } }, 2500);
  rec.onstart = () => { alive(); voiceListening = true; if (mic) mic.classList.add("listening"); if (st) st.textContent = "Je t'écoute…"; };
  rec.onaudiostart = alive; rec.onsoundstart = alive; rec.onspeechstart = alive;
  rec.onresult = (ev) => {
    alive();
    let interim = "";
    for (let i = ev.resultIndex; i < ev.results.length; i++) { const r = ev.results[i]; if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript; }
    const t = document.getElementById("voiceTranscript"); if (t) t.textContent = finalText || interim;
  };
  rec.onerror = (ev) => {
    alive(); ended = true;
    if (ev.error === "not-allowed" || ev.error === "service-not-allowed") voiceKeyboardDictation("Micro refusé par le navigateur. " + (voiceIsIOS() ? "Utilise la touche <strong>micro du clavier</strong>, puis « Envoyer »." : "Autorise-le dans les réglages du site, ou écris ta question."));
    else if (st) st.textContent = "Je n'ai pas entendu. Réessaie, ou écris ta question.";
  };
  rec.onend = () => {
    ended = true; clearTimeout(watchdog);
    voiceListening = false; if (mic) mic.classList.remove("listening");
    if (finalText.trim()) { if (st) st.textContent = ""; voiceAsk(finalText.trim()); }
    else if (st && !/refusé|entendu|clavier|disponible/.test(st.textContent)) st.textContent = "Appuie sur le micro et pose ta question.";
  };
  try { rec.start(); } catch (e) { clearTimeout(watchdog); voiceKeyboardDictation("Impossible de démarrer le micro. " + (voiceIsIOS() ? "Utilise la touche <strong>micro du clavier</strong>, puis « Envoyer »." : "Écris ta question ci-dessous.")); }
}
function openVoice(initialQuestion) {
  showModal(`<div class="modal-head"><img src="logo.png?v=${APP_VERSION.replace(/^v/, "")}" alt="choice" style="height:22px"/><span class="grow"></span>
      <label class="inline-check" style="margin:0;font-size:13px"><input type="checkbox" id="voiceSpeakToggle" ${voiceSpeak ? "checked" : ""}/> <span>Lire à voix haute</span></label>
      <button class="btn ghost small" data-modal-close>${icon("x")}</button></div>
    <div class="voice-body">
      <button class="voice-mic" id="voiceMic" title="Parler">${icon("mic")}</button>
      <div class="muted" id="voiceStatus" style="font-size:13px;text-align:center">${voiceRecognitionAvailable() && !voiceIOSStandalone() ? "Appuie sur le micro et pose ta question." : (voiceIsIOS() ? "Ici, la dictée passe par le clavier : appuie sur la touche <strong>micro du clavier</strong>, parle, puis « Envoyer »." : "La dictée n'est pas disponible ici : écris ta question ci-dessous.")}</div>
      <div class="voice-transcript" id="voiceTranscript"></div>
      <div class="voice-reply" id="voiceReply"></div>
      <form class="inline" id="voiceForm" style="gap:8px"><input id="voiceInput" placeholder="Ou écris ta question…" autocomplete="off"/><button class="btn small" type="submit">Envoyer</button></form>
      <div class="chip-row voice-suggest">${VOICE_HELP.slice(0, 4).map((h) => `<button class="chip" data-voice-q="${esc(h)}">${esc(h)}</button>`).join("")}</div>
    </div>`);
  document.querySelectorAll("[data-modal-close]").forEach((b) => b.onclick = () => { try { if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel(); if (voiceRec) voiceRec.abort(); } catch (e) {} closeModal(); });
  const mic = document.getElementById("voiceMic"); if (mic) mic.onclick = voiceStart;
  const tg = document.getElementById("voiceSpeakToggle"); if (tg) tg.onchange = () => { voiceSpeak = tg.checked; try { localStorage.setItem(VOICE_SPEAK_KEY, voiceSpeak ? "1" : "0"); } catch (e) {} if (!voiceSpeak && typeof speechSynthesis !== "undefined") speechSynthesis.cancel(); };
  const form = document.getElementById("voiceForm"), input = document.getElementById("voiceInput");
  if (form) form.onsubmit = (ev) => { ev.preventDefault(); const q = (input.value || "").trim(); if (q) { voiceAsk(q); input.value = ""; } };
  document.querySelectorAll("[data-voice-q]").forEach((b) => b.onclick = () => voiceAsk(b.dataset.voiceQ));
  if (initialQuestion) voiceAsk(initialQuestion);
  else if (voiceRecognitionAvailable() && !voiceIOSStandalone()) voiceStart();
  else voiceKeyboardDictation();
}
// ============================ Notifications poussées (téléphone et Mac) ============================
// L'app n'a pas de serveur : c'est le Mac mini qui envoie les notifications (bibliothèque web-push,
// clés VAPID), d'après les abonnements que chaque appareil enregistre ici (state.pushSubscriptions,
// exportés par le relais). La clé publique VAPID est publiée par le Mac mini dans le fichier assistant
// (push.publicKey) ; les abonnements qu'il ne peut plus joindre sont listés dans push.invalides.
// Le service worker affiche la bannière et pose la pastille ; un clic ouvre l'écran visé.
function pushSupported() { return !!(("serviceWorker" in navigator) && ("PushManager" in window) && ("Notification" in window)); }
function pushPublicKey() { const p = assistantStore && assistantStore.push; return (p && p.publicKey) || ""; }
function pushStandalone() { return !!navigator.standalone || !!(window.matchMedia && matchMedia("(display-mode: standalone)").matches); }
function pushDeviceLabel() {
  const ua = navigator.userAgent || "";
  const dev = /iPad/.test(ua) ? "iPad" : /iPhone/.test(ua) ? "iPhone" : /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "PC" : /Android/.test(ua) ? "Android" : "Appareil";
  const nav = /CriOS|Chrome/.test(ua) && !/Edg/.test(ua) ? "Chrome" : /Edg/.test(ua) ? "Edge" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Safari/.test(ua) ? "Safari" : "navigateur";
  return `${dev} · ${nav}${pushStandalone() ? " (app installée)" : ""}`;
}
function b64ToBytes(s) { const pad = "=".repeat((4 - s.length % 4) % 4); const b = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, (c) => c.charCodeAt(0)); }
function bytesToB64url(buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
const PUSH_ID_KEY = "op01_push_id";
function pushLocalId() { try { let v = localStorage.getItem(PUSH_ID_KEY); if (!v) { v = uid(); localStorage.setItem(PUSH_ID_KEY, v); } return v; } catch (e) { return "local"; } }
function pushRecord() { return (state.pushSubscriptions || []).find((s) => s.id === pushLocalId()) || null; }
async function pushCurrentSubscription() { try { const reg = await navigator.serviceWorker.ready; return await reg.pushManager.getSubscription(); } catch (e) { return null; } }
function storePushSubscription(sub) {
  state.pushSubscriptions = state.pushSubscriptions || [];
  const j = sub.toJSON ? sub.toJSON() : sub, id = pushLocalId();
  const rec = { id, endpoint: j.endpoint, keys: j.keys || {}, appareil: pushDeviceLabel(), createdAt: (pushRecord() || {}).createdAt || Date.now(), vuLe: Date.now() };
  const i = state.pushSubscriptions.findIndex((s) => s.id === id); if (i > -1) state.pushSubscriptions[i] = rec; else state.pushSubscriptions.push(rec);
  save();
}
async function enablePush() {
  if (!pushSupported()) { toast("Notifications poussées indisponibles dans ce navigateur"); return false; }
  const key = pushPublicKey(); if (!key) { toast("La clé du Mac mini n'est pas encore publiée"); return false; }
  let perm = Notification.permission; if (perm !== "granted") perm = await Notification.requestPermission();
  if (perm !== "granted") { toast("Permission refusée"); return false; }
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub && sub.options && sub.options.applicationServerKey && bytesToB64url(sub.options.applicationServerKey) !== key) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
    storePushSubscription(sub); toast("Notifications activées sur cet appareil ✓"); return true;
  } catch (e) { reportError(e, "abonnement aux notifications"); toast("Activation impossible : " + ((e && e.message) || e)); return false; }
}
async function disablePush() {
  try { const sub = await pushCurrentSubscription(); if (sub) await sub.unsubscribe(); } catch (e) {}
  state.pushSubscriptions = (state.pushSubscriptions || []).filter((s) => s.id !== pushLocalId()); save(); toast("Notifications désactivées sur cet appareil");
}
async function testPush() {
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification("choice · test", { body: "Les notifications fonctionnent sur cet appareil.", icon: "icon-192.png", tag: "test" });
    if (navigator.setAppBadge) { await navigator.setAppBadge(1); setTimeout(updateAppBadge, 4000); }
  } catch (e) { toast("Test impossible : " + ((e && e.message) || e)); }
}
// Après lecture du fichier assistant : abonnements invalidés par le Mac mini retirés, abonnement local
// réconcilié (le navigateur peut le renouveler de lui-même).
async function syncPushSubscription() {
  if (!pushSupported() || !(window.DriveSync && DriveSync.isConnected())) return;
  const inval = (assistantStore && assistantStore.push && assistantStore.push.invalides) || [];
  if (inval.length) { const before = (state.pushSubscriptions || []).length; state.pushSubscriptions = (state.pushSubscriptions || []).filter((s) => inval.indexOf(s.id) < 0 && inval.indexOf(s.endpoint) < 0); if (state.pushSubscriptions.length !== before) save(); }
  const rec = pushRecord(); if (!rec) return;
  const sub = await pushCurrentSubscription(); if (!sub) return;
  const j = sub.toJSON();
  if (j.endpoint !== rec.endpoint) storePushSubscription(sub);
  else if (Date.now() - (rec.vuLe || 0) > 7 * 864e5) { rec.vuLe = Date.now(); save({ silent: true }); }
}
// Pastille sur l'icône de l'app : messages urgents (1–2) non traités.
function urgentCount() { try { return eventsNew().filter((e) => eventUrgence(e) <= 2).length; } catch (e) { return 0; } }
function updateAppBadge() { if (!navigator.setAppBadge) return; const n = urgentCount(); try { const p = n ? navigator.setAppBadge(n) : navigator.clearAppBadge(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
function pushPanelHtml() {
  const rec = pushRecord(), others = (state.pushSubscriptions || []).filter((s) => s.id !== pushLocalId());
  const ios = /iPhone|iPad/.test(navigator.userAgent || "");
  let status;
  if (!pushSupported()) status = ios && !pushStandalone() ? "Sur iPhone, les notifications poussées demandent l'app installée sur l'écran d'accueil (bouton Partager → « Sur l'écran d'accueil »), puis l'activation depuis l'app installée." : "Notifications poussées indisponibles dans ce navigateur.";
  else if (Notification.permission === "denied") status = "Notifications refusées dans les réglages du navigateur pour ce site : à réactiver là-bas, puis revenir ici.";
  else if (!pushPublicKey()) status = "En attente de la clé publique du Mac mini (contrat, section 6). En attendant, les notifications fonctionnent quand l'app est ouverte.";
  else if (rec) status = `Activées sur cet appareil (${esc(rec.appareil || "")}) : bannière et pastille, même app fermée.`;
  else status = "Désactivées sur cet appareil.";
  const btns = pushSupported() && pushPublicKey() && Notification.permission !== "denied"
    ? (rec ? `<button class="btn ghost small" data-push-test>Tester</button><button class="btn ghost small" data-push-off>Désactiver ici</button>` : `<button class="btn secondary small" data-push-on>Activer sur cet appareil</button>`) : "";
  return `<div class="section-h" id="pushPanel">Notifications poussées · téléphone et Mac</div><div class="muted" style="font-size:13px">${status}${!pushSupported() || pushPublicKey() || Notification.permission === "denied" ? "" : ` <span data-push-wait>· vérification…</span>`}</div>
    <div class="inline" style="gap:6px;margin-top:6px;flex-wrap:wrap">${btns}</div>
    ${others.length ? `<div class="muted" style="font-size:12px;margin-top:6px">Autres appareils abonnés : ${others.map((s) => `${esc(s.appareil || "appareil")} <button class="btn ghost small" data-push-forget="${s.id}" title="Retirer cet appareil">✕</button>`).join(" · ")}</div>` : ""}`;
}
function wirePushPanel() {
  // Clé publique absente : relire le fichier assistant (le Mac mini a pu la publier depuis), puis rafraîchir le panneau.
  if (pushSupported() && !pushPublicKey() && Notification.permission !== "denied" && typeof assistantReady === "function" && assistantReady() && !assistantLoading) {
    assistantLoadedAt = 0;
    loadAssistant().then(() => { if (document.getElementById("pushPanel")) { if (pushPublicKey()) showNotifPanel(); else { const w = document.querySelector("[data-push-wait]"); if (w) w.textContent = "· toujours absente du fichier assistant."; } } });
  }
  const on = document.querySelector("[data-push-on]"); if (on) on.onclick = () => enablePush().then(() => showNotifPanel());
  const off = document.querySelector("[data-push-off]"); if (off) off.onclick = () => disablePush().then(() => showNotifPanel());
  const test = document.querySelector("[data-push-test]"); if (test) test.onclick = testPush;
  document.querySelectorAll("[data-push-forget]").forEach((b) => b.onclick = () => { state.pushSubscriptions = (state.pushSubscriptions || []).filter((s) => s.id !== b.dataset.pushForget); save(); showNotifPanel(); });
}
// Clic sur une notification : le service worker demande l'écran visé (page ouverte) ou ouvre l'app avec ?go=…
if (navigator.serviceWorker && navigator.serviceWorker.addEventListener) navigator.serviceWorker.addEventListener("message", (ev) => { const d = ev.data || {}; if (d.type === "ouvrir" && d.section) { if (d.id) openDetail(d.section, d.id); else go(d.section); } });
(function openFromUrl() {
  try {
    const u = new URL(location.href), s = u.searchParams.get("go"); if (!s) return;
    const id = u.searchParams.get("id");
    setTimeout(() => { if (id) openDetail(s, id); else go(s); }, 0);
    u.searchParams.delete("go"); u.searchParams.delete("id");
    history.replaceState(null, "", u.pathname + (u.searchParams.toString() ? "?" + u.searchParams.toString() : "") + u.hash);
  } catch (e) {}
})();

// ============================ Réunions et notes vocales ============================
// L'app enregistre (MediaRecorder), garde l'audio sur l'appareil (IndexedDB) jusqu'à son envoi sur le
// Drive (dossier « Enregistrements choice », envoi reprenable), et décrit l'enregistrement dans
// state.recordings (synchronisé, exporté par le relais). Le Mac mini télécharge l'audio par le relais,
// transcrit (Whisper local), résume, extrait décisions et actions, et poste le tout dans
// operations01-transcriptions.json (contrat, section 7). L'app affiche transcription et résumé, crée les
// tâches proposées, et consigne la réunion dans le journal de bord du projet.
const REC_FOLDER = "Enregistrements choice";
const REC_KINDS = [["reunion", "🎙️", "Réunion"], ["note", "🗒️", "Note vocale"]];
const recKindLabel = (k) => (REC_KINDS.find((x) => x[0] === k) || REC_KINDS[0])[2];
const recKindIcon = (k) => (REC_KINDS.find((x) => x[0] === k) || REC_KINDS[0])[1];
const rec = { active: false, paused: false, media: null, stream: null, chunks: [], mime: "", startedAt: 0, pausedTotal: 0, pauseAt: 0, timer: null, wake: null, title: "", kind: "reunion", missionId: "", uploading: {} };
let transcriptStore = {}, transcriptLoadedAt = 0, transcriptTimer = null;
let transcriptStamp = 0;
const recAudioUrls = {};
// --- IndexedDB : l'audio reste sur l'appareil tant qu'il n'est pas sur le Drive ---
function audioDB() {
  return new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error("IndexedDB indisponible"));
    const q = indexedDB.open("op01-audio", 1);
    q.onupgradeneeded = () => { q.result.createObjectStore("blobs", { keyPath: "id" }); };
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  });
}
function audioPut(id, blob, mime) { return audioDB().then((db) => new Promise((res, rej) => { const tx = db.transaction("blobs", "readwrite"); tx.objectStore("blobs").put({ id, blob, mime, at: Date.now() }); tx.oncomplete = res; tx.onerror = () => rej(tx.error); })); }
function audioGet(id) { return audioDB().then((db) => new Promise((res, rej) => { const q = db.transaction("blobs").objectStore("blobs").get(id); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); })).catch(() => null); }
function audioDel(id) { return audioDB().then((db) => new Promise((res) => { const tx = db.transaction("blobs", "readwrite"); tx.objectStore("blobs").delete(id); tx.oncomplete = res; tx.onerror = res; })).catch(() => {}); }
function audioAll() { return audioDB().then((db) => new Promise((res, rej) => { const q = db.transaction("blobs").objectStore("blobs").getAll(); q.onsuccess = () => res(q.result || []); q.onerror = () => rej(q.error); })).catch(() => []); }
// Pendant l'enregistrement, chaque morceau (10 s) est écrit sur l'appareil : si iOS ferme l'app (écran
// verrouillé, mémoire), rien n'est perdu, et l'enregistrement interrompu est proposé au prochain lancement.
function audioPutPart(live, n, blob, meta) { return audioDB().then((db) => new Promise((res, rej) => { const tx = db.transaction("blobs", "readwrite"); tx.objectStore("blobs").put({ id: `${live}#${String(n).padStart(5, "0")}`, live, n, blob, meta, at: Date.now() }); tx.oncomplete = res; tx.onerror = () => rej(tx.error); })).catch(() => {}); }
async function audioDelParts(live) { const all = await audioAll(); await Promise.all(all.filter((x) => x.live === live).map((x) => audioDel(x.id))); }
async function recoverLiveRecordings() {
  const all = await audioAll(); const byLive = {};
  all.forEach((x) => { if (x.live && x.blob) (byLive[x.live] = byLive[x.live] || []).push(x); });
  const lives = Object.keys(byLive).filter((l) => !(rec.active && rec.liveId === l));
  for (const live of lives) {
    const parts = byLive[live].sort((a, b) => a.n - b.n), meta = parts[0].meta || {};
    const blob = new Blob(parts.map((x) => x.blob), { type: meta.mime || "audio/webm" });
    const sec = Math.round(((parts[parts.length - 1].at || Date.now()) - (meta.startedAt || parts[0].at)) / 1000);
    if (blob.size < 2000) { await audioDelParts(live); continue; }
    const r = { id: uid(), title: (meta.title || "").trim() || `${recKindLabel(meta.kind)} interrompue du ${fmtDate(new Date(meta.startedAt || Date.now()).toISOString().slice(0, 10))}`, kind: meta.kind || "reunion", missionId: meta.missionId || null, startedAt: new Date(meta.startedAt || parts[0].at).toISOString(), durationSec: Math.max(sec, parts.length * 10), mime: blob.type, size: blob.size, fileId: "", fileName: "", statut: "local", interrompu: true, createdAt: Date.now() };
    state.recordings = state.recordings || []; state.recordings.push(r);
    await audioPut(r.id, blob, blob.type); await audioDelParts(live);
    save(); toast(`Enregistrement interrompu récupéré : « ${r.title} » (${fmtDuration(r.durationSec)})`);
    uploadRecording(r.id);
  }
  if (lives.length && view.section === "reunions") render();
}
// --- Enregistreur ---
function recSupported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); }
function recMime() {
  const c = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/ogg;codecs=opus"];
  return c.find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) || "";
}
const recExt = (mime) => /mp4|aac|m4a/.test(mime) ? "m4a" : /ogg/.test(mime) ? "ogg" : "webm";
function recElapsed() { if (!rec.active) return 0; return Math.max(0, (Date.now() - rec.startedAt - rec.pausedTotal - (rec.paused ? Date.now() - rec.pauseAt : 0)) / 1000); }
async function startRecording(opts) {
  if (rec.active) return;
  if (!recSupported()) { toast("Enregistrement audio indisponible dans ce navigateur"); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { toast("Micro refusé : autorise-le dans les réglages du navigateur"); return; }
  const mime = recMime();
  let media;
  try { media = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 64000 }) : new MediaRecorder(stream); }
  catch (e) { try { media = new MediaRecorder(stream); } catch (e2) { toast("Enregistreur indisponible : " + (e2.message || e2)); stream.getTracks().forEach((t) => t.stop()); return; } }
  Object.assign(rec, { active: true, paused: false, media, stream, chunks: [], mime: media.mimeType || mime || "audio/webm", startedAt: Date.now(), pausedTotal: 0, pauseAt: 0, title: (opts && opts.title) || "", kind: (opts && opts.kind) || "reunion", missionId: (opts && opts.missionId) || "", liveId: uid(), n: 0 });
  const meta = { title: rec.title, kind: rec.kind, missionId: rec.missionId, startedAt: rec.startedAt, mime: rec.mime };
  media.ondataavailable = (e) => { if (e.data && e.data.size) { rec.chunks.push(e.data); audioPutPart(rec.liveId, rec.n++, e.data, meta); } };
  media.onstop = () => finishRecording();
  // Micro coupé par le système (écran verrouillé, appel entrant) : on clôt proprement avec ce qui est capté.
  try { stream.getAudioTracks().forEach((t) => { t.onended = () => { if (rec.active) { toast("Micro coupé par le système : enregistrement clôturé"); stopRecording(); } }; }); } catch (e) {}
  media.start(10000);   // un morceau toutes les 10 s : rien n'est perdu si l'onglet s'interrompt
  try { if (navigator.wakeLock) { rec.wake = await navigator.wakeLock.request("screen"); } } catch (e) { rec.wake = null; }
  rec.timer = setInterval(() => { const el = document.getElementById("recTimer"); if (el) el.textContent = fmtDuration(recElapsed()); }, 1000);
  render(); toast("Enregistrement en cours ●");
}
document.addEventListener("visibilitychange", () => {
  if (!rec.active || document.visibilityState !== "visible") return;
  try { if (navigator.wakeLock && !rec.wake) navigator.wakeLock.request("screen").then((w) => { rec.wake = w; }).catch(() => {}); } catch (e) {}
  const st = rec.media && rec.media.state;
  if (st === "inactive") { toast("L'enregistrement a été interrompu pendant la mise en veille : clôturé avec ce qui a été capté"); finishRecording(); }
});
function pauseRecording() { if (!rec.active || rec.paused) return; try { rec.media.pause(); } catch (e) {} rec.paused = true; rec.pauseAt = Date.now(); render(); }
function resumeRecording() { if (!rec.active || !rec.paused) return; try { rec.media.resume(); } catch (e) {} rec.pausedTotal += Date.now() - rec.pauseAt; rec.paused = false; render(); }
function stopRecording() { if (!rec.active) return; if (rec.paused) { rec.pausedTotal += Date.now() - rec.pauseAt; rec.paused = false; } try { rec.media.stop(); } catch (e) { finishRecording(); } }
async function finishRecording() {
  if (!rec.active) return;
  const durationSec = Math.round(recElapsed());
  clearInterval(rec.timer); rec.timer = null;
  try { rec.stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
  try { if (rec.wake) rec.wake.release(); } catch (e) {} rec.wake = null;
  const blob = new Blob(rec.chunks, { type: rec.mime });
  const title = rec.title.trim() || `${recKindLabel(rec.kind)} du ${fmtDate(todayISO())}`;
  const r = { id: uid(), title, kind: rec.kind, missionId: rec.missionId || null, startedAt: new Date(rec.startedAt).toISOString(), durationSec, mime: rec.mime, size: blob.size, fileId: "", fileName: "", statut: "local", createdAt: Date.now() };
  const live = rec.liveId; rec.active = false; rec.chunks = [];
  if (!blob.size) { toast("Enregistrement vide"); audioDelParts(live); render(); return; }
  state.recordings = state.recordings || []; state.recordings.push(r);
  try { await audioPut(r.id, blob, rec.mime); await audioDelParts(live); } catch (e) { reportError(e, "stockage local de l'audio"); }
  save(); render();
  toast(`Enregistré · ${fmtDuration(durationSec)} · envoi vers le Drive…`);
  uploadRecording(r.id);
}
// --- Envoi sur le Drive, reprise possible tant que l'audio est sur l'appareil ---
async function uploadRecording(id) {
  const r = (state.recordings || []).find((x) => x.id === id); if (!r || r.fileId || rec.uploading[id]) return;
  if (!(window.DriveSync && DriveSync.isConnected())) { toast("Hors connexion Drive : l'audio reste sur l'appareil, renvoi possible plus tard"); return; }
  const local = await audioGet(id); if (!local || !local.blob) { r.statut = "perdu"; save(); render(); return; }
  rec.uploading[id] = 0; render();
  try {
    const name = `${(r.startedAt || "").slice(0, 10)} – ${r.title.replace(/[\\\/:*?"<>|]+/g, " ").trim().slice(0, 80)}.${recExt(r.mime)}`;
    const res = await DriveSync.uploadBlobToFolder(name, local.blob, r.mime || "audio/webm", REC_FOLDER, (p) => { rec.uploading[id] = p; const el = document.querySelector(`[data-rec-progress="${id}"]`); if (el) el.textContent = `envoi ${Math.round(p * 100)} %`; });
    if (!res || !res.id) throw new Error("identifiant Drive absent");
    r.fileId = res.id; r.fileName = name; r.statut = "envoye"; r.sentAt = Date.now();
    if (res.folderId) state.recFolderId = res.folderId;
    delete rec.uploading[id]; save(); audioDel(id);
    toast("Audio sur le Drive ✓ · transcription à venir sur le Mac mini"); scheduleTranscriptPoll();
  } catch (e) { delete rec.uploading[id]; reportError(e, "envoi de l'enregistrement"); toast("Envoi impossible : " + ((e && e.message) || e) + " · l'audio reste sur l'appareil"); }
  render();
}
// --- Transcriptions (Mac mini) ---
const lexiqueDeep = (v, entries) => typeof v === "string" ? applyLexique(v, entries) : Array.isArray(v) ? v.map((x) => lexiqueDeep(x, entries)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, lexiqueDeep(x, entries)])) : v;
const lexiqueCache = {};
function transcriptOf(id) {
  const t = transcriptStore[id]; if (!t) return null;
  const entries = lexiqueEntries(), key = entries.map((e) => e.faux + ">" + e.juste).join("|") + "#" + (t.recuLe || t.genereeLe || "");
  const c = lexiqueCache[id]; if (c && c.key === key && c.src === t) return c.val;
  const val = entries.length ? lexiqueDeep(t, entries) : t;
  lexiqueCache[id] = { key, src: t, val };
  return val;
}
// Ajoute une correction et la répercute sur ce qui a déjà été écrit à partir des transcriptions.
function addLexique(faux, juste) {
  faux = String(faux || "").trim(); juste = String(juste || "").trim();
  if (!faux || !juste || faux === juste) return null;
  state.lexique = state.lexique || [];
  let e = state.lexique.find((x) => x.faux.toLowerCase() === faux.toLowerCase());
  if (e) e.juste = juste; else { e = { id: uid(), faux, juste, createdAt: Date.now() }; state.lexique.push(e); }
  const one = [e]; let n = 0; const missions = new Set();
  (state.journalEntries || []).forEach((j) => { const t = applyLexique(j.text, one); if (t !== j.text) { j.text = t; n++; missions.add(j.missionId); } });
  state.tasks.forEach((t) => { if (t.origin !== "reunion") return; ["title", "notes"].forEach((k) => { const v = applyLexique(t[k], one); if (v !== t[k]) { t[k] = v; n++; } }); });
  (state.recordings || []).forEach((r) => { const v = applyLexique(r.title, one); if (v !== r.title) { r.title = v; n++; } });
  missions.forEach((mid) => scheduleJournalWrite(mid));
  save();
  return { entry: e, corrected: n };
}
// Premier lancement avec le lexique intégré : les textes déjà écrits (journal, tâches) sont corrigés une fois.
function seedLexique() {
  let done = false; try { done = localStorage.getItem("op01_lexSeeded") === "1"; } catch (e) {}
  if (done) return;
  const entries = DEFAULT_LEXIQUE.map(([faux, juste]) => ({ faux, juste })); let n = 0; const missions = new Set();
  (state.journalEntries || []).forEach((j) => { const t = applyLexique(j.text, entries); if (t !== j.text) { j.text = t; n++; missions.add(j.missionId); } });
  state.tasks.forEach((t) => { if (t.origin !== "reunion") return; ["title", "notes"].forEach((k) => { const v = applyLexique(t[k], entries); if (v !== t[k]) { t[k] = v; n++; } }); });
  try { localStorage.setItem("op01_lexSeeded", "1"); } catch (e) {}
  if (n) { missions.forEach((mid) => scheduleJournalWrite(mid)); storeState(); }
}
// Document joint au journal (v158) : le fichier devient un document de l'app (lisible, à voix haute),
// et le journal garde une entrée « Document joint » qui l'ouvre d'un clic ; le .md du journal porte le lien.
async function attachJournalDoc(m, name, text) {
  if (!(window.DriveSync && DriveSync.uploadDoc && DriveSync.isConnected())) { toast("Connecte le Drive pour joindre un document"); return; }
  toast("Envoi du document…");
  try {
    const id = await DriveSync.uploadDoc(name, text);
    readerLib.docs.push({ id, name, size: text.length }); readerLib.texts[id] = text; readerOrder().push(id);
    const title = ((/^#\s+(.+)$/m.exec(text) || [])[1] || name.replace(/\.(md|txt|markdown)$/i, "")).trim();
    journalLog(m.id, "document", `Document joint : « ${title} » (${name})`, { kind: "doc", id, url: `https://drive.google.com/file/d/${id}/view` }, { manual: true });
    save(); render(); toast("Document joint au journal ✓");
  } catch (e) { reportError(e, "document joint au journal"); toast("Envoi impossible : " + ((e && e.message) || e)); }
}
function openJournalDoc(id) { state.readerCurrent = id; reader.kind = "md"; saveReader(); go("reader"); ensureDocText(id); }
function openLexiqueDialog(faux) {
  const rows = lexiqueEntries().map((e) => `<div class="inline" style="gap:8px;padding:4px 0;border-bottom:1px solid var(--line)"><span class="muted" style="text-decoration:line-through">${esc(e.faux)}</span><span>→</span><strong class="grow">${esc(e.juste)}</strong>${e.builtin ? '<span class="muted" style="font-size:12px">intégré</span>' : `<button class="btn ghost small" data-lx-del="${esc(e.faux)}">✕</button>`}</div>`).join("");
  showModal(`<div class="modal-head"><strong class="grow">Lexique des transcriptions</strong><button class="btn ghost small" data-modal-close>✕</button></div>
    <div class="muted" style="font-size:13px;line-height:1.45;margin-bottom:10px">Un nom mal entendu par Whisper ? Indique la bonne orthographe : elle est appliquée tout de suite à toutes les transcriptions, résumés, entrées de journal et tâches, et le Mac mini s'en servira pour les prochaines réunions.</div>
    <div class="inline" style="gap:8px;flex-wrap:wrap"><label class="field grow"><span>Mal transcrit</span><input data-lx-faux value="${esc(faux || "")}" placeholder="ex. Drotech"/></label><label class="field grow"><span>Orthographe correcte</span><input data-lx-juste placeholder="ex. Drotek"/></label></div>
    <div class="inline" style="justify-content:flex-end;margin-top:8px"><button class="btn" data-lx-add>Corriger partout</button></div>
    ${rows ? `<div class="section-h">Corrections connues</div>${rows}` : ""}`);
  document.querySelector("[data-modal-close]").onclick = closeModal;
  const fi = document.querySelector("[data-lx-faux]"), ju = document.querySelector("[data-lx-juste]"); (faux ? ju : fi).focus();
  const add = () => { const r = addLexique(fi.value, ju.value); if (!r) { toast("Indique le terme et sa correction"); return; } closeModal(); render(); toast(`« ${r.entry.faux} » → « ${r.entry.juste} »${r.corrected ? ` · ${r.corrected} texte${r.corrected > 1 ? "s" : ""} corrigé${r.corrected > 1 ? "s" : ""}` : ""} ✓`); };
  document.querySelector("[data-lx-add]").onclick = add; ju.onkeydown = (ev) => { if (ev.key === "Enter") add(); };
  document.querySelectorAll("[data-lx-del]").forEach((b) => b.onclick = () => { state.lexique = (state.lexique || []).filter((e) => e.faux !== b.dataset.lxDel); save(); closeModal(); openLexiqueDialog(); });
}
const transcriptPending = () => (state.recordings || []).filter((r) => r.statut === "envoye" && !transcriptOf(r.id));
async function loadTranscriptions(force) {
  if (!(window.DriveSync && DriveSync.readTranscriptions && DriveSync.isConnected())) return;
  if (!force && Date.now() - transcriptLoadedAt < 30000) return;
  transcriptLoadedAt = Date.now();
  let fresh = false;
  try { const d = await DriveSync.readTranscriptions(); if (d && d.transcriptions) { fresh = JSON.stringify(Object.keys(d.transcriptions)) !== JSON.stringify(Object.keys(transcriptStore)) || (d.updatedAt || 0) !== transcriptStamp; transcriptStamp = d.updatedAt || 0; transcriptStore = d.transcriptions; } } catch (e) {}
  let changed = false;
  // Fichiers déposés directement dans le dossier Drive (Dictaphone, app Drive) : le Mac mini les transcrit
  // sous l'id « drive:<fileId> » ; l'app crée alors la fiche, sans projet tant que Grégory n'en choisit pas.
  Object.keys(transcriptStore).forEach((tid) => {
    const t = transcriptStore[tid]; if (!t || !(t.fileId || tid.indexOf("drive:") === 0)) return;
    const fileId = t.fileId || tid.slice(6);
    if ((state.recordings || []).some((r) => r.id === tid || r.fileId === fileId)) return;
    state.recordings = state.recordings || [];
    state.recordings.push({ id: tid, title: recTitleFromTranscript(t) || REC_DEFAULT_TITLE, kind: t.kind === "note" ? "note" : "reunion", missionId: null, startedAt: t.enregistreLe || t.genereeLe || new Date().toISOString(), durationSec: Number(t.dureeSec) || 0, mime: t.mime || "", size: Number(t.taille) || 0, fileId, fileName: t.nom || "", statut: "pret", source: "drive", createdAt: Date.now() });
    changed = true;
  });
  (state.recordings || []).forEach((r) => {
    const t = transcriptOf(r.id); if (!t) return;
    if (r.statut !== "pret") { r.statut = "pret"; changed = true; }
    if ((!r.title || r.title === REC_DEFAULT_TITLE) && recTitleFromTranscript(t)) { r.title = recTitleFromTranscript(t); r.journalVersion = 0; changed = true; }   // v156 : titre tiré du résumé
    if (r.missionId && findMission(r.missionId) && (!r.journaled || r.journalVersion !== 2)) { journalRecording(r); changed = true; }   // v154 : compte rendu complet (les entrées tronquées sont réécrites)
  });
  if (changed) { save(); if (view.section === "reunions") render(); toast("Transcription reçue ✓"); }
  else if (fresh && view.section === "reunions") render();   // fichier relu avec du nouveau : rafraîchir l'écran (fiche ouverte avant la lecture)
}
// ---- Compte rendu dans le journal de bord du projet ----
// Texte complet (résumé, décisions, actions, questions), une seule entrée par enregistrement ;
// changer le projet déplace l'entrée dans l'autre journal.
// Titre d'un enregistrement dont la transcription n'en donne pas : l'objet du résumé
// (« **Objet** : weekly Icarus du 28/10/2026 » → « Weekly Icarus du 28/10/2026 »).
const REC_DEFAULT_TITLE = "Enregistrement";
function recTitleFromTranscript(t) {
  if (!t) return "";
  const direct = String(t.titre || t.nom || "").replace(/\.[a-z0-9]{2,4}$/i, "").trim(); if (direct) return direct;
  const m = /\*{0,2}Objet\s*\*{0,2}\s*:\s*\*{0,2}\s*([^\n]+)/i.exec(String(t.resume || ""));
  if (!m) return "";
  let o = m[1].replace(/\*+/g, "").split(/\.\s+/)[0].replace(/[.\s]+$/, "").trim(); if (!o) return "";   // première phrase seulement
  if (o.length > 80) o = o.slice(0, 77).replace(/\s+\S*$/, "") + "…";
  return o.charAt(0).toUpperCase() + o.slice(1);
}
function recordingJournalText(r, t) {
  const lines = [`${recKindLabel(r.kind)} « ${r.title} » (${fmtDuration(r.durationSec || t.dureeSec || 0)}) — compte rendu`];
  const resume = String(t.resume || "").trim(); if (resume) lines.push(resume);
  const li = (v) => "- " + (typeof v === "string" ? v : v.texte || v.titre || "");
  const dec = Array.isArray(t.decisions) ? t.decisions.filter(Boolean) : [], act = Array.isArray(t.actions) ? t.actions.filter(Boolean) : [], q = Array.isArray(t.questions) ? t.questions.filter(Boolean) : [];
  if (dec.length) lines.push("", "**Décisions**", ...dec.map(li));
  if (act.length) lines.push("", "**Actions**", ...act.map((a) => { const o = typeof a === "string" ? { titre: a } : a; const who = [o.responsable, o.echeance ? fmtDate(o.echeance) : ""].filter(Boolean).join(", "); return `- ${o.titre || o.texte || ""}${who ? ` (${who})` : ""}`; }));
  if (q.length) lines.push("", "**Questions ouvertes**", ...q.map(li));
  return lines.join("\n");
}
function journalRecording(r) {
  const t = transcriptOf(r.id); if (!t) return null;
  const ref = { kind: "recording", id: r.id };
  state.journalEntries = state.journalEntries || [];
  // l'entrée existante (même enregistrement), où qu'elle soit
  const olds = state.journalEntries.filter((e) => e.ref && e.ref.kind === "recording" && e.ref.id === r.id);
  olds.filter((e) => e.missionId !== r.missionId).forEach((e) => { state.journalEntries.splice(state.journalEntries.indexOf(e), 1); scheduleJournalWrite(e.missionId); });
  if (!r.missionId || !findMission(r.missionId)) { r.journaled = false; return null; }
  const text = recordingJournalText(r, t);
  let e = olds.find((x) => x.missionId === r.missionId);
  if (e) { if (e.text !== text) { e.text = text; scheduleJournalWrite(r.missionId); } }
  else e = journalLog(r.missionId, "reunion", text, ref, { at: r.startedAt || undefined });
  r.journaled = true; r.journalVersion = 2;
  return e;
}
function setRecordingMission(r, mid) {
  const before = r.missionId || "";
  r.missionId = mid || null;
  const e = journalRecording(r);
  save(); render();
  if (e) toast(`Compte rendu consigné dans le journal de « ${findMission(r.missionId).title} » ✓`);
  else if (before && !mid) toast("Enregistrement détaché du projet");
}
function scheduleTranscriptPoll() {
  if (transcriptTimer) return;
  transcriptTimer = setInterval(() => { if (!transcriptPending().length) { clearInterval(transcriptTimer); transcriptTimer = null; return; } if (document.visibilityState !== "hidden") loadTranscriptions(true); }, 60000);
}
// --- Écran ---
function recStatusHtml(r) {
  if (rec.uploading[r.id] != null) return `<span class="rec-status attente" data-rec-progress="${r.id}">envoi ${Math.round(rec.uploading[r.id] * 100)} %</span>`;
  if (r.statut === "local") return `<span class="rec-status local">sur cet appareil, pas encore sur le Drive</span>`;
  if (r.statut === "perdu") return `<span class="rec-status local">audio introuvable sur cet appareil</span>`;
  if (r.statut === "pret" || transcriptOf(r.id)) return `<span class="rec-status pret">✓ transcrit et résumé</span>`;
  return `<span class="rec-status attente">⏳ transcription en attente (Mac mini)</span>`;
}
function renderReunions() {
  if (view.detailId) return renderRecordingDetail(view.detailId);
  loadTranscriptions(false); if (transcriptPending().length) scheduleTranscriptPoll();
  if (!rec.recoveryChecked) { rec.recoveryChecked = true; recoverLiveRecordings(); }
  const missions = sortedMissions().filter((m) => (m.statusCode || "") !== "terminee");
  const missionOpts = `<option value="">Sans projet</option>` + missions.map((m) => `<option value="${m.id}" ${rec.missionId === m.id ? "selected" : ""}>${esc(m.title || "Sans titre")}</option>`).join("");
  const kinds = REC_KINDS.map(([k, ic, lbl]) => `<button class="chip ${rec.kind === k ? "active" : ""}" data-rec-kind="${k}" ${rec.active ? "disabled" : ""}>${ic} ${lbl}</button>`).join("");
  const ios = /iPhone|iPad/.test(navigator.userAgent || "");
  const recorder = rec.active
    ? `<div class="card rec-card"><div class="inline" style="gap:14px;flex-wrap:wrap"><button class="rec-btn stop" data-rec-stop title="Terminer">■</button>
        <div class="grow"><div><span class="rec-live ${rec.paused ? "paused" : ""}"></span><span class="rec-timer" id="recTimer">${fmtDuration(recElapsed())}</span></div>
        <div class="muted" style="font-size:13px">${esc(rec.title || recKindLabel(rec.kind))}${rec.missionId && findMission(rec.missionId) ? " · " + esc(findMission(rec.missionId).title) : ""} · ${rec.paused ? "en pause" : "enregistrement"}</div></div>
        <button class="btn secondary" ${rec.paused ? "data-rec-resume" : "data-rec-pause"}>${rec.paused ? "▶ Reprendre" : "⏸ Pause"}</button></div>
        <div class="muted" style="font-size:12px;margin-top:8px">Garde l'app au premier plan${ios ? " ; l'app maintient l'écran allumé" : ""}. Si le système coupe le micro (écran verrouillé, appel), l'enregistrement est clôturé avec ce qui a été capté, rien n'est perdu${rec.wake ? "" : " · verrou d'écran non obtenu : désactive le verrouillage automatique le temps de la réunion"}.</div></div>`
    : `<div class="card rec-card"><div class="section-h" style="margin-top:0">Nouvel enregistrement</div>
        <div class="chip-row" style="margin-bottom:8px">${kinds}</div>
        <div class="inline" style="gap:8px;flex-wrap:wrap"><input class="grow" data-rec-title placeholder="Titre (ex. Point hebdo Icarus, Note après l'appel DRARI)" value="${esc(rec.title)}" style="min-width:200px"/>
          <select data-rec-mission style="width:auto">${missionOpts}</select></div>
        <div class="inline" style="gap:14px;margin-top:12px;flex-wrap:wrap"><button class="rec-btn" data-rec-start title="Enregistrer" ${recSupported() ? "" : "disabled"}>●</button>
          <div class="muted" style="font-size:13px">${recSupported() ? "Appuie pour enregistrer. L'audio est gardé sur l'appareil, envoyé sur le Drive à la fin, puis transcrit et résumé par le Mac mini (quelques minutes)." : "Enregistrement indisponible dans ce navigateur."}</div></div></div>`;
  const list = [...(state.recordings || [])].sort((a, b) => String(b.startedAt || "").localeCompare(String(a.startedAt || "")));
  let html = "", day = null;
  list.forEach((r) => {
    const d = (r.startedAt || "").slice(0, 10);
    if (d !== day) { day = d; html += `<div class="jn-day">${esc(journalLongDay(d))}</div>`; }
    const m = r.missionId ? findMission(r.missionId) : null, t = transcriptOf(r.id);
    html += `<div class="row rec-row" data-open-rec="${r.id}"><span class="ic">${recKindIcon(r.kind)}</span><div class="grow"><div class="r-title">${esc(r.title)}</div>
      <div class="r-sub">${esc((r.startedAt || "").slice(11, 16))} · ${fmtDuration(r.durationSec || 0)}${m ? " · 📓 " + esc(m.title) : ` · <select class="rec-pick" data-rec-mission-of="${r.id}" title="Rattacher à un projet"><option value="">Sans projet · choisir…</option>${sortedMissions().filter((x) => (x.statusCode || "") !== "terminee").map((x) => `<option value="${x.id}">${esc(x.title || "Sans titre")}</option>`).join("")}</select>`} · ${recStatusHtml(r)}</div>
      ${t && t.resume ? `<div class="mail-snippet">${esc(String(t.resume).slice(0, 160))}</div>` : ""}</div><span class="muted">›</span></div>`;
  });
  const ios2 = /iPhone|iPad/.test(navigator.userAgent || "");
  const dictaphone = `<details class="card rec-card" ${ios2 && !rec.active ? "open" : ""}><summary style="cursor:pointer;font-weight:600">📱 Enregistrer écran éteint ou en faisant autre chose (iPhone)</summary>
      <div class="muted" style="font-size:13px;margin-top:8px;line-height:1.5">Sur iPhone, seule une app native peut enregistrer en arrière-plan : l'app web est suspendue dès qu'elle quitte l'écran. Utilise <strong>Dictaphone</strong> : il enregistre écran éteint, sans limite, et ses mémos arrivent d'eux-mêmes sur le Mac mini par iCloud, qui les transcrit et les résume ; la réunion apparaît ici (choisis alors son projet dans la fiche pour la consigner au journal). Sans iCloud : à la fin, <strong>Partager → Drive → dossier « ${esc(REC_FOLDER)} »</strong>. Un titre contenant « perso » n'est pas transcrit.${state.recFolderId ? ` <a href="https://drive.google.com/drive/folders/${esc(state.recFolderId)}" target="_blank" rel="noopener">Ouvrir le dossier</a>` : ""}</div></details>`;
  return `<div class="page-title inline" style="gap:10px"><span class="grow">Réunions et notes vocales</span><button class="btn ghost small" data-lexique title="Noms propres à respecter dans les transcriptions">✏️ Lexique</button></div>${recorder}${dictaphone}
    <div class="section-h">Enregistrements <span class="muted">(${list.length})</span></div>
    <div class="list">${html || '<div class="center-empty">Aucun enregistrement.<br><span style="font-size:13px">Une réunion ou une note vocale : transcription, résumé, décisions et actions arrivent du Mac mini.</span></div>'}</div>`;
}
function renderRecordingDetail(id) {
  const r = (state.recordings || []).find((x) => x.id === id); if (!r) return renderReunions();
  const t = transcriptOf(r.id), m = r.missionId ? findMission(r.missionId) : null;
  const missionOpts = `<option value="">Sans projet</option>` + sortedMissions().map((x) => `<option value="${x.id}" ${r.missionId === x.id ? "selected" : ""}>${esc(x.title || "Sans titre")}</option>`).join("");
  const actions = t && Array.isArray(t.actions) ? t.actions : [], decisions = t && Array.isArray(t.decisions) ? t.decisions : [], questions = t && Array.isArray(t.questions) ? t.questions : [];
  const made = r.tasksMade || {};
  const audio = recAudioUrls[r.id] ? `<audio controls src="${recAudioUrls[r.id]}" style="width:100%;margin-top:8px"></audio>`
    : r.source === "drive" ? `<a class="btn secondary small" href="https://drive.google.com/file/d/${esc(r.fileId)}/view" target="_blank" rel="noopener">▶ Écouter sur le Drive</a> <span class="muted" style="font-size:12px">(fichier déposé depuis Dictaphone : lecture dans Drive)</span>`
    : `<button class="btn secondary small" data-rec-play="${r.id}" ${r.fileId || r.statut === "local" ? "" : "disabled"}>▶ Écouter</button>`;
  const body = t
    ? `<div class="card" style="margin-top:12px"><div class="section-h" style="margin-top:0">Résumé <span class="muted">(${esc(t.modele || "Mac mini")})</span></div><div class="md-doc" style="padding:0;background:transparent">${mdToHtml(String(t.resume || "_Pas de résumé._"))}</div>
        ${decisions.length ? `<div class="section-h">Décisions</div><ul>${decisions.map((d) => `<li>${esc(typeof d === "string" ? d : d.texte || "")}</li>`).join("")}</ul>` : ""}
        ${actions.length ? `<div class="section-h">Actions <span class="muted">(${actions.length})</span></div><div class="rec-actions">${actions.map((a, i) => { const o = typeof a === "string" ? { titre: a } : a; return `<div class="row"><span class="ic">${made[i] ? "✅" : "☐"}</span><div class="grow"><div class="r-title">${esc(o.titre || o.texte || "")}</div><div class="r-sub">${[o.responsable ? "Qui : " + esc(o.responsable) : "", o.echeance ? "Échéance : " + esc(fmtDate(String(o.echeance).slice(0, 10))) : ""].filter(Boolean).join(" · ")}</div></div>${made[i] ? "" : `<button class="btn ghost small" data-rec-task="${r.id}" data-i="${i}">+ Tâche</button>`}</div>`; }).join("")}</div>
          ${actions.some((a, i) => !made[i]) ? `<div class="inline" style="justify-content:flex-end;margin-top:8px"><button class="btn secondary small" data-rec-tasks="${r.id}">Créer toutes les tâches${m ? " dans « " + esc(m.title) + " »" : ""}</button></div>` : ""}` : ""}
        ${questions.length ? `<div class="section-h">Questions ouvertes</div><ul>${questions.map((q) => `<li>${esc(typeof q === "string" ? q : q.texte || "")}</li>`).join("")}</ul>` : ""}</div>
      <details class="card" style="margin-top:12px"><summary style="cursor:pointer;font-weight:600">Transcription complète${t.dureeSec ? ` <span class="muted">· ${fmtDuration(t.dureeSec)}</span>` : ""}</summary><div class="rec-transcript" style="margin-top:8px">${esc(t.texte || "")}</div></details>`
    : `<div class="card" style="margin-top:12px">${r.statut === "local" ? `<div>L'audio est sur cet appareil mais pas encore sur le Drive.</div><button class="btn small" data-rec-resend="${r.id}" style="margin-top:8px">↻ Renvoyer sur le Drive</button>` : r.statut === "perdu" ? "Audio introuvable sur cet appareil : l'enregistrement n'a pas pu être envoyé." : `⏳ Transcription et résumé en préparation sur le Mac mini. L'app vérifie toutes les minutes ; compte quelques minutes après la fin de l'enregistrement.`}</div>`;
  return `<button class="back" data-back>‹ Réunions</button>
    <div class="toolbar"><input class="grow" data-bind="recordings|${r.id}|title" value="${esc(r.title)}" style="font-size:21px;font-weight:700"/></div>
    <div class="card rec-project ${m ? "" : "todo"}"><div class="inline" style="gap:10px;flex-wrap:wrap"><span style="font-size:20px">📓</span><div class="grow" style="min-width:200px"><div style="font-weight:600">${m ? `Projet : ${esc(m.title)}` : "À quel projet rattacher cet enregistrement ?"}</div><div class="muted" style="font-size:12px">${m ? (r.journaled ? "Le compte rendu est dans le journal de bord du projet." : t ? "Le compte rendu sera consigné dans son journal de bord." : "Le compte rendu ira dans son journal de bord dès qu'il sera prêt.") : "Le compte rendu sera consigné dans le journal de bord du projet choisi."}</div></div>
      <select data-rec-mission-of="${r.id}" style="width:auto">${missionOpts}</select>${m && r.journaled ? `<button class="btn ghost small" data-rec-open-journal="${m.id}">Ouvrir le journal ›</button>` : ""}</div></div>
    <div class="card"><div class="inline" style="flex-wrap:wrap;gap:8px"><span style="font-size:22px">${recKindIcon(r.kind)}</span><div class="grow"><div>${esc(recKindLabel(r.kind))} · ${esc(fmtDateTimeISO(r.startedAt || ""))} · ${fmtDuration(r.durationSec || 0)}${r.size ? " · " + esc(fmtSize(r.size)) : ""}</div><div>${recStatusHtml(r)}</div></div>
      ${r.fileId ? `<a class="btn ghost small" href="https://drive.google.com/file/d/${esc(r.fileId)}/view" target="_blank" rel="noopener">↗ Drive</a>` : ""}
      ${m && t && !r.journaled ? `<button class="btn ghost small" data-rec-journal="${r.id}">📓 Consigner</button>` : ""}
      ${t ? `<button class="btn ghost small" data-lexique title="Un nom mal transcrit ? Corrige-le partout">✏️ Corriger un nom</button>` : ""}
      <button class="btn ghost small" data-rec-del="${r.id}" style="color:#d23c3c">Supprimer</button></div>${audio}</div>
    ${body}`;
}
function wireReunions(c) {
  c.querySelectorAll("[data-lexique]").forEach((b) => b.onclick = () => { const sel = String(window.getSelection && window.getSelection() || "").trim(); openLexiqueDialog(sel.length && sel.length <= 40 ? sel : ""); });
  c.querySelectorAll("[data-rec-kind]").forEach((b) => b.onclick = () => { rec.kind = b.dataset.recKind; const ti = c.querySelector("[data-rec-title]"); if (ti) rec.title = ti.value; render(); });
  const ti = c.querySelector("[data-rec-title]"); if (ti) ti.oninput = () => { rec.title = ti.value; };
  const ms = c.querySelector("[data-rec-mission]"); if (ms) ms.onchange = () => { rec.missionId = ms.value; };
  const st = c.querySelector("[data-rec-start]"); if (st) st.onclick = () => startRecording({ title: ti ? ti.value : "", kind: rec.kind, missionId: ms ? ms.value : "" });
  const ps = c.querySelector("[data-rec-pause]"); if (ps) ps.onclick = pauseRecording;
  const rs = c.querySelector("[data-rec-resume]"); if (rs) rs.onclick = resumeRecording;
  const sp = c.querySelector("[data-rec-stop]"); if (sp) sp.onclick = () => { if (confirm("Terminer l'enregistrement ?")) stopRecording(); };
  c.querySelectorAll("[data-open-rec]").forEach((el) => el.onclick = (ev) => { if (ev.target.closest("select, button, a")) return; openDetail("reunions", el.dataset.openRec); });
  c.querySelectorAll("[data-rec-resend]").forEach((b) => b.onclick = () => uploadRecording(b.dataset.recResend));
  c.querySelectorAll("[data-rec-play]").forEach((b) => b.onclick = async () => {
    const id = b.dataset.recPlay, r = (state.recordings || []).find((x) => x.id === id); if (!r) return;
    b.disabled = true; b.textContent = "Chargement…";
    try { let blob = null; const local = await audioGet(id); if (local && local.blob) blob = local.blob; else if (r.fileId) blob = await DriveSync.readBlob(r.fileId); if (!blob) throw new Error("audio indisponible"); recAudioUrls[id] = URL.createObjectURL(blob); render(); }
    catch (e) { toast("Lecture impossible : " + ((e && e.message) || e)); render(); }
  });
  c.querySelectorAll("[data-rec-task]").forEach((b) => b.onclick = () => createTasksFromRecording(b.dataset.recTask, [Number(b.dataset.i)]));
  c.querySelectorAll("[data-rec-tasks]").forEach((b) => b.onclick = () => createTasksFromRecording(b.dataset.recTasks, null));
  c.querySelectorAll("[data-rec-journal]").forEach((b) => b.onclick = () => { const r = (state.recordings || []).find((x) => x.id === b.dataset.recJournal); if (!r || !r.missionId) return; if (journalRecording(r)) { save(); render(); toast("Compte rendu consigné dans le journal ✓"); } });
  c.querySelectorAll("[data-rec-mission-of]").forEach((sel) => sel.onchange = () => { const r = (state.recordings || []).find((x) => x.id === sel.dataset.recMissionOf); if (r) setRecordingMission(r, sel.value); });
  c.querySelectorAll("[data-rec-open-journal]").forEach((b) => b.onclick = () => { projectTab = "journal"; projectTabFor = b.dataset.recOpenJournal; openDetail("missions", b.dataset.recOpenJournal); });
  c.querySelectorAll("[data-rec-del]").forEach((b) => b.onclick = async () => { const id = b.dataset.recDel, r = (state.recordings || []).find((x) => x.id === id); if (!r) return; if (!confirm(`Supprimer « ${r.title} » ? L'audio sur le Drive est mis à la corbeille.`)) return; if (r.fileId) { try { await DriveSync.deleteDoc(r.fileId); } catch (e) {} } audioDel(id); state.recordings = state.recordings.filter((x) => x.id !== id); save(); view.detailId = null; render(); });
}
function createTasksFromRecording(id, idx) {
  const r = (state.recordings || []).find((x) => x.id === id), t = r && transcriptOf(r.id); if (!r || !t) return;
  const actions = Array.isArray(t.actions) ? t.actions : []; r.tasksMade = r.tasksMade || {}; let n = 0;
  actions.forEach((a, i) => {
    if ((idx && idx.indexOf(i) < 0) || r.tasksMade[i]) return;
    const o = typeof a === "string" ? { titre: a } : a;
    const task = { id: uid(), title: String(o.titre || o.texte || "").slice(0, 200), status: "aFaire", missionId: r.missionId || null, section: "", assignee: o.responsable || "", progress: 0, origin: "reunion", dueDate: o.echeance ? String(o.echeance).slice(0, 10) : "", notes: `Issue de « ${r.title} » (${recKindLabel(r.kind)} du ${fmtDate((r.startedAt || "").slice(0, 10))})`, createdAt: Date.now(), priority: "moyenne", labels: [], recordingId: r.id };
    state.tasks.push(task); r.tasksMade[i] = task.id; n++;
    if (r.missionId) journalLog(r.missionId, "tache", `Tâche créée depuis la réunion « ${r.title} » : « ${task.title} »`, { kind: "task", id: task.id });
  });
  if (n) { ensureTaskKeys(); save(); render(); toast(`${n} tâche${n > 1 ? "s" : ""} créée${n > 1 ? "s" : ""} ✓`); }
}

// ============================ Documents livrés par le Mac mini ============================
// Un traitement autonome du Mac mini (notes de lecture du New York Times, comptes rendus…) poste son
// résultat au relais (action « document ») ; le relais l'écrit dans operations01-livraisons.json. L'app en
// fait un document du lecteur (fichier à elle, lisible à voix haute), prévient par la cloche, et coche la
// tâche désignée (ex. « New York Times du 27/10/2026 » du projet Veille).
let livraisonStore = {}, livraisonLoadedAt = 0;
async function loadLivraisons(force) {
  if (!(window.DriveSync && DriveSync.readLivraisons && DriveSync.isConnected())) return;
  if (!force && Date.now() - livraisonLoadedAt < 10 * 60000) return;
  livraisonLoadedAt = Date.now();
  let d = null; try { d = await DriveSync.readLivraisons(); } catch (e) {}
  if (!d || !d.documents) return;
  livraisonStore = d.documents;
  state.livraisonsVues = state.livraisonsVues || {};
  const keys = Object.keys(livraisonStore).filter((k) => !state.livraisonsVues[k]).sort();
  const fresh = [];
  for (const k of keys) {
    const doc = livraisonStore[k]; if (!doc || !doc.texte) continue;
    try {
      const name = String(doc.nom || (k + ".md")).replace(/[\\\/:*?"<>|]+/g, " ").trim();
      const id = await DriveSync.uploadDoc(name, doc.texte);
      readerLib.docs.push({ id, name, size: doc.texte.length }); readerLib.texts[id] = doc.texte; saveCache();
      readerOrder().unshift(id); state.readerCurrent = id;
      state.livraisonsVues[k] = { docId: id, at: Date.now() };
      const n = { kind: "livraison", key: "livraison:" + k, title: doc.titre || "Document livré", body: doc.message || name, section: "reader", docId: id };
      if (pushNotif(n)) fresh.push(n);
      if (doc.tache) { const t = state.tasks.find((x) => !taskDone(x) && String(x.title || "").indexOf(doc.tache) === 0); if (t) setTaskField(t, "status", "termine"); }
    } catch (e) { reportError(e, "import d'un document livré"); }
  }
  if (fresh.length) { save(); renderNotifBell(); notifySystem(fresh); if (view.section === "reader") render(); toast(fresh[0].title); }
}

(function wireVoiceFab() {
  const b = document.getElementById("voiceFab"); if (!b) return;
  b.innerHTML = icon("mic"); b.onclick = () => openVoice();
})();
