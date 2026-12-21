/* ══════════════════════════════════════════════════════════════════════
   app/terrain-ar.js — Geometrie-Kern der Foto-App « Relevé terrain »
   (AR-Modus Android/WebXR UND Referenzskala im Foto-Modus ohne AR, z. B. iPad).

   REIN: kein DOM, kein three.js. Punkte sind { x, y, z } in Metern im lokalen WebXR-Raum (y nach oben).
   - distance(a, b): Abstand zweier angetippter Punkte.
   - filVirtuel(p1, p2, hauteur): zwei Bodenpunkte auf der Gleisachse unter dem Fahrdraht → virtueller Fahrdraht
     in `hauteur` über dem Boden (gerade Linie, ohne Zickzack und Durchhang; nur Anschauung).
   - distanceAuFil(p, fil): kürzester Abstand eines Punktes (Ast, Gerüst, Kabel) zum virtuellen Fahrdraht.
   - dansZone(d, rayon): liegt ein Abstand innerhalb einer Schutzzone?
   - echelleReference(largeurConnueMm, pixels): mm pro Pixel für eine bekannte Länge IM BILD (z. B. Spurweite).
     Das Ergebnis trägt immer `hypothese: 'meme_plan_fuyant'` — die Skala gilt nur auf der Ebene des
     Referenzobjekts; Kontext darf die Oberfläche nicht verlieren, sobald sie die Zahl übernimmt.
   - tailleSurPlanReference(echelle, pixelsObjet): { valeurMm, hypothese } — Größe eines Objekts in px auf
     dieser Reference-Ebene. Bewusst ein Etikett-Objekt statt nackter Zahl (Kontrolle Nr. 3, Frage 3).

   Genauigkeit: Die Punkte kommen aus der Treffererkennung von ARCore bzw. aus Pixelzählung im Foto. Wie genau sie
   auf dem jeweiligen Gerät sind, ist NICHT bekannt; darum übernimmt die App eine AR-Messung nur mit Methode
   « Q2-telephone » und OHNE Unsicherheit. Die Unsicherheit trägt der Nutzer selbst ein (sonst bleibt die
   Bewertung « non évaluable »). Referenzskala = eigene Qualitätsstufe (« estimate sur référence », Q1-artig):
   ohne Pixelangabe für die bekannte Länge bleibt das Ergebnis « non évaluable ». Anzeige grob runden
   (z. B. auf cm mit « ≈ »), damit keine Scheingenauigkeit entsteht — die Spurweite aus PROPOSITIONS ist ein NORMWERTE-Nennmass, keine Messung;
   in Bögen kommt Spurerweiterung hinzu, die Messung gilt zwischen Innenkanten der Schienenköpfe und nur bei
   gleicher Tiefe wie das Objekt (bei senkrechten Objekten zusätzlich Linsenverzeichnung/Neigung).
   ══════════════════════════════════════════════════════════════════════ */
(function (window) {
  'use strict';
  const App = window.App = window.App || {};
  const endlich = (x) => typeof x === 'number' && isFinite(x);
  const point = (p) => !!p && endlich(p.x) && endlich(p.y) && endlich(p.z);

  // Kennzeichnung, dass jede Skala-/Größenangabe nur auf der Reference-Ebene gilt.
  const HYPOTHESE_PLAN = 'meme_plan_fuyant';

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

  // Referenzskala im Foto-Modus ohne AR (iPad/Quick-Look-Pfad): eine IM BILD bekannte Länge fixiert
  // mm pro Pixel NUR auf der Ebene dieses Referenzobjekts. Alles damit Gemessene liegt im gleichen
  // Fluchtplan wie die Referenz — die Annahme reist mit dem Ergebnis ({ hypothese }), nicht als Kommentar.
  function echelleReference(largeurConnueMm, pixels) {
    if (!endlich(largeurConnueMm) || largeurConnueMm <= 0 || !endlich(pixels) || pixels <= 0) return null;
    return { mmParPixel: largeurConnueMm / pixels, hypothese: HYPOTHESE_PLAN };
  }

  /**
   * Größe eines Objekts in Pixeln auf der Reference-Ebene als { valeurMm, hypothese }.
   * null bei unbrauchbarer Skala oder Pixelzahl — nie eine nackte Zahl ohne Etikett.
   */
  function tailleSurPlanReference(echelle, pixelsObjet) {
    if (!echelle || !endlich(echelle.mmParPixel) || echelle.mmParPixel <= 0) return null;
    if (!endlich(pixelsObjet) || pixelsObjet <= 0) return null;
    return {
      valeurMm: echelle.mmParPixel * pixelsObjet,
      hypothese: typeof echelle.hypothese === 'string' && echelle.hypothese ? echelle.hypothese : HYPOTHESE_PLAN
    };
  }

  // Werte, die der AR-Modus vorschlägt, jeweils mit Herkunft (keine geratenen Fachwerte).
  const PROPOSITIONS = {
    hauteurFil: { valeur: 5.5, texte: 'Hauteur nominale au-dessus du rail (plan de roulement), référentiel V200 STI – souvent plus basse sous les ponts et en tunnel : mesurer ou vérifier sur place' },
    zones: [
      { valeur: 3, texte: '3 m – distance de protection des engins (consigne du projet)' }
    ],
    referenceVoie: { valeur: 1435, texte: 'Écartement nominal entre rails, mesuré entre les faces INTÉRIEURES des têtes de rail — écartement normal UIC/ISO (valeur normative — jamais mesurée dans le dépôt ; en courbe l’écartement augmente) : hypothèse A du plan de référence du mode photo, à confirmer' }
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

  App.terrainAr = { distance, filVirtuel, distanceAuFil, dansZone, echelleReference, tailleSurPlanReference, PROPOSITIONS, propositionsZones };
})(typeof window !== 'undefined' ? window : globalThis);
