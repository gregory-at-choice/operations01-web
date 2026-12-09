// Stockage des données sur l'appareil (v176).
//
// Jusqu'à la v175, l'état de l'app et sa « base » de synchronisation (la copie de ce qui est sur le Drive)
// étaient rangés dans localStorage. Safari le limite à 5 Mo par site et compte deux octets par caractère dès
// qu'un texte contient un « € » ou un « → » : les deux copies (≈ 2,5 Mo chacune) ne tenaient plus ensemble,
// et l'enregistrement échouait (« The quota has been exceeded »).
//
// Elles vont désormais dans IndexedDB, dont la place se compte en centaines de Mo. Ce script lit IndexedDB
// AVANT de lancer app.js : app.js retrouve ainsi ses données de façon synchrone, comme avant, dans
// window.Stockage.initial = { etat: { t, json }, base: { t, json } } (t : date de l'enregistrement).
// localStorage ne garde plus qu'un double de l'état, quand il a la place (voir storeState dans app.js).
(function () {
  "use strict";
  const DB_NAME = "op01-donnees", STORE = "kv", CLES = ["etat", "base"];
  const DELAI_LECTURE = 6000;   // au-delà, on démarre sans IndexedDB plutôt que de laisser l'app figée
  let db = null, ouverture = null, actif = !!window.indexedDB, surEchec = null;

  function ouvrir() {
    if (db) return Promise.resolve(db);
    if (ouverture) return ouverture;
    ouverture = new Promise((res, rej) => {
      try {
        const q = indexedDB.open(DB_NAME, 1);
        q.onupgradeneeded = () => { try { if (!q.result.objectStoreNames.contains(STORE)) q.result.createObjectStore(STORE); } catch (e) {} };
        q.onsuccess = () => {
          const d = q.result;
          // Une autre version de l'app (autre onglet) demande la base : on la lui laisse, on rouvrira au besoin.
          d.onversionchange = () => { try { d.close(); } catch (e) {} if (db === d) db = null; };
          d.onclose = () => { if (db === d) db = null; };
          db = d; res(d);
        };
        q.onerror = () => rej(q.error || new Error("IndexedDB : ouverture impossible"));
        q.onblocked = () => rej(new Error("IndexedDB : ouverture bloquée par un autre onglet"));
      } catch (e) { rej(e); }
    });
    ouverture.then(() => { ouverture = null; }, () => { ouverture = null; });
    return ouverture;
  }

  function lire(cles) {
    return ouvrir().then((d) => new Promise((res, rej) => {
      const out = {};
      let tx;
      try { tx = d.transaction(STORE, "readonly"); } catch (e) { db = null; rej(e); return; }
      const st = tx.objectStore(STORE);
      cles.forEach((k) => { const r = st.get(k); r.onsuccess = () => { if (r.result !== undefined) out[k] = r.result; }; });
      tx.oncomplete = () => res(out);
      tx.onerror = () => rej(tx.error || new Error("IndexedDB : lecture impossible"));
      tx.onabort = () => rej(tx.error || new Error("IndexedDB : lecture interrompue"));
    }));
  }

  // Écriture d'une clé. Chaque appel crée sa transaction tout de suite (dès que la base est ouverte) : IndexedDB
  // exécute les transactions d'écriture d'un même magasin dans l'ordre de leur création, la dernière l'emporte
  // donc toujours, et une écriture demandée juste avant que l'iPhone suspende l'app est déjà partie.
  // Renvoie une promesse : true une fois l'écriture faite, false si elle a échoué (surEchec est alors prévenu).
  function poser(d, cle, valeur) {
    return new Promise((res) => {
      let tx;
      try { tx = d.transaction(STORE, "readwrite"); tx.objectStore(STORE).put(valeur, cle); }
      catch (e) { if (db === d) db = null; res(e); return; }
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(tx.error || new Error("IndexedDB : écriture impossible"));
      tx.onabort = () => res(tx.error || new Error("IndexedDB : écriture interrompue (espace insuffisant ?)"));
    });
  }
  function ecrire(cle, valeur) {
    if (!actif) return Promise.resolve(false);
    const fait = (r) => { if (r === true) return true; if (surEchec) { try { surEchec(r, cle); } catch (e) {} } return false; };
    if (db) return poser(db, cle, valeur).then(fait);
    return ouvrir().then((d) => poser(d, cle, valeur), (e) => e).then(fait);
  }

  window.Stockage = {
    initial: {},
    actif: () => actif,
    ecrire,
    lire: (cles) => (actif ? lire(cles || CLES) : Promise.reject(new Error("IndexedDB indisponible"))),
    surEchec: (fn) => { surEchec = fn; },
  };

  // ---- Démarrage : lecture, puis lancement d'app.js ----
  const moi = document.currentScript;
  const src = (moi && moi.dataset && moi.dataset.app) || "app.js";
  let lance = false;
  function lancer(initial) {
    if (lance) return;
    lance = true;
    window.Stockage.initial = initial || {};
    const s = document.createElement("script");
    s.src = src;
    s.async = false;
    (document.body || document.documentElement).appendChild(s);
  }
  if (!actif) { lancer({ indisponible: true }); return; }
  // IndexedDB qui ne répond pas : on démarre sur localStorage, et on n'écrit plus dans IndexedDB de la session
  // (sa copie, peut-être plus récente que celle de localStorage, ne doit pas être écrasée par une plus ancienne).
  const garde = setTimeout(() => { actif = false; lancer({ indisponible: true, lent: true }); }, DELAI_LECTURE);
  lire(CLES).then(
    (o) => { clearTimeout(garde); lancer(o); },
    (e) => { clearTimeout(garde); actif = false; lancer({ indisponible: true, erreur: String((e && e.message) || e) }); }
  );
})();
