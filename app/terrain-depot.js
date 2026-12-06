/* ══════════════════════════════════════════════════════════════════════
   app/terrain-depot.js — Speichern der Relevés der Foto-App ins GitHub-Repo

   Schreibt ein Relevé (constat.json + Fotos) als EINEN Commit auf einen eigenen Zweig (Vorgabe
   `releves-terrain`), über die REST-Schnittstelle von GitHub (Git-Data: blobs → tree → commit → ref).
   NIE auf den Hauptzweig: ein Push nach `main` ist ein Deployment (Posten ziehen beim Start), darum
   verweigert `normiere` die Zweige main/master und den Standardzweig des Repos.

   Zugang: persönlicher Schlüssel (fine-grained token) des Nutzers, nur dieses Repo, Recht « Contents:
   Read and write ». Er bleibt im Browser des Telefons (localStorage) und geht nur an api.github.com.

   `fetch` wird übergeben (Tests: Attrappe). Alle Funktionen liefern { ok, ... } und werfen nicht.
   ══════════════════════════════════════════════════════════════════════ */
(function (window) {
  'use strict';
  const App = window.App = window.App || {};

  const API = 'https://api.github.com';
  // Eigentümer und Repo bleiben leer: die App wird öffentlich (GitHub Pages) ausgeliefert und soll das private Repo nicht nennen.
  const VORGABE = { proprietaire: '', depot: '', branche: 'releves-terrain', jeton: '' };
  const VERBOTEN = ['main', 'master'];

  function normiere(cfg) {
    const c = Object.assign({}, VORGABE, cfg || {});
    ['proprietaire', 'depot', 'branche', 'jeton'].forEach(k => { c[k] = String(c[k] || '').trim(); });
    if (!c.jeton) return { ok: false, raison: 'jeton', message: 'Clé GitHub manquante (réglages).' };
    if (!/^[A-Za-z0-9._-]+$/.test(c.proprietaire) || !/^[A-Za-z0-9._-]+$/.test(c.depot)) return { ok: false, raison: 'depot', message: 'Propriétaire ou nom du dépôt manquant ou invalide (réglages).' };
    if (!/^[A-Za-z0-9._/-]+$/.test(c.branche) || c.branche.indexOf('..') >= 0) return { ok: false, raison: 'branche', message: 'Nom de branche invalide.' };
    if (VERBOTEN.indexOf(c.branche.toLowerCase()) >= 0) return { ok: false, raison: 'branche', message: 'Interdit d’écrire sur la branche principale : choisir une branche de relevés.' };
    return { ok: true, cfg: c };
  }

  function client(cfg, fetchFn) {
    const base = API + '/repos/' + cfg.proprietaire + '/' + cfg.depot;
    return async function appel(methode, chemin, corps) {
      let rep;
      try {
        rep = await fetchFn(base + chemin, {
          method: methode,
          headers: { 'Authorization': 'Bearer ' + cfg.jeton, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
            'Content-Type': 'application/json' },
          body: corps === undefined ? undefined : JSON.stringify(corps)
        });
      } catch (e) {
        return { ok: false, statut: 0, raison: 'reseau', message: 'Pas de réseau : le relevé reste sur le téléphone.' };
      }
      let donnees = null;
      try { donnees = await rep.json(); } catch (e) { donnees = null; }
      if (rep.status >= 200 && rep.status < 300) return { ok: true, statut: rep.status, donnees };
      const msg = rep.status === 401 ? 'Clé GitHub refusée ou expirée.' :
        rep.status === 403 ? 'Accès refusé : la clé doit avoir le droit « Contents : lecture et écriture » sur ce dépôt.' :
        rep.status === 404 ? 'Introuvable (dépôt, branche ou droits).' :
        'Erreur GitHub ' + rep.status + (donnees && donnees.message ? ' : ' + donnees.message : '');
      return { ok: false, statut: rep.status, raison: 'github', message: msg, donnees };
    };
  }

  /** Prüft Schlüssel und Rechte; liefert auch den Standardzweig. */
  async function verifie(cfgBrut, fetchFn) {
    const n = normiere(cfgBrut);
    if (!n.ok) return n;
    const r = await client(n.cfg, fetchFn)('GET', '');
    if (!r.ok) return r;
    const d = r.donnees || {};
    if (d.default_branch && d.default_branch.toLowerCase() === n.cfg.branche.toLowerCase()) {
      return { ok: false, raison: 'branche', message: 'Cette branche est la branche principale du dépôt : choisir une branche de relevés.' };
    }
    if (d.permissions && d.permissions.push === false) return { ok: false, raison: 'droits', message: 'La clé ne permet pas d’écrire dans ce dépôt.' };
    return { ok: true, principale: d.default_branch || 'main', prive: d.private === true };
  }

  /** Stellt sicher, dass der Relevé-Zweig existiert (sonst vom Standardzweig abzweigen). Liefert { ok, sha }. */
  async function assureBranche(cfg, appel, principale) {
    const r = await appel('GET', '/git/ref/heads/' + cfg.branche);
    if (r.ok) return { ok: true, sha: r.donnees.object.sha };
    if (r.statut !== 404) return r;
    const m = await appel('GET', '/git/ref/heads/' + (principale || 'main'));
    if (!m.ok) return m;
    const c = await appel('POST', '/git/refs', { ref: 'refs/heads/' + cfg.branche, sha: m.donnees.object.sha });
    if (!c.ok) return c;
    return { ok: true, sha: m.donnees.object.sha, cree: true };
  }

  /**
   * Speichert Dateien als einen Commit. fichiers: [{ chemin, texte } | { chemin, base64 }].
   * Bei gleichzeitiger Änderung des Zweigs (422) ein zweiter Versuch auf dem neuen Stand.
   */
  async function enregistre(cfgBrut, fichiers, message, fetchFn) {
    const v = await verifie(cfgBrut, fetchFn);
    if (!v.ok) return v;
    const cfg = normiere(cfgBrut).cfg, appel = client(cfg, fetchFn);
    if (!Array.isArray(fichiers) || !fichiers.length) return { ok: false, raison: 'vide', message: 'Rien à enregistrer.' };
    if (fichiers.some(f => !f || typeof f.chemin !== 'string' || !/^releves\/[A-Za-z0-9._/-]+$/.test(f.chemin) || f.chemin.indexOf('..') >= 0)) {
      return { ok: false, raison: 'chemin', message: 'Chemin de fichier refusé (seulement sous releves/).' };
    }
    // Blobs einmal anlegen; sie hängen nicht vom Zweigstand ab.
    const arbre = [];
    for (const f of fichiers) {
      const corps = f.base64 !== undefined ? { content: f.base64, encoding: 'base64' } : { content: String(f.texte), encoding: 'utf-8' };
      const b = await appel('POST', '/git/blobs', corps);
      if (!b.ok) return b;
      arbre.push({ path: f.chemin, mode: '100644', type: 'blob', sha: b.donnees.sha });
    }
    for (let essai = 0; essai < 2; essai++) {
      const br = await assureBranche(cfg, appel, v.principale);
      if (!br.ok) return br;
      const c = await appel('GET', '/git/commits/' + br.sha);
      if (!c.ok) return c;
      const t = await appel('POST', '/git/trees', { base_tree: c.donnees.tree.sha, tree: arbre });
      if (!t.ok) return t;
      const k = await appel('POST', '/git/commits', { message: message, tree: t.donnees.sha, parents: [br.sha] });
      if (!k.ok) return k;
      const u = await appel('PATCH', '/git/refs/heads/' + cfg.branche, { sha: k.donnees.sha, force: false });
      if (u.ok) return { ok: true, commit: k.donnees.sha, branche: cfg.branche, brancheCreee: !!br.cree };
      if (u.statut !== 422) return u;
    }
    return { ok: false, raison: 'conflit', message: 'La branche a changé pendant l’envoi : réessayer.' };
  }

  App.terrainDepot = { VORGABE, normiere, verifie, enregistre };
})(typeof window !== 'undefined' ? window : globalThis);
