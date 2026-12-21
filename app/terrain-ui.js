/* ══════════════════════════════════════════════════════════════════════
   app/terrain-ui.js — Oberfläche der Foto-App « Relevé terrain » (terrain.html)

   Ablauf: Ort → Gefahrentyp → Fotos (mit Qualitätsprüfung) → Fragen → Maße → aufbewahren / senden.
   Hinweise und Nachfoto-Wünsche werden nach jeder Eingabe neu berechnet (App.terrain).
   Warteschlange: IndexedDB `releve-terrain` (offline, z. B. im Tunnel). Senden: App.terrainDepot.

   Fotos werden auf höchstens FOTO_MAX_PX verkleinert (JPEG), damit das Repo nicht unnötig wächst.
   GPS geht nur in einer sicheren Umgebung (https oder localhost); sonst Mast von Hand.
   ══════════════════════════════════════════════════════════════════════ */
(function (window) {
  'use strict';
  const App = window.App, T = App.terrain, D = App.terrainDepot;
  const doc = window.document;
  const $ = (id) => doc.getElementById(id);
  const FOTO_MAX_PX = 1600, FOTO_QUALITE = 0.8, PRUEF_PX = 256;
  const CLE_REGLAGES = 'releve-terrain.reglages';

  let constat = T.nouveauConstat();
  const fotos = {};   // cle → dataURL (JPEG, verkleinert)

  // ── Hilfen ──────────────────────────────────────────────────────────
  function el(tag, attrs, enfants) {
    const e = doc.createElement(tag);
    Object.keys(attrs || {}).forEach(k => {
      if (k === 'texte') e.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    (enfants || []).forEach(c => c && e.appendChild(c));
    return e;
  }
  const vide = (e) => { while (e.firstChild) e.removeChild(e.firstChild); };
  const idNeu = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ── Warteschlange (IndexedDB) ──────────────────────────────────────
  function base() {
    return new Promise((ok, ko) => {
      const r = window.indexedDB.open('releve-terrain', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('file', { keyPath: 'id' });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
  }
  async function file(mode, fn) {
    const db = await base();
    return new Promise((ok, ko) => {
      const tx = db.transaction('file', mode), st = tx.objectStore('file');
      const r = fn(st);
      tx.oncomplete = () => ok(r && r.result);
      tx.onerror = () => ko(tx.error);
    });
  }
  const fileTout = () => file('readonly', st => st.getAll());
  const fileAjoute = (e) => file('readwrite', st => st.put(e));
  const fileRetire = (id) => file('readwrite', st => st.delete(id));

  // ── Fotos ──────────────────────────────────────────────────────────
  function chargeImage(fichier) {
    return new Promise((ok, ko) => {
      const url = URL.createObjectURL(fichier), img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); ok(img); };
      img.onerror = () => { URL.revokeObjectURL(url); ko(new Error('image')); };
      img.src = url;
    });
  }
  function traiteImage(img) {
    const f = Math.min(1, FOTO_MAX_PX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = doc.createElement('canvas');
    c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const g = Math.min(1, PRUEF_PX / Math.max(c.width, c.height));
    const p = doc.createElement('canvas');
    p.width = Math.max(4, Math.round(c.width * g)); p.height = Math.max(4, Math.round(c.height * g));
    const ctx = p.getContext('2d');
    ctx.drawImage(c, 0, 0, p.width, p.height);
    const px = ctx.getImageData(0, 0, p.width, p.height).data, gris = new Uint8Array(p.width * p.height);
    for (let i = 0; i < gris.length; i++) gris[i] = Math.round(0.299 * px[4 * i] + 0.587 * px[4 * i + 1] + 0.114 * px[4 * i + 2]);
    return { dataUrl: c.toDataURL('image/jpeg', FOTO_QUALITE), qualite: T.qualiteImage(gris, p.width, p.height) };
  }
  async function prendPhoto(cle, fichier) {
    try {
      const r = traiteImage(await chargeImage(fichier));
      fotos[cle] = r.dataUrl;
      constat.photos = constat.photos.filter(p => p.cle !== cle);
      constat.photos.push({ cle: cle, fichier: cle + '.jpg', qualite: r.qualite });
      constat.photosRefusees = constat.photosRefusees.filter(c => c !== cle);
    } catch (e) {
      $('tr-envoi-etat').textContent = 'Photo illisible : réessayer.';
    }
    rends();
  }

  // ── Darstellung ────────────────────────────────────────────────────
  function listePhotos() {
    const cat = T.categorie(constat.categorie), box = $('tr-photos');
    vide(box);
    if (!cat) { box.appendChild(el('p', { class: 'tr-petit', texte: 'Choisir d’abord le type de danger.' })); return; }
    const vues = cat.photos.map(p => ({ cle: p.cle, texte: p.texte, pflicht: p.pflicht }));
    T.photosManquantes(constat).forEach(m => { if (!vues.some(v => v.cle === m.cle)) vues.push(m); });
    constat.photos.forEach(p => { if (!vues.some(v => v.cle === p.cle)) vues.push({ cle: p.cle, texte: p.cle }); });
    vues.forEach(v => {
      const deja = constat.photos.find(p => p.cle === v.cle);
      const refusee = constat.photosRefusees.indexOf(v.cle) >= 0;
      const input = el('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'tr-cache',
        onchange: (e) => { if (e.target.files[0]) prendPhoto(v.cle, e.target.files[0]); } });
      const ligne = el('div', { class: 'tr-photo' + (deja ? (deja.qualite.ok ? ' tr-ok' : ' tr-ko') : '') }, [
        el('p', { texte: v.texte + (v.pflicht ? '' : ' (facultative)') }),
        deja && fotos[v.cle] ? el('img', { src: fotos[v.cle], alt: v.texte, class: 'tr-vignette' }) : null,
        deja ? el('p', { class: 'tr-petit', texte: deja.qualite.ok ? 'Qualité correcte' : deja.qualite.problemes.join(', ') }) : null,
        el('label', { class: 'tr-bouton' }, [doc.createTextNode(deja ? 'Reprendre la photo' : 'Prendre la photo'), input]),
        el('label', { class: 'tr-case' }, [
          el('input', { type: 'checkbox', ...(refusee ? { checked: 'checked' } : {}), onchange: (e) => {
            constat.photosRefusees = constat.photosRefusees.filter(c => c !== v.cle);
            if (e.target.checked) constat.photosRefusees.push(v.cle);
            rends();
          } }),
          doc.createTextNode(' Non prise – trop dangereux')])
      ]);
      box.appendChild(ligne);
    });
  }

  function listeQuestions() {
    const cat = T.categorie(constat.categorie), box = $('tr-questions'), etats = $('tr-etats');
    vide(box); vide(etats);
    if (!cat) return;
    const choix = [['oui', 'Oui'], ['non', 'Non'], ['nsp', 'Je ne sais pas']];
    cat.questions.forEach(q => {
      const nom = 'q-' + q.cle;
      box.appendChild(el('fieldset', { class: 'tr-question' }, [el('legend', { texte: q.texte })].concat(choix.map(([v, t]) =>
        el('label', {}, [el('input', { type: 'radio', name: nom, value: v, ...(constat.reponses[q.cle] === v ? { checked: 'checked' } : {}),
          onchange: () => { constat.reponses[q.cle] = v; rends(); } }), doc.createTextNode(' ' + t)])))));
    });
    if ((cat.etats || []).indexOf('etanche') >= 0) {
      const v = constat.etat.etanche;
      etats.appendChild(el('fieldset', { class: 'tr-question' }, [el('legend', { texte: 'L’échafaudage est-il entièrement fermé et étanche (pas même une goutte d’eau sur les fils) ?' })]
        .concat([[true, 'Oui, confirmé'], [false, 'Non'], [null, 'Pas confirmé']].map(([val, t]) =>
          el('label', {}, [el('input', { type: 'radio', name: 'etanche', ...(v === val ? { checked: 'checked' } : {}),
            onchange: () => { constat.etat.etanche = val; rends(); } }), doc.createTextNode(' ' + t)])))));
    }
  }

  function listeMesures() {
    const cat = T.categorie(constat.categorie), box = $('tr-mesures');
    vide(box);
    if (!cat) return;
    cat.mesures.forEach(cle => {
      const def = T.MESURES[cle], m = constat.mesures[cle] || {};
      const maj = (champ, val) => { constat.mesures[cle] = Object.assign({}, constat.mesures[cle] || {}, { [champ]: val }); rends(false); };
      const num = (champ) => el('input', { type: 'number', step: '0.1', min: '0', inputmode: 'decimal', value: m[champ] != null ? String(m[champ]) : '',
        onchange: (e) => maj(champ, e.target.value === '' ? null : Number(e.target.value)) });
      const sel = el('select', { onchange: (e) => maj('methode', e.target.value) },
        [el('option', { value: '', texte: '— méthode —' })].concat(T.METHODES.map(x => el('option', { value: x.cle, texte: x.texte, ...(m.methode === x.cle ? { selected: 'selected' } : {}) }))));
      box.appendChild(el('fieldset', { class: 'tr-mesure' }, [
        el('legend', { texte: def.texte + ' (' + def.unite + ')' }),
        el('label', {}, [doc.createTextNode('Valeur '), num('valeur')]),
        el('label', {}, [doc.createTextNode('± incertitude '), num('incertitude')]),
        el('label', {}, [doc.createTextNode('Méthode '), sel])
      ]));
    });
  }

  function resume() {
    const ev = T.evalue(constat, App.reglesEnvironnement);
    const r = $('tr-resultat');
    r.textContent = ev.texte; r.className = 'tr-resultat tr-' + ev.resultat;
    const al = $('tr-alertes'); vide(al);
    ev.alertes.forEach(a => al.appendChild(el('li', { class: 'tr-' + a.niveau, texte: a.texte })));
    ev.raisons.forEach(t => al.appendChild(el('li', { class: 'tr-raison', texte: t })));
    const ma = $('tr-manquantes'); vide(ma);
    const liste = T.photosManquantes(constat);
    if (!liste.length) ma.appendChild(el('li', { texte: T.categorie(constat.categorie) ? 'Aucune' : '—' }));
    liste.forEach(m => ma.appendChild(el('li', { class: m.pflicht ? 'tr-pflicht' : '', texte: m.texte + (m.problemes ? ' (' + m.problemes.join(', ') + ')' : '') })));
    const f = T.manques(constat);
    $('tr-manques').textContent = f.length ? 'Il manque : ' + f.join(' ; ') + '.' : '';
    $('tr-garder').disabled = f.length > 0;
    return ev;
  }

  function rends(tout) {
    if (tout !== false) { listePhotos(); listeQuestions(); listeMesures(); }
    else listePhotos();
    resume();
  }

  async function rendsFile() {
    const box = $('tr-file'); vide(box);
    let liste = [];
    try { liste = await fileTout(); } catch (e) { box.appendChild(el('li', { texte: 'Stockage du téléphone indisponible.' })); return; }
    if (!liste.length) box.appendChild(el('li', { texte: 'Aucun relevé en attente.' }));
    liste.forEach(e => box.appendChild(el('li', {}, [
      doc.createTextNode(e.constat.date.slice(0, 16).replace('T', ' ') + ' – ' + ((T.categorie(e.constat.categorie) || {}).texte || '?') +
        ' – mât ' + (e.constat.lieu.mat || '?') + ' – ' + e.evaluation.texte + (e.erreur ? ' – non envoyé : ' + e.erreur : '')),
      el('button', { type: 'button', class: 'tr-supprimer', texte: 'Supprimer', onclick: async () => {
        if (!window.confirm('Supprimer ce relevé du téléphone ? Il ne sera pas envoyé.')) return;
        await fileRetire(e.id); rendsFile();
      } })])));
  }

  // ── Speichern und Senden ───────────────────────────────────────────
  async function garde() {
    if (T.manques(constat).length) return;
    constat.lieu.ligne = $('tr-ligne').value.trim(); constat.lieu.voie = $('tr-voie').value.trim(); constat.lieu.mat = $('tr-mat').value.trim();
    constat.lieu.remarque = $('tr-remarque').value.trim();
    constat.date = new Date().toISOString();
    const ev = T.evalue(constat, App.reglesEnvironnement);
    const entree = { id: idNeu(), constat: JSON.parse(JSON.stringify(constat)), evaluation: ev,
      photosManquantes: T.photosManquantes(constat), fotos: Object.assign({}, fotos) };
    try {
      await fileAjoute(entree);
      $('tr-envoi-etat').textContent = 'Relevé gardé sur le téléphone. Il partira au prochain envoi.';
      const garde = { ligne: constat.lieu.ligne, voie: constat.lieu.voie };
      constat = T.nouveauConstat(garde);
      Object.keys(fotos).forEach(k => delete fotos[k]);
      $('tr-categorie').value = ''; $('tr-mat').value = ''; $('tr-remarque').value = ''; $('tr-aide').textContent = '';
      rends(); rendsFile();
    } catch (e) {
      $('tr-envoi-etat').textContent = 'Impossible de garder le relevé sur le téléphone.';
    }
  }

  function fichiersDe(e) {
    const dossier = T.dossier(e.constat, e.id);
    const donnees = Object.assign({}, e.constat, { id: e.id, evaluation: e.evaluation, photosManquantes: e.photosManquantes,
      photos: e.constat.photos.map(p => Object.assign({}, p, { fichier: p.fichier })) });
    const liste = [{ chemin: dossier + '/constat.json', texte: JSON.stringify(donnees, null, 2) + '\n' }];
    e.constat.photos.forEach(p => {
      const url = e.fotos[p.cle];
      if (url && url.indexOf('base64,') > 0) liste.push({ chemin: dossier + '/' + T.segment(p.fichier, 'photo.jpg'), base64: url.split('base64,')[1] });
    });
    return liste;
  }

  async function envoie() {
    const etat = $('tr-envoi-etat');
    let liste;
    try { liste = await fileTout(); } catch (e) { etat.textContent = 'Stockage du téléphone indisponible.'; return; }
    if (!liste.length) { etat.textContent = 'Aucun relevé en attente.'; return; }
    $('tr-envoyer').disabled = true;
    let n = 0, echecs = 0, arret = '';
    try {
      for (const e of liste) {
        etat.textContent = 'Envoi ' + (n + echecs + 1) + ' / ' + liste.length + '…';
        const cat = (T.categorie(e.constat.categorie) || {}).texte || e.constat.categorie;
        let r;
        try {
          r = await D.enregistre(reglages(), fichiersDe(e), 'Relevé terrain : ' + cat + ', mât ' + (e.constat.lieu.mat || '?'), window.fetch.bind(window));
        } catch (x) { r = { ok: false, raison: 'inattendu', message: 'Réponse inattendue de GitHub.' }; }
        if (r.ok) { await fileRetire(e.id); n++; continue; }
        // Netz, Zugang, Einstellungen: für alle gleich → abbrechen. Sonst nur dieses Relevé markieren und weiter.
        const general = ['reseau', 'jeton', 'depot', 'branche', 'droits'].indexOf(r.raison) >= 0 || r.statut === 401 || r.statut === 403;
        if (general) { arret = r.message; break; }
        echecs++;
        e.erreur = r.message;
        await fileAjoute(e);
      }
    } finally {
      $('tr-envoyer').disabled = false;
    }
    const reste = liste.length - n;
    etat.textContent = (arret ? arret + ' ' : '') + n + ' relevé(s) envoyé(s), ' + reste + ' en attente' + (echecs ? ' (dont ' + echecs + ' en erreur, voir la liste)' : '') + '.';
    rendsFile();
  }

  // ── Einstellungen ──────────────────────────────────────────────────
  function reglages() {
    let r = {};
    try { r = JSON.parse(window.localStorage.getItem(CLE_REGLAGES) || '{}'); } catch (e) { r = {}; }
    return Object.assign({}, D.VORGABE, r);
  }
  function montreReglages() {
    const r = reglages();
    $('tr-proprietaire').value = r.proprietaire; $('tr-depot').value = r.depot; $('tr-branche').value = r.branche; $('tr-jeton').value = r.jeton;
  }
  function gardeReglages() {
    const r = { proprietaire: $('tr-proprietaire').value.trim(), depot: $('tr-depot').value.trim(), branche: $('tr-branche').value.trim(), jeton: $('tr-jeton').value.trim() };
    const n = D.normiere(r);
    if (!n.ok && n.raison !== 'jeton') { $('tr-reglages-etat').textContent = n.message; return false; }
    window.localStorage.setItem(CLE_REGLAGES, JSON.stringify(r));
    $('tr-reglages-etat').textContent = 'Réglages gardés.';
    return true;
  }
  async function verifieAcces() {
    if (!gardeReglages()) return;
    $('tr-reglages-etat').textContent = 'Vérification…';
    const r = await D.verifie(reglages(), window.fetch.bind(window));
    $('tr-reglages-etat').textContent = r.ok ? 'Accès correct' + (r.prive ? ' (dépôt privé).' : '. Attention : le dépôt n’est pas privé.') : r.message;
  }

  // ── GPS ────────────────────────────────────────────────────────────
  function gps() {
    const etat = $('tr-gps-etat');
    if (!window.isSecureContext || !window.navigator.geolocation) { etat.textContent = 'GPS indisponible sur cette page (adresse non sécurisée) : saisir le mât.'; return; }
    etat.textContent = 'Recherche de la position…';
    window.navigator.geolocation.getCurrentPosition(p => {
      constat.lieu.gps = { lat: p.coords.latitude, lon: p.coords.longitude, precision_m: Math.round(p.coords.accuracy) };
      etat.textContent = 'Position prise (précision ' + Math.round(p.coords.accuracy) + ' m).';
      resume();
    }, () => { etat.textContent = 'Position refusée ou introuvable : saisir le mât.'; }, { enableHighAccuracy: true, timeout: 20000 });
  }

  // ── Start ──────────────────────────────────────────────────────────
  function demarre() {
    const sel = $('tr-categorie');
    T.CATEGORIES.forEach(c => sel.appendChild(el('option', { value: c.cle, texte: c.texte })));
    sel.addEventListener('change', () => {
      const garde = { ligne: $('tr-ligne').value.trim(), voie: $('tr-voie').value.trim(), mat: $('tr-mat').value.trim(), gps: constat.lieu.gps };
      constat = T.nouveauConstat(Object.assign(garde, { categorie: sel.value }));
      Object.keys(fotos).forEach(k => delete fotos[k]);
      const cat = T.categorie(sel.value);
      $('tr-aide').textContent = cat ? cat.aide : '';
      rends();
    });
    ['tr-ligne', 'tr-voie', 'tr-mat'].forEach(id => $(id).addEventListener('input', () => {
      constat.lieu.ligne = $('tr-ligne').value.trim(); constat.lieu.voie = $('tr-voie').value.trim(); constat.lieu.mat = $('tr-mat').value.trim();
      resume();
    }));
    $('tr-gps').addEventListener('click', gps);
    $('tr-garder').addEventListener('click', garde);
    $('tr-envoyer').addEventListener('click', envoie);
    $('tr-reglages-garder').addEventListener('click', gardeReglages);
    $('tr-verifier').addEventListener('click', verifieAcces);
    montreReglages();
    rends(); rendsFile();
  }
  demarre();

  // Für den AR-Modus (app/terrain-ar-ui.js): Messwert ins Relevé übernehmen; Unsicherheit bleibt beim Nutzer.
  App.terrainUi = {
    appliqueMesure(cle, valeur, methode, note) {
      const cat = T.categorie(constat.categorie);
      if (!cat || cat.mesures.indexOf(cle) < 0) { $('tr-envoi-etat').textContent = 'Choisir d’abord un type de danger avec cette mesure.'; return false; }
      constat.mesures[cle] = { valeur: valeur, incertitude: null, methode: methode };
      if (note) { const r = $('tr-remarque'); r.value = (r.value ? r.value + '\n' : '') + note; constat.lieu.remarque = r.value; }
      rends();
      return true;
    }
  };
})(window);
