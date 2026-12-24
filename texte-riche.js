// Texte mis en forme du journal de bord : titre, sous-titre, paragraphe, gras, italique, souligné.
// Une note reste du texte, une ligne par bloc, en Markdown réduit : « # » titre, « ## » sous-titre, **gras**,
// *italique*, <u>souligné</u>. Elle se synchronise, se cherche et s'écrit dans le fichier .md comme avant.
// Une note sans aucune mise en forme est gardée telle quelle, sans marque ni échappement (riche = false).
// Dans le code, une « ligne » vaut { s: "p" | "t" | "s", r: [{ x: texte, b, i, u }] } (paragraphe, titre, sous-titre).
(function () {
  "use strict";
  const BLOCS = /^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|TABLE|THEAD|TBODY|TFOOT|TR|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE|FIGURE|FIGCAPTION|DL|DT|DD|ADDRESS|HR)$/;
  const IGNORES = /^(STYLE|SCRIPT|HEAD|TITLE|META|LINK|TEMPLATE|NOSCRIPT|IFRAME|OBJECT|SVG)$/i;
  const echap = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const brut = (l) => l.r.map((r) => r.x).join("");
  const memes = (a, c) => !!a.b === !!c.b && !!a.i === !!c.i && !!a.u === !!c.u;
  const forme = (r) => !!(r.b || r.i || r.u);

  // ---- Page → lignes ----
  // pre : le texte vient de l'éditeur (les espaces comptent). Sinon c'est un collage (Word, page web) : les espaces
  // sont ceux du HTML, les listes deviennent des puces, et tout ce qui n'est pas une mise en forme connue est écarté.
  function lire(racine, pre) {
    const out = []; let cur = null, puce = "";
    const ouvrir = (s) => { if (!cur) { cur = { s, r: [] }; if (puce) { cur.r.push({ x: puce }); puce = ""; } } return cur; };
    const fermer = () => {
      if (!cur) return;
      const l = cur; cur = null;
      if (l.r.length && l.r[l.r.length - 1].nl) l.r.pop();   // le dernier <br> d'un bloc ne fait pas de ligne
      let courante = { s: l.s, r: [] }; const lot = [courante];
      l.r.forEach((r) => { if (r.nl) { courante = { s: l.s, r: [] }; lot.push(courante); } else courante.r.push(r); });
      if (!pre) lot.forEach((x) => { const d = x.r[x.r.length - 1]; if (d) d.x = d.x.replace(/\s+$/, ""); });
      out.push(...lot);
    };
    const aller = (n, c) => {
      for (const k of Array.from(n.childNodes)) {
        if (k.nodeType === 3) {
          let x = k.data.replace(/[\u200b\ufeff]/g, "");
          if (!c.pre) {
            x = x.replace(/[ \t\r\n\f]+/g, " ");
            const d = cur && cur.r[cur.r.length - 1];
            if (!d || d.nl || / $/.test(d.x)) x = x.replace(/^ /, "");
            if (x) ouvrir(c.s).r.push({ x, b: c.b, i: c.i, u: c.u });
          } else x.replace(/\r\n?/g, "\n").split("\n").forEach((p, j) => { if (j) ouvrir(c.s).r.push({ nl: true }); if (p) ouvrir(c.s).r.push({ x: p, b: c.b, i: c.i, u: c.u }); });
          continue;
        }
        if (k.nodeType !== 1) continue;
        const T = k.tagName.toUpperCase();
        if (IGNORES.test(T)) continue;
        if (T === "BR") { ouvrir(c.s).r.push({ nl: true }); continue; }
        const d = Object.assign({}, c), st = k.style || {};
        if (T === "B" || T === "STRONG") d.b = true;
        if (T === "I" || T === "EM") d.i = true;
        if (T === "U" || T === "INS") d.u = true;
        if (T === "H1" || /\bMsoTitle\b/.test(k.className)) d.s = "t"; else if (/^H[2-6]$/.test(T) || /\bMsoSubtitle\b/.test(k.className)) d.s = "s";
        if (T === "PRE") d.pre = true;
        const g = String(st.fontWeight || ""); if (g) d.b = /^bold/.test(g) || Number(g) >= 600;
        if (st.fontStyle) d.i = /^(italic|oblique)/.test(st.fontStyle);
        if (/underline/.test((st.textDecorationLine || "") + " " + (st.textDecoration || ""))) d.u = true;
        if (T === "A" && !pre) d.lien = true;
        if (d.lien) d.u = c.u;   // un lien collé n'est pas un texte souligné
        if (BLOCS.test(T)) {
          fermer();
          if (T === "LI") { const ol = k.parentNode && k.parentNode.tagName === "OL"; puce = ol ? (Array.from(k.parentNode.children).filter((e) => e.tagName === "LI").indexOf(k) + 1) + ". " : "• "; }
          aller(k, d); fermer(); if (T === "LI") puce = "";
        } else { aller(k, d); if ((T === "TD" || T === "TH") && k.nextElementSibling) ouvrir(c.s).r.push({ x: "\t" }); }
      }
    };
    aller(racine, { s: "p", b: false, i: false, u: false, pre: !!pre }); fermer();
    out.forEach((l) => { l.r = fusionner(l.r); });
    return out;
  }
  function fusionner(rs) { const o = []; rs.forEach((r) => { if (!r.x) return; const d = o[o.length - 1]; if (d && memes(d, r)) d.x += r.x; else o.push({ x: r.x, b: !!r.b, i: !!r.i, u: !!r.u }); }); return o; }

  // ---- Lignes → texte ----
  const protege = (x) => x.replace(/\\/g, "\\\\").replace(/\*/g, "\\*").replace(/<(?=\/?[biu]>)/g, "\\<");
  function marquer(l) {
    // Les espaces du bord d'un passage sortent des marques ; dans un titre, le gras va de soi.
    const rs = []; fusionner(l.s === "p" ? l.r : l.r.map((r) => Object.assign({}, r, { b: false }))).forEach((r) => {
      if (!forme(r)) { rs.push({ x: r.x }); return; }
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(r.x);
      rs.push({ x: m[1] }, { x: m[2], b: r.b, i: r.i, u: r.u }, { x: m[3] });
    });
    const f = fusionner(rs), mot = /[\p{L}\p{N}_*]/u;
    return f.map((r, k) => {
      const x = protege(r.x); if (!forme(r)) return x;
      // Les étoiles ne se lisent sans ambiguïté qu'entre deux blancs ou ponctuations ; sinon, des balises.
      const a = f[k - 1], z = f[k + 1], colle = (a && (forme(a) || mot.test(a.x.slice(-1)))) || (z && (forme(z) || mot.test(z.x.charAt(0))));
      const c = r.u ? `<u>${x}</u>` : x;
      if (colle) return `${r.b ? "<b>" : ""}${r.i ? "<i>" : ""}${c}${r.i ? "</i>" : ""}${r.b ? "</b>" : ""}`;
      const e = "*".repeat((r.b ? 2 : 0) + (r.i ? 1 : 0)); return e + c + e;
    }).join("");
  }
  const tete = { t: "# ", s: "## " };
  // taille : enlève les lignes vides du début et de la fin (à l'enregistrement, pas pour le brouillon).
  function versTexte(lignes, taille) {
    const ls = lignes.slice(), vide = (l) => !brut(l).trim();
    if (taille) { while (ls.length && vide(ls[0])) ls.shift(); while (ls.length && vide(ls[ls.length - 1])) ls.pop(); }
    const riche = ls.some((l) => !vide(l) && (l.s !== "p" || l.r.some((r) => forme(r) && r.x.trim())));
    const fin = (x) => (taille ? x.replace(/\s+$/, "") : x);
    if (!riche) return { text: ls.map((l) => fin(brut(l))).join("\n"), riche: false };
    return { riche: true, text: ls.map((l) => { if (vide(l)) return ""; const x = fin(marquer(l)); return tete[l.s] ? tete[l.s] + x : x.replace(/^(#{1,6}\s)/, "\\$1"); }).join("\n") };
  }

  // ---- Texte → lignes ----
  function lireLigne(t) {
    const rs = [], f = { b: false, i: false, u: false }; let x = "";
    const pose = () => { if (x) rs.push(Object.assign({ x }, f)); x = ""; };
    for (let k = 0; k < t.length;) {
      const c = t[k];
      if (c === "\\" && /[\\*<#]/.test(t[k + 1] || "")) { x += t[k + 1]; k += 2; continue; }
      if (c === "*") { const n = /^\*{1,3}/.exec(t.slice(k, k + 3))[0].length; pose(); if (n > 1) f.b = !f.b; if (n !== 2) f.i = !f.i; k += n; continue; }
      const m = c === "<" && /^<(\/?)([biu])>/.exec(t.slice(k, k + 4));
      if (m) { pose(); f[m[2]] = !m[1]; k += m[0].length; continue; }
      x += c; k++;
    }
    pose(); return rs;
  }
  function depuisTexte(texte, riche) {
    return String(texte == null ? "" : texte).replace(/\r\n?/g, "\n").split("\n").map((l) => {
      if (!riche) return { s: "p", r: l ? [{ x: l }] : [] };
      const m = /^(##?) (.*)$/.exec(l);
      return m ? { s: m[1] === "#" ? "t" : "s", r: lireLigne(m[2]) } : { s: "p", r: lireLigne(l) };
    });
  }
  const enTexte = (texte, riche) => (riche ? depuisTexte(texte, true).map(brut).join("\n") : String(texte || ""));

  // ---- Lignes → page ----
  const ligneHtml = (l) => l.r.map((r) => { let h = echap(r.x); if (r.u) h = `<u>${h}</u>`; if (r.i) h = `<i>${h}</i>`; if (r.b && l.s === "p") h = `<b>${h}</b>`; return h; }).join("");
  const BALISE = { t: "h1", s: "h2", p: "p" };
  const enHtml = (lignes) => lignes.map((l) => `<${BALISE[l.s]}>${ligneHtml(l) || "<br>"}</${BALISE[l.s]}>`).join("");
  // Fichier .md du journal : les titres d'une note se placent sous ceux du jour (## jour, ### titre, #### sous-titre).
  function enMarkdown(texte) {
    const ls = String(texte || "").split("\n");
    return ls.map((l, k) => (/^## /.test(l) ? "##" + l : /^# /.test(l) ? "##" + l : l && ls[k + 1] && !/^##? /.test(ls[k + 1]) ? l + "  " : l));
  }

  // ---- Éditeur ----
  const STYLES = [["h1", "Titre"], ["h2", "Sous-titre"], ["p", "Paragraphe"]];
  const FORMES = [["bold", "G", "Gras", "B"], ["italic", "I", "Italique", "I"], ["underline", "S", "Souligné", "U"]];
  const MAC = /Mac|iPhone|iPad/.test(typeof navigator === "undefined" ? "" : navigator.platform || navigator.userAgent || "");
  function editeur(attrs, lignes, indication, nom) {
    return `<div class="tr-cadre"><div class="tr-barre" role="toolbar" aria-label="Mise en forme">
        <div class="tr-styles" role="group" aria-label="Style">${STYLES.map(([c, n]) => `<button type="button" class="tr-${c}" data-tr="${c}" aria-pressed="${c === "p"}">${n}</button>`).join("")}</div>
        <div class="tr-formes" role="group" aria-label="Caractères">${FORMES.map(([c, l, n, t]) => `<button type="button" class="tr-${c}" data-tr="${c}" aria-pressed="false" aria-label="${n}" title="${n} (${MAC ? "⌘" : "Ctrl+"}${t})">${l}</button>`).join("")}</div>
      </div><div class="tr-zone tr-texte" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${echap(nom || "Note")}" spellcheck="true" data-tr-indication="${echap(indication || "")}" ${attrs || ""}>${enHtml(lignes && lignes.length ? lignes : [{ s: "p", r: [] }])}</div></div>`;
  }
  const lignesDe = (z) => lire(z, true);
  const zoneCourante = () => { const s = window.getSelection(), n = s && s.rangeCount ? s.anchorNode : null, e = n && (n.nodeType === 1 ? n : n.parentElement); return e && e.closest ? e.closest(".tr-zone") : null; };
  function blocCourant(z) { const s = window.getSelection(); let n = s && s.anchorNode; if (!n || !z.contains(n)) return null; if (n === z) return z.children[Math.min(s.anchorOffset, z.children.length - 1)] || null; while (n.parentNode !== z) n = n.parentNode; return n.nodeType === 1 ? n : null; }
  const styleDe = (b) => (b && (b.matches("h1,h2") ? b : b.querySelector("h1,h2")) ? (b.matches("h1") || b.querySelector("h1") ? "h1" : "h2") : "p");
  // Position du curseur : numéro de bloc et nombre de caractères. Elle survit à un redessin de l'écran.
  function curseur(z) {
    const s = window.getSelection(); if (!s || !s.rangeCount || !z.contains(s.anchorNode) || !z.contains(s.focusNode)) return null;
    const pos = (n, o) => { if (n === z) return [Math.min(o, z.childNodes.length), 0]; let b = n; while (b.parentNode !== z) b = b.parentNode; const r = document.createRange(); r.selectNodeContents(b); r.setEnd(n, o); return [Array.from(z.childNodes).indexOf(b), r.toString().length]; };
    return [pos(s.anchorNode, s.anchorOffset), pos(s.focusNode, s.focusOffset)];
  }
  function placer(z, sel) {
    const pt = ([k, o]) => {
      const b = z.childNodes[Math.min(k, z.childNodes.length - 1)]; if (!b) return [z, 0];
      const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); let n, d = null;
      while ((n = w.nextNode())) { d = n; if (o <= n.data.length) return [n, o]; o -= n.data.length; }
      return d ? [d, d.data.length] : [b, 0];
    };
    const f = sel || [[z.childNodes.length - 1, 1e9], [z.childNodes.length - 1, 1e9]], a = pt(f[0]), e = pt(f[1]);
    z.focus({ preventScroll: true }); window.getSelection().setBaseAndExtent(a[0], a[1], e[0], e[1]);
  }
  function majBarre(z) {
    const barre = z.parentNode && z.parentNode.querySelector(".tr-barre"); if (!barre) return;
    const dedans = zoneCourante() === z, st = styleDe((dedans && blocCourant(z)) || z.lastElementChild);
    barre.querySelectorAll("[data-tr]").forEach((b) => {
      const c = b.dataset.tr, estStyle = /^(h1|h2|p)$/.test(c); let on = estStyle && c === st;
      if (!estStyle && dedans) { try { on = document.queryCommandState(c); } catch (e) {} }
      if (c === "bold") { b.setAttribute("aria-disabled", String(st !== "p")); if (st !== "p") on = true; }   // un titre est toujours en gras
      b.setAttribute("aria-pressed", String(!!on));
    });
    z.classList.toggle("tr-vide", !z.textContent && z.children.length <= 1 && styleDe(z.firstElementChild) === "p");
  }
  function commande(z, c) {
    if (zoneCourante() !== z) placer(z);
    if (c === "bold" && styleDe(blocCourant(z)) !== "p") return;
    if (!/^(h1|h2|p)$/.test(c)) { document.execCommand(c, false, null); return; }
    // Ligne par ligne : appliqué à une sélection entière, le navigateur supprime les lignes vides.
    const sel = curseur(z), max = z.childNodes.length - 1, k = sel ? sel.map((x) => Math.min(x[0], max)) : [0, 0], de = Math.min(...k), a = Math.max(...k);
    if (de === a) { document.execCommand("formatBlock", false, `<${c}>`); return; }
    for (let j = de; j <= a; j++) { placer(z, [[j, 0], [j, 0]]); document.execCommand("formatBlock", false, `<${c}>`); }
    placer(z, sel);
  }
  // Une zone vidée garde un paragraphe : la frappe suivante a toujours un bloc.
  function assainir(z) { if (!z.firstElementChild || (!z.textContent && !z.querySelector("p,h1,h2,div"))) { z.innerHTML = "<p><br></p>"; if (document.activeElement === z) placer(z, [[0, 0], [0, 0]]); } }
  // Seuls des blocs simples, sans style hérité : une fusion de lignes, un collage ou un glisser-déposer peuvent en laisser d'autres.
  // Le curseur est retrouvé grâce à un repère glissé dans le texte le temps de la réécriture.
  function redresser(z, force) {
    const net = Array.from(z.childNodes).every((n) => n.nodeType === 1 && /^(P|H1|H2|DIV)$/.test(n.tagName)) && !z.querySelector(":scope > * :is(p,div,h1,h2,h3,h4,h5,h6,span,font,img,a,ul,ol,table), :scope > [style], :scope > * [style]");
    if (net && !force) return;
    const s = window.getSelection(), REP = "\ue001"; let pose = false;
    if (s && s.rangeCount && z.contains(s.focusNode)) { const g = document.createRange(); g.setStart(s.focusNode, s.focusOffset); g.insertNode(document.createTextNode(REP)); pose = true; }
    z.innerHTML = enHtml(lignesDe(z)) || "<p><br></p>";
    if (!pose) return;
    const w = document.createTreeWalker(z, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) {
      const k = n.data.indexOf(REP); if (k < 0) continue;
      n.data = n.data.replace(REP, "");
      if (n.data) s.collapse(n, k); else { const b = n.parentNode; n.remove(); if (!b.childNodes.length) b.appendChild(document.createElement("br")); s.collapse(b, 0); }
      break;
    }
  }
  function coller(z, html, texte) {
    let ls = html ? lire(new DOMParser().parseFromString(html, "text/html").body, false) : [];
    if (!ls.some((l) => brut(l).trim())) ls = depuisTexte(String(texte || "").replace(/\n$/, ""), false);
    while (ls.length > 1 && !brut(ls[0]).trim()) ls.shift();
    while (ls.length > 1 && !brut(ls[ls.length - 1]).trim()) ls.pop();
    if (!ls.length || (ls.length === 1 && !brut(ls[0]))) return;
    document.execCommand("insertHTML", false, ls.length === 1 && ls[0].s === "p" ? ligneHtml(ls[0]) : enHtml(ls));
  }
  function brancher(z, change) {
    let compose = false;   // saisie d'un accent ou d'un idéogramme en cours : on ne réécrit rien
    z.addEventListener("compositionstart", () => { compose = true; }); z.addEventListener("compositionend", () => { compose = false; dit(); });
    const dit = () => { assainir(z); if (!compose) redresser(z); majBarre(z); if (change) change(); };
    z.addEventListener("focus", () => { try { document.execCommand("defaultParagraphSeparator", false, "p"); document.execCommand("styleWithCSS", false, false); } catch (e) {} majBarre(z); });
    z.addEventListener("blur", () => majBarre(z));
    z.addEventListener("beforeinput", (ev) => {
      if (ev.inputType === "insertLineBreak") { ev.preventDefault(); document.execCommand("insertParagraph", false, null); }   // une ligne = un bloc
      if (ev.inputType === "formatBold" && styleDe(blocCourant(z)) !== "p") ev.preventDefault();
    });
    z.addEventListener("input", (ev) => {
      // Après un titre, on revient au paragraphe.
      if (ev.inputType === "insertParagraph") { const b = blocCourant(z); if (b && styleDe(b) !== "p" && !b.textContent) document.execCommand("formatBlock", false, "<p>"); }
      dit();
    });
    z.addEventListener("keydown", (ev) => {
      if (!(ev.metaKey || ev.ctrlKey) || ev.altKey || ev.shiftKey) return;
      const f = FORMES.find((x) => x[3].toLowerCase() === String(ev.key).toLowerCase()); if (!f) return;
      ev.preventDefault(); commande(z, f[0]); dit();
    });
    z.addEventListener("paste", (ev) => {
      const d = ev.clipboardData; if (!d) return; ev.preventDefault();
      coller(z, d.getData("text/html"), d.getData("text/plain")); dit();
    });
    z.addEventListener("drop", (ev) => { if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length) ev.preventDefault(); });
    z.parentNode.querySelector(".tr-barre").addEventListener("mousedown", (ev) => ev.preventDefault());   // la sélection reste dans la note
    z.parentNode.querySelectorAll("[data-tr]").forEach((b) => {
      b.addEventListener("click", () => { commande(z, b.dataset.tr); dit(); });
    });
    majBarre(z);
  }
  document.addEventListener("selectionchange", () => { const z = zoneCourante(); if (z) majBarre(z); });

  window.TexteRiche = { lire, lignesDe, versTexte, depuisTexte, enTexte, enHtml, ligneHtml, brut, enMarkdown, editeur, brancher, curseur, placer };
})();
