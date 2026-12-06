/* ══════════════════════════════════════════════════════════════════════
   app/terrain-ar.js — Geometrie des AR-Modus der Foto-App « Relevé terrain » (Android, WebXR)

   REIN: kein DOM, kein three.js. Punkte sind { x, y, z } in Metern im lokalen WebXR-Raum (y nach oben).
   - distance(a, b): Abstand zweier angetippter Punkte.
   - filVirtuel(p1, p2, hauteur): zwei Bodenpunkte auf der Gleisachse unter dem Fahrdraht → virtueller Fahrdraht
     in `hauteur` über dem Boden (gerade Linie, ohne Zickzack und Durchhang; nur Anschauung).
   - distanceAuFil(p, fil): kürzester Abstand eines Punktes (Ast, Gerüst, Kabel) zum virtuellen Fahrdraht.
   - dansZone(d, rayon): liegt ein Abstand innerhalb einer Schutzzone?

   Genauigkeit: Die Punkte kommen aus der Treffererkennung von ARCore. Wie genau sie auf dem jeweiligen Tablet sind,
   ist NICHT bekannt; darum übernimmt die App eine AR-Messung nur mit Methode « Q2-telephone » und OHNE Unsicherheit.
   Die Unsicherheit trägt der Nutzer selbst ein (sonst bleibt die Bewertung « non évaluable »).
   ══════════════════════════════════════════════════════════════════════ */
(function (window) {
  'use strict';
  const App = window.App = window.App || {};
  const endlich = (x) => typeof x === 'number' && isFinite(x);
  const point = (p) => !!p && endlich(p.x) && endlich(p.y) && endlich(p.z);

  function distance(a, b) {
    if (!point(a) || !point(b)) return null;
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  }

  /** Virtueller Fahrdraht über zwei Bodenpunkten. null bei unbrauchbaren Angaben oder Punkten < 0,5 m auseinander. */
  function filVirtuel(p1, p2, hauteur) {
    if (!point(p1) || !point(p2) || !endlich(hauteur) || hauteur <= 0) return null;
    const waag = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    if (waag < 0.5) return null;
    return {
      debut: { x: p1.x, y: p1.y + hauteur, z: p1.z },
      fin: { x: p2.x, y: p2.y + hauteur, z: p2.z },
      hauteur: hauteur,
      longueur: Math.hypot(waag, p2.y - p1.y)
    };
  }

  /**
   * Abstand Punkt → Fahrdraht. Der Draht wird über die beiden Punkte hinaus verlängert gedacht (er läuft weiter),
   * darum Abstand zur GERADEN, nicht zur Strecke.
   */
  function distanceAuFil(p, fil) {
    if (!point(p) || !fil || !point(fil.debut) || !point(fil.fin)) return null;
    const a = fil.debut, b = fil.fin;
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const l2 = ux * ux + uy * uy + uz * uz;
    if (l2 === 0) return null;
    const t = ((p.x - a.x) * ux + (p.y - a.y) * uy + (p.z - a.z) * uz) / l2;
    return Math.hypot(p.x - (a.x + t * ux), p.y - (a.y + t * uy), p.z - (a.z + t * uz));
  }

  function dansZone(d, rayon) {
    if (!endlich(d) || !endlich(rayon) || rayon <= 0) return null;
    return d < rayon;
  }

  // Werte, die der AR-Modus vorschlägt, jeweils mit Herkunft (keine geratenen Fachwerte).
  const PROPOSITIONS = {
    hauteurFil: { valeur: 5.5, texte: 'Hauteur nominale au-dessus du rail (plan de roulement), référentiel V200 STI – souvent plus basse sous les ponts et en tunnel : mesurer ou vérifier sur place' },
    zones: [
      { valeur: 3, texte: '3 m – distance de protection des engins (consigne du projet)' }
    ]
  };

  /** Zonenvorschläge: feste Vorschläge plus die Gerüstregel direkt aus config/regles-environnement.js (bleibt aktuell). */
  function propositionsZones(regles) {
    const liste = PROPOSITIONS.zones.slice();
    const v = regles && regles.regles && regles.regles.echafaudage && regles.regles.echafaudage.valeurs.limiteEtanche;
    if (v && endlich(v.valeur)) {
      liste.push({ valeur: v.valeur, texte: String(v.valeur).replace('.', ',') + ' m – échafaudage entièrement étanche' + (v.etat === 'PROVISOIRE' ? ' (règle provisoire)' : '') });
    }
    return liste;
  }

  App.terrainAr = { distance, filVirtuel, distanceAuFil, dansZone, PROPOSITIONS, propositionsZones };
})(typeof window !== 'undefined' ? window : globalThis);
