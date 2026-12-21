/* ══════════════════════════════════════════════════════════════════════
   app/terrain-ar-ui.js — AR-Modus der Foto-App « Relevé terrain » für Android-Tablets (Chrome + ARCore, WebXR)

   Ablauf im Kamerabild: Ring auf erkannten Flächen (hit-test), Tippen setzt einen Punkt. Drei Werkzeuge:
     « Mesurer »          zwei Punkte → Abstand
     « Poser le fil »     zwei Bodenpunkte auf der Gleisachse → virtueller Fahrdraht in Höhe H mit Schutzzone (Radius R)
     « Distance au fil »  ein Punkt (Ast, Gerüst, Kabel) → Abstand zum virtuellen Fahrdraht, rot innerhalb der Zone
   Ergebnis lässt sich als Maß « distance » ins Relevé übernehmen (Methode Q2, Unsicherheit trägt der Nutzer ein).

   three.js (app/vendor/three.min.js, r159) wird erst beim Start geladen. Ohne WebXR-AR (iPhone, Desktop) bleibt
   der Knopf verborgen und die Seite erklärt warum. Geometrie: App.terrainAr (rein, getestet).
   ══════════════════════════════════════════════════════════════════════ */
(function (window) {
  'use strict';
  const App = window.App, G = App.terrainAr, doc = window.document;
  const $ = (id) => doc.getElementById(id);

  let THREE = null, renderer = null, scene = null, camera = null, session = null;
  let hitSource = null, reticle = null, dernierHit = null;
  // objetsFil: Draht und Zone; objetsMesure: Messpunkte. Getrennt, damit Messen den Draht nicht löscht.
  let mode = 'mesurer', points = [], fil = null, filInfo = null, objetsFil = [], objetsMesure = [], derniereDistance = null, demarrage = false;

  function chargeThree() {
    if (window.THREE) return Promise.resolve(window.THREE);
    return new Promise((ok, ko) => {
      const s = doc.createElement('script');
      s.src = 'app/vendor/three.min.js';
      s.onload = () => ok(window.THREE);
      s.onerror = () => ko(new Error('three'));
      doc.head.appendChild(s);
    });
  }

  const nombre = (id) => { const v = Number(String($(id).value).replace(',', '.')); return isFinite(v) && v > 0 ? v : null; };
  const fmt = (d) => d.toFixed(2).replace('.', ',') + ' m';
  // Ohne laufende Sitzung ist die Überlagerung verborgen: Meldung dann auch im Abschnitt der Seite zeigen.
  const info = (t) => { $('ar-info').textContent = t; if (!session) $('ar-etat').textContent = t; };

  function effaceMesures() {
    if (scene) objetsMesure.forEach(o => scene.remove(o));
    objetsMesure = []; points = []; derniereDistance = null;
    $('ar-reprendre').disabled = true;
  }
  function nettoie() {
    effaceMesures();
    if (scene) objetsFil.forEach(o => scene.remove(o));
    objetsFil = []; fil = null; filInfo = null;
  }
  function ajoute(o, liste) { scene.add(o); (liste || objetsMesure).push(o); return o; }
  function sphere(p, couleur, liste) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), new THREE.MeshBasicMaterial({ color: couleur }));
    m.position.set(p.x, p.y, p.z); return ajoute(m, liste);
  }
  function ligne(a, b, couleur) {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a.x, a.y, a.z), new THREE.Vector3(b.x, b.y, b.z)]);
    return ajoute(new THREE.Line(g, new THREE.LineBasicMaterial({ color: couleur })));
  }
  function cylindre(a, b, rayon, couleur, opacite) {
    const va = new THREE.Vector3(a.x, a.y, a.z), vb = new THREE.Vector3(b.x, b.y, b.z);
    const dir = new THREE.Vector3().subVectors(vb, va), l = dir.length();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rayon, rayon, l, 32, 1, true),
      new THREE.MeshBasicMaterial({ color: couleur, transparent: opacite < 1, opacity: opacite, side: THREE.DoubleSide, depthWrite: false }));
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return ajoute(m, objetsFil);
  }

  function choisisMode(m) {
    mode = m;
    ['mesurer', 'fil', 'distance'].forEach(k => $('ar-mode-' + k).classList.toggle('ar-actif', k === m));
    effaceMesures();
    info(m === 'mesurer' ? 'Toucher deux points pour mesurer (contrôle seulement : ne se reprend pas dans le relevé).' :
      m === 'fil' ? 'Toucher deux points sur le haut des rails (plan de roulement), sous le fil.' :
        fil ? 'Toucher l’objet (branche, échafaudage, câble).' : 'Poser d’abord le fil.');
  }

  function surTouche() {
    if (!dernierHit) { info('Aucune surface reconnue : bouger lentement la tablette.'); return; }
    const p = dernierHit;
    if (mode === 'mesurer') {
      // Nur Kontrollmessung (z. B. Spurweite zum Eichen): kein Punkt liegt auf einem spannungsführenden Teil,
      // darum NICHT als « distance » übernehmbar.
      if (points.length === 2) { effaceMesures(); }
      points.push(p); sphere(p, 0xffffff);
      if (points.length === 2) {
        ligne(points[0], points[1], 0xffffff);
        info('Distance : ' + fmt(G.distance(points[0], points[1])) + ' (contrôle ; précision de la tablette inconnue)');
      }
    } else if (mode === 'fil') {
      points.push(p); sphere(p, 0xfacc15, objetsFil);
      if (points.length === 2) {
        const h = nombre('ar-hauteur'), r = nombre('ar-rayon');
        const f = G.filVirtuel(points[0], points[1], h);
        if (!f) { info(h ? 'Points trop proches : au moins 0,5 m d’écart.' : 'Indiquer la hauteur du fil.'); points = []; return; }
        fil = f; filInfo = { hauteur: h, rayon: r };
        // Linie über beide Punkte hinaus verlängern (der Draht läuft weiter)
        const ext = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k });
        const d = ext(f.fin, f.debut, 1 + 15 / f.longueur), e = ext(f.debut, f.fin, 1 + 15 / f.longueur);
        cylindre(d, e, 0.02, 0xf97316, 1);
        if (r) cylindre(d, e, r, 0xef4444, 0.18);
        info('Fil virtuel posé à ' + fmt(h) + (r ? ', zone de ' + fmt(r) : ', sans zone (rayon non indiqué)') + '. Choisir « Distance au fil ».');
        points = [];
      }
    } else {
      if (objetsMesure.length) effaceMesures();
      if (!fil) { info('Poser d’abord le fil.'); return; }
      const d = G.distanceAuFil(p, fil), r = nombre('ar-rayon'), dedans = G.dansZone(d, r);
      sphere(p, dedans ? 0xef4444 : 0x60a5fa);
      derniereDistance = d;
      info('Distance au fil : ' + fmt(d) + (dedans === null ? '' : dedans ? ' – DANS LA ZONE' : ' – hors de la zone') + ' (précision inconnue)');
      $('ar-reprendre').disabled = false;
    }
  }

  async function demarre() {
    if (demarrage || session) return;
    demarrage = true; $('ar-demarrer').disabled = true;
    try { await lance(); } finally { demarrage = false; $('ar-demarrer').disabled = false; }
  }

  function finSession() {
    $('ar-overlay').hidden = true; hitSource = null; session = null; dernierHit = null;
    if (renderer) { renderer.domElement.style.display = 'none'; renderer.setAnimationLoop(null); }
    nettoie();
  }

  async function lance() {
    try { THREE = await chargeThree(); } catch (e) { info('Impossible de charger la 3D.'); return; }
    if (!renderer) {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setPixelRatio(window.devicePixelRatio);
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType('local');
      renderer.domElement.className = 'ar-canvas';
      renderer.domElement.style.display = 'none';
      doc.body.appendChild(renderer.domElement);
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.01, 200);
      reticle = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.08, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      reticle.matrixAutoUpdate = false; reticle.visible = false; scene.add(reticle);
    }
    const overlay = $('ar-overlay');
    try {
      session = await window.navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay'], domOverlay: { root: overlay } });
    } catch (e) { info('Le mode AR n’a pas pu démarrer : ' + (e && e.message ? e.message : 'refusé')); return; }
    session.addEventListener('end', finSession);
    try {
      if (!session.domOverlayState) throw new Error('pas de superposition (dom-overlay) : boutons indisponibles');
      overlay.hidden = false;
      renderer.domElement.style.display = 'block';
      await renderer.xr.setSession(session);
      const viewer = await session.requestReferenceSpace('viewer');
      hitSource = await session.requestHitTestSource({ space: viewer });
      session.addEventListener('select', surTouche);
    } catch (e) {
      const s = session;
      finSession();
      if (s) { try { await s.end(); } catch (x) { /* schon beendet */ } }
      info('Le mode AR n’a pas pu démarrer : ' + (e && e.message ? e.message : 'erreur'));
      return;
    }
    choisisMode('mesurer');
    renderer.setAnimationLoop((t, frame) => {
      if (frame && hitSource) {
        const ref = renderer.xr.getReferenceSpace(), res = frame.getHitTestResults(hitSource);
        const pose = res.length ? res[0].getPose(ref) : null;
        reticle.visible = !!pose;
        if (pose) {
          reticle.matrix.fromArray(pose.transform.matrix);
          const q = pose.transform.position; dernierHit = { x: q.x, y: q.y, z: q.z };
        } else dernierHit = null;
      }
      renderer.render(scene, camera);
    });
  }

  async function verifie() {
    const bloc = $('ar-etat'), bouton = $('ar-demarrer');
    bouton.hidden = true;
    if (!window.isSecureContext) { bloc.textContent = 'Le mode AR demande une adresse sécurisée (https).'; return; }
    let ok = false;
    try { ok = !!(window.navigator.xr && await window.navigator.xr.isSessionSupported('immersive-ar')); } catch (e) { ok = false; }
    if (!ok) { bloc.textContent = 'Mode AR indisponible sur cet appareil. Il faut une tablette ou un téléphone Android avec Chrome et les services ARCore.'; return; }
    bloc.textContent = 'Mode AR disponible.';
    bouton.hidden = false;
  }

  function init() {
    if (!$('ar-demarrer')) return;
    $('ar-hauteur').value = String(G.PROPOSITIONS.hauteurFil.valeur).replace('.', ',');
    $('ar-hauteur-aide').textContent = G.PROPOSITIONS.hauteurFil.texte;
    const liste = $('ar-zones');
    G.propositionsZones(App.reglesEnvironnement).forEach(z => {
      const b = doc.createElement('button'); b.type = 'button'; b.textContent = z.texte;
      b.addEventListener('click', () => { $('ar-rayon').value = String(z.valeur).replace('.', ','); });
      liste.appendChild(b);
    });
    $('ar-demarrer').addEventListener('click', demarre);
    $('ar-mode-mesurer').addEventListener('click', () => choisisMode('mesurer'));
    $('ar-mode-fil').addEventListener('click', () => { nettoie(); choisisMode('fil'); });
    $('ar-mode-distance').addEventListener('click', () => choisisMode('distance'));
    $('ar-effacer').addEventListener('click', () => { if (mode === 'fil') nettoie(); else effaceMesures(); choisisMode(mode); });
    $('ar-quitter').addEventListener('click', () => { if (session) session.end(); });
    $('ar-reprendre').addEventListener('click', () => {
      if (derniereDistance === null) return;
      const note = 'AR : distance à un fil virtuel droit (sans zigzag ni flèche), hauteur ' + fmt(filInfo.hauteur) +
        ' au-dessus du rail' + (filInfo.rayon ? ', zone ' + fmt(filInfo.rayon) : '') + ', précision de la tablette inconnue.';
      if (!App.terrainUi.appliqueMesure('distance', Math.round(derniereDistance * 100) / 100, 'Q2-telephone', note)) {
        info('Non repris : choisir d’abord un type de danger avec une distance (quitter le mode AR).');
        return;
      }
      info('Distance reprise dans le relevé. Indiquer l’incertitude dans « Mesures » (fil virtuel et précision compris).');
    });
    // Tippen auf Bedienelemente der Überlagerung darf keinen Punkt setzen
    $('ar-overlay').addEventListener('beforexrselect', (e) => {
      if (e.target && e.target.closest && e.target.closest('.ar-barre')) e.preventDefault();
    });
    verifie();
  }
  init();
})(window);
