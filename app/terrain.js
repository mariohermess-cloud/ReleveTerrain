/* ══════════════════════════════════════════════════════════════════════
   app/terrain.js — Rechenkern der Foto-App « Relevé terrain » (terrain.html)

   REIN: kein DOM, kein Netz. Gefahrenkatalog, Hinweise und Nachfoto-Wünsche, Bewertung eines Relevés
   (« constat ») mit den Regeln aus config/regles-environnement.js, Bildqualität aus Graustufen, Pfade im Repo.
   Konzept: docs/3d/environnement-chantier-photos.md (Kapitel 3–6).

   Sicherheitsregeln der Bewertung (nicht abschwächen):
   - Es gibt KEIN Ergebnis « sûr ». Bestes Ergebnis: 'hors-limite-connue'.
   - Fehlender Grenzwert (A_FOURNIR), fehlende Distanz oder fehlende Unsicherheit → 'non-evaluable'.
   - Gerechnet wird vorsichtig: Distanz MINUS Unsicherheit.
   - Eine reine Schätzung (Q0) kann nur 'danger' ergeben, nie 'hors-limite-connue'.
   - Rangfolge beim Zusammenfassen: danger > attention > non-evaluable > hors-limite-connue.
   ══════════════════════════════════════════════════════════════════════ */
(function (window) {
  'use strict';
  const App = window.App = window.App || {};

  const RESULTATS = {
    'danger': { rang: 3, texte: 'Danger' },
    'attention': { rang: 2, texte: 'Attention' },
    'non-evaluable': { rang: 1, texte: 'Non évaluable' },
    'hors-limite-connue': { rang: 0, texte: 'Hors des limites connues (pas une autorisation)' }
  };

  const METHODES = [
    { cle: 'Q0-estimation', texte: 'Estimation à l’œil', q: 0 },
    { cle: 'Q1-reference', texte: 'Référence dans la photo (rails, mât, fil)', q: 1 },
    { cle: 'Q2-telephone', texte: 'Mesure de profondeur du téléphone', q: 2 },
    { cle: 'Q3-photogrammetrie', texte: 'Plusieurs photos (calcul au poste)', q: 3 },
    { cle: 'Q4-nuage', texte: 'Nuage de points ou relevé laser', q: 4 }
  ];

  // Häufige Nachfotos. `pflicht` = für die Beurteilung nötig.
  const PHOTO_VUE = { cle: 'vue-voie', texte: 'Vue le long de la voie, de loin, depuis un endroit sûr', pflicht: true };
  const PHOTO_COTE = { cle: 'cote', texte: 'Vue de côté, perpendiculaire à la voie, avec un mât ou les rails dans l’image (échelle)', pflicht: true };

  // Fragen: si_oui = Wirkung der Antwort « oui » ('danger' | 'attention'); « je ne sais pas » fordert `photo` an.
  const CATEGORIES = [
    {
      cle: 'vegetation', texte: 'Arbre ou branche près de la caténaire', regle: 'vegetation',
      aide: 'Arbres, branches, haies ou buissons près des fils.',
      photos: [PHOTO_VUE, PHOTO_COTE,
        { cle: 'pied', texte: 'Pied de l’arbre avec la voie (distance au sol)', pflicht: true },
        { cle: 'cime', texte: 'Cime de l’arbre avec un mât dans l’image (hauteur)', pflicht: false }],
      questions: [
        { cle: 'feuillage-zone', texte: 'Des feuilles ou branches sont-elles près des fils ?', si_oui: 'attention', photo: 'Gros plan des branches les plus proches des fils' },
        { cle: 'branche-dessus', texte: 'Une branche passe-t-elle au-dessus des fils ?', si_oui: 'danger', photo: 'Vue de dessous vers la branche et les fils' },
        { cle: 'penche', texte: 'L’arbre penche-t-il vers la voie ?', si_oui: 'attention', photo: 'Arbre entier, de côté' },
        { cle: 'mort', texte: 'L’arbre est-il mort, sec ou abîmé ?', si_oui: 'attention', photo: 'Tronc et cime en gros plan' }
      ],
      mesures: ['distance', 'hauteur', 'distancePied']
    },
    {
      cle: 'echafaudage', texte: 'Échafaudage près des fils (tunnel, pont, ouvrage)', regle: 'echafaudage',
      aide: 'Échafaudage, plateforme ou bâche près des fils, surtout dans un tunnel.',
      photos: [
        { cle: 'ensemble', texte: 'Vue d’ensemble de l’ouvrage et de l’échafaudage', pflicht: true },
        { cle: 'plancher', texte: 'Gros plan du plancher (joints, ouvertures)', pflicht: true },
        { cle: 'jonction', texte: 'Jonction entre échafaudage et voûte ou paroi', pflicht: true },
        { cle: 'ecart', texte: 'Écart entre plancher et fil, avec une référence d’échelle', pflicht: true }],
      questions: [
        { cle: 'ouverture', texte: 'Voit-on des ouvertures dans le plancher ou les parois ?', si_oui: 'danger', photo: 'Gros plan de chaque ouverture' },
        { cle: 'eau', texte: 'Y a-t-il des traces d’eau ou des gouttes à la voûte ?', si_oui: 'danger', photo: 'Voûte au-dessus de l’échafaudage' },
        { cle: 'bache', texte: 'Une bâche ou un objet léger peut-il toucher les fils ?', si_oui: 'danger', photo: 'Fixations de la bâche' }
      ],
      mesures: ['distance'], etats: ['etanche']
    },
    {
      cle: 'retour', texte: 'Câble qui ramène le courant aux rails (retour du courant)', regle: 'retour', prioritaire: true,
      aide: 'Câble entre rail et mât, poste ou autre voie. Un retour coupé est très dangereux : à éviter absolument.',
      photos: [
        { cle: 'raccord', texte: 'Gros plan du raccordement au rail', pflicht: true },
        { cle: 'parcours', texte: 'Parcours du câble jusqu’à son autre bout', pflicht: true },
        { cle: 'zone', texte: 'Zone de travail prévue autour du câble', pflicht: true }],
      questions: [
        { cle: 'arrache', texte: 'Le câble est-il arraché, coupé ou pendant ?', si_oui: 'danger', photo: 'Les deux bouts du câble' },
        { cle: 'abime', texte: 'Le câble est-il écrasé ou très rouillé ?', si_oui: 'danger', photo: 'Gros plan de l’endroit abîmé' },
        { cle: 'fouille', texte: 'Le câble est-il dans la zone où un engin va creuser ou rouler ?', si_oui: 'danger', photo: 'Zone de travail avec le câble' },
        { cle: 'rail-coupe', texte: 'Un rail va-t-il être coupé ou démonté près d’ici ?', si_oui: 'danger', photo: 'Rail concerné et câbles autour' }
      ],
      mesures: ['distance']
    }
  ];

  // Weitere Alltagsgefahren (Konzept 5.4): einheitliche Erfassung, Regel « distance » (alle Werte offen).
  const AUTRES = [
    ['ligne-tiers', 'Ligne électrique d’un tiers qui croise ou longe la voie'],
    ['feeder', 'Feeder ou fil de terre en haut des mâts'],
    ['metal-long', 'Long objet en métal le long de la voie (rails déposés, clôture, câble au sol)'],
    ['piece-longue', 'Pièce longue portée sous les fils (barre, perche, tube, rail levé)'],
    ['engin-tiers', 'Engin d’un tiers près de la voie (grue, benne levée, pompe à béton, nacelle)'],
    ['eau', 'Jet d’eau près des fils (lavage, lance d’incendie, arrosage)'],
    ['ouvrage', 'Toit de quai, marquise, passerelle ou pont au-dessus ou à côté des fils'],
    ['personne-hauteur', 'Personne sur un wagon, un engin ou un toit sous les fils'],
    ['sectionnement', 'Coupure de la caténaire (isolateur, zone neutre) près du travail'],
    ['defaut', 'Mât, console, isolateur ou fil abîmé'],
    ['armoire', 'Câbles de chauffage d’aiguilles, transformateur ou armoire au bord de la voie'],
    ['terre', 'Mise à la terre manquante ou mal posée'],
    ['feu', 'Feu, fumée ou brûlage près de la ligne'],
    ['objet', 'Objet accroché aux fils (bâche, ballon, branche, nid)']
  ];
  AUTRES.forEach(([cle, texte]) => CATEGORIES.push({
    cle: cle, texte: texte, regle: 'distance', aide: '',
    photos: [PHOTO_VUE, PHOTO_COTE],
    questions: [{ cle: 'proche', texte: 'Est-ce près des fils ou de la zone de travail ?', si_oui: 'attention', photo: 'Vue montrant l’objet et les fils ensemble' }],
    mesures: ['distance']
  }));

  const MESURES = {
    distance: { texte: 'Distance à l’élément sous tension le plus proche', unite: 'm' },
    hauteur: { texte: 'Hauteur de l’arbre', unite: 'm' },
    distancePied: { texte: 'Distance du pied de l’arbre à l’élément sous tension (à plat)', unite: 'm' }
  };

  const categorie = (cle) => CATEGORIES.find(c => c.cle === cle) || null;
  const endlich = (x) => typeof x === 'number' && isFinite(x);
  const pire = (a, b) => (RESULTATS[a].rang >= RESULTATS[b].rang ? a : b);

  /** Leeres Relevé. */
  function nouveauConstat(o) {
    o = o || {};
    return {
      format: 'releve-terrain/1',
      categorie: o.categorie || '',
      lieu: { ligne: o.ligne || '', voie: o.voie || '', mat: o.mat || '', gps: o.gps || null, remarque: '' },
      reponses: {},      // cle → 'oui' | 'non' | 'nsp'
      mesures: {},       // cle → { valeur, incertitude, methode }
      etat: {},          // etanche → true | false | null
      photos: [],        // { cle, fichier, qualite }
      photosRefusees: [], // cle der Fotos « non prise – danger »
      date: o.date || '',
      auteur: o.auteur || ''
    };
  }

  /** Mesure lesen; liefert null bei unbrauchbaren Angaben. */
  function mesure(constat, cle) {
    const m = constat && constat.mesures && constat.mesures[cle];
    if (!m || !endlich(m.valeur)) return null;
    const meth = METHODES.find(x => x.cle === m.methode);
    return { valeur: m.valeur, incertitude: endlich(m.incertitude) && m.incertitude >= 0 ? m.incertitude : null, q: meth ? meth.q : null };
  }

  /** Vergleich einer Distanz mit Grenzwert und Marge. Liefert { resultat, raison }. */
  function compareDistance(m, limite, marge, nomLimite) {
    if (!limite || !endlich(limite.valeur)) return { resultat: 'non-evaluable', raison: 'Valeur à fournir : ' + (limite ? limite.texte : nomLimite) };
    if (!m) return { resultat: 'non-evaluable', raison: 'Distance non mesurée' };
    if (m.incertitude === null) return { resultat: 'non-evaluable', raison: 'Incertitude de la distance inconnue' };
    if (m.q === null) return { resultat: 'non-evaluable', raison: 'Méthode de mesure non indiquée' };
    if (m.incertitude === 0 && m.q <= 2) return { resultat: 'non-evaluable', raison: 'Incertitude nulle peu crédible pour cette méthode : l’indiquer' };
    const d = m.valeur - m.incertitude;
    const provisoire = limite.etat === 'PROVISOIRE' ? ' (règle provisoire)' : '';
    if (d < limite.valeur) return { resultat: 'danger', raison: 'Distance prudente ' + arrondi(d) + ' m < ' + limite.valeur + ' m' + provisoire };
    if (m.q === 0) return { resultat: 'non-evaluable', raison: 'Estimation à l’œil seulement : mesurer avec une référence' };
    if (!marge || !endlich(marge.valeur)) {
      return { resultat: 'non-evaluable', raison: 'Distance prudente ' + arrondi(d) + ' m ≥ ' + limite.valeur + ' m' + provisoire + ', mais valeur à fournir : ' + (marge ? marge.texte : 'marge') };
    }
    if (d < limite.valeur + marge.valeur) {
      return { resultat: 'attention', raison: 'Distance prudente ' + arrondi(d) + ' m proche de la limite' + provisoire };
    }
    return { resultat: 'hors-limite-connue', raison: 'Distance prudente ' + arrondi(d) + ' m ≥ ' + limite.valeur + ' m' + provisoire };
  }

  const arrondi = (x) => Math.round(x * 100) / 100;

  /**
   * Bewertung eines Relevés. Liefert { resultat, texte, raisons[], alertes[], version }.
   * alertes: { niveau, texte } für die Anzeige auf dem Handy.
   */
  function evalue(constat, regles) {
    const cat = categorie(constat && constat.categorie);
    const version = regles && regles.version || '';
    if (!cat) return { resultat: 'non-evaluable', texte: RESULTATS['non-evaluable'].texte, raisons: ['Type de danger non choisi'], alertes: [], version };
    const regle = regles && regles.regles && regles.regles[cat.regle];
    const raisons = [], alertes = [];
    let res = 'hors-limite-connue';

    // 1. Antworten auf die Fragen
    cat.questions.forEach(q => {
      const r = constat.reponses && constat.reponses[q.cle];
      if (r === 'oui') { res = pire(res, q.si_oui); alertes.push({ niveau: q.si_oui, texte: 'Réponse « oui » : ' + q.texte }); }
      if (r !== 'oui' && r !== 'non') res = pire(res, 'non-evaluable');
    });
    if (cat.questions.some(q => !constat.reponses || (constat.reponses[q.cle] !== 'oui' && constat.reponses[q.cle] !== 'non'))) {
      raisons.push('Questions sans réponse claire');
    }

    // 2. Distance zum spannungsführenden Teil
    const vals = regle ? regle.valeurs : {};
    let limite = vals.limite, nom = 'limite';
    if (cat.cle === 'echafaudage') {
      const et = constat.etat && constat.etat.etanche;
      if (et === true) { limite = vals.limiteEtanche; nom = 'limiteEtanche'; }
      else if (et !== false) { raisons.push('Étanchéité de l’échafaudage non confirmée'); }
      if (et === true && limite && limite.etat === 'PROVISOIRE') alertes.push({ niveau: 'attention', texte: 'Règle provisoire : approche jusqu’à ' + limite.valeur + ' m seulement si l’échafaudage est entièrement étanche' });
    }
    const cmp = compareDistance(mesure(constat, 'distance'), limite, vals.marge, nom);
    res = pire(res, cmp.resultat); raisons.push(cmp.raison);
    if (cmp.resultat === 'danger') alertes.push({ niveau: 'danger', texte: cmp.raison });

    // 3. Vegetation: Sturzzone (rein geometrisch, vorsichtig: Höhe + Unsicherheit gegen Abstand − Unsicherheit)
    if (cat.cle === 'vegetation') {
      const h = mesure(constat, 'hauteur'), p = mesure(constat, 'distancePied');
      const utilisable = h && p && h.incertitude !== null && p.incertitude !== null && h.q !== null && p.q !== null;
      if (utilisable && h.valeur + h.incertitude >= p.valeur - p.incertitude) {
        res = pire(res, 'attention');
        alertes.push({ niveau: 'attention', texte: 'En tombant, l’arbre pourrait atteindre la caténaire (contrôle géométrique ; règle CFL à fournir)' });
      } else if (!utilisable) {
        res = pire(res, 'non-evaluable');
        raisons.push('Hauteur ou distance du pied manquante (avec incertitude et méthode) : zone de chute non contrôlée');
      } else if (h.q === 0 || p.q === 0) {
        res = pire(res, 'non-evaluable');
        raisons.push('Zone de chute estimée à l’œil seulement : mesurer avec une référence');
      }
    }

    // 4. Fehlende oder abgelehnte Pflichtfotos: keine Entwarnung
    const pflichtFehlt = cat.photos.some(p => p.pflicht && !(constat.photos || []).some(x => x.cle === p.cle && x.qualite && x.qualite.ok));
    if (pflichtFehlt) { res = pire(res, 'non-evaluable'); raisons.push('Photos obligatoires manquantes, refusées ou de mauvaise qualité'); }

    if (cat.prioritaire && res !== 'hors-limite-connue') {
      alertes.unshift({ niveau: 'danger', texte: 'Retour du courant : ne jamais couper, arracher ou démonter sans la mesure prévue' });
    }
    alertes.sort((a, b) => RESULTATS[b.niveau].rang - RESULTATS[a.niveau].rang);
    return { resultat: res, texte: RESULTATS[res].texte, raisons, alertes, version };
  }

  /** Fotos, die noch fehlen. Liefert [{ cle, texte, pflicht, raison }]. */
  function photosManquantes(constat) {
    const cat = categorie(constat && constat.categorie);
    if (!cat) return [];
    const da = new Set((constat.photos || []).map(p => p.cle));
    const refus = new Set(constat.photosRefusees || []);
    const liste = [];
    cat.photos.forEach(p => {
      if (!da.has(p.cle) && !refus.has(p.cle)) liste.push({ cle: p.cle, texte: p.texte, pflicht: p.pflicht, raison: 'liste' });
    });
    (constat.photos || []).forEach(p => {
      if (p.qualite && !p.qualite.ok) liste.push({ cle: p.cle, texte: 'Reprendre : ' + texte(cat, p.cle), pflicht: true, raison: 'qualite', problemes: p.qualite.problemes });
    });
    cat.questions.forEach(q => {
      const r = constat.reponses && constat.reponses[q.cle];
      if (r === 'nsp' || r === 'oui') {
        const cle = 'q-' + q.cle;
        if (!da.has(cle) && !refus.has(cle)) liste.push({ cle: cle, texte: q.photo, pflicht: r === 'oui', raison: r === 'oui' ? 'indice' : 'doute' });
      }
    });
    const d = mesure(constat, 'distance');
    if (d && d.q === 0 && !da.has('cote') && !refus.has('cote')) {
      if (!liste.some(x => x.cle === 'cote')) liste.push({ cle: 'cote', texte: PHOTO_COTE.texte, pflicht: true, raison: 'mesure' });
    }
    return liste;
  }

  function texte(cat, cle) {
    const p = cat.photos.find(x => x.cle === cle);
    if (p) return p.texte;
    const q = cat.questions.find(x => 'q-' + x.cle === cle);
    return q ? q.photo : cle;
  }

  /**
   * Bildqualität aus Graustufen (Werte 0…255, Breite b, Höhe h, ein Wert je Pixel).
   * Schwellen sind Erfahrungswerte der App (keine Fachwerte) und auf den ersten Relevés zu prüfen.
   */
  const QUALITE = { sombre: 45, clair: 225, contraste: 18, nettete: 60 };
  function qualiteImage(gris, b, h) {
    const n = b * h;
    if (!gris || n < 16 || gris.length < n) return { ok: false, problemes: ['Image illisible'], mesures: {} };
    let s = 0, s2 = 0;
    for (let i = 0; i < n; i++) { s += gris[i]; s2 += gris[i] * gris[i]; }
    const moy = s / n, ecart = Math.sqrt(Math.max(0, s2 / n - moy * moy));
    // Laplace-Varianz als Schärfemaß
    let l = 0, l2 = 0, m = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < b - 1; x++) {
      const i = y * b + x;
      const v = 4 * gris[i] - gris[i - 1] - gris[i + 1] - gris[i - b] - gris[i + b];
      l += v; l2 += v * v; m++;
    }
    const nettete = m ? l2 / m - (l / m) * (l / m) : 0;
    const problemes = [];
    if (moy < QUALITE.sombre) problemes.push('Photo trop sombre');
    if (moy > QUALITE.clair) problemes.push('Photo trop claire ou contre-jour');
    if (ecart < QUALITE.contraste) problemes.push('Photo sans contraste');
    if (nettete < QUALITE.nettete) problemes.push('Photo floue');
    return { ok: problemes.length === 0, problemes, mesures: { luminosite: arrondi(moy), contraste: arrondi(ecart), nettete: arrondi(nettete) } };
  }

  /** Ordnername-Teil: nur Buchstaben, Ziffern, Punkt, Strich, Unterstrich. */
  function segment(x, defaut) {
    const s = String(x == null ? '' : x).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/\.{2,}/g, '.').replace(/^[-.]+|[-.]+$/g, '').slice(0, 40).replace(/[-.]+$/, '');
    return s || defaut;
  }

  /** Ordner des Relevés im Repo: releves/<ligne>/<mat>/<date>_<categorie>_<id>/ */
  function dossier(constat, id) {
    const l = constat.lieu || {};
    const date = segment(String(constat.date || '').slice(0, 10), 'sans-date');
    return 'releves/' + segment(l.ligne, 'sans-ligne') + '/' + segment(l.mat, 'sans-mat') + '/' +
      date + '_' + segment(constat.categorie, 'sans-type') + '_' + segment(id, 'x');
  }

  /** Prüft, ob ein Relevé gespeichert werden kann. Liefert Liste der Fehltexte (leer = ok). */
  function manques(constat) {
    const f = [];
    if (!categorie(constat && constat.categorie)) f.push('Choisir le type de danger');
    const l = (constat && constat.lieu) || {};
    if (!l.ligne && !l.gps) f.push('Indiquer la ligne ou la position GPS');
    if (!l.mat && !l.gps) f.push('Indiquer le mât ou la position GPS');
    if (!constat || !(constat.photos || []).length) f.push('Prendre au moins une photo');
    return f;
  }

  App.terrain = { RESULTATS, METHODES, CATEGORIES, MESURES, QUALITE, categorie, nouveauConstat, evalue, photosManquantes, qualiteImage, dossier, segment, manques };
})(typeof window !== 'undefined' ? window : globalThis);
