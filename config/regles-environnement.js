/* ══════════════════════════════════════════════════════════════════════
   config/regles-environnement.js — Regeln für die Foto-App « Relevé terrain »
   (terrain.html, app/terrain.js). Konzept: docs/3d/environnement-chantier-photos.md

   Grundsatz: KEIN Fachwert wird geraten. Jeder Wert hat `valeur` (Zahl oder null), `etat` und `source`:
     etat 'A_FOURNIR'  Wert fehlt, der Fachverantwortliche liefert ihn nach. Eine Regel mit fehlendem Grenzwert ergibt immer
                       « non évaluable », nie « hors limite ».
     etat 'PROVISOIRE' mündliche Angabe, genaue Regel folgt. Die App zeigt « règle provisoire ».
     etat 'SOURCE'     belegter Wert (Quelle in `source`).
   Version erhöhen, sobald ein Wert eingetragen wird: die Version steht in jedem gespeicherten Relevé.
   Diese Datei wird mit der App öffentlich (GitHub Pages) ausgeliefert: keine Namen, keine internen Daten.
   ══════════════════════════════════════════════════════════════════════ */
(function (window) {
  'use strict';
  const App = window.App = window.App || {};
  const fehlt = (texte) => ({ valeur: null, etat: 'A_FOURNIR', source: '', texte: texte });

  App.reglesEnvironnement = {
    version: '0',
    regles: {
      vegetation: {
        texte: 'Distance entre végétation et éléments sous tension',
        valeurs: {
          limite: fehlt('Distance minimale entre végétation et éléments sous tension (m)'),
          marge: fehlt('Marge de croissance jusqu’à la prochaine taille (m)')
        }
      },
      echafaudage: {
        texte: 'Échafaudage près des fils (tunnel, pont, ouvrage)',
        valeurs: {
          // Mündliche Angabe des Fachverantwortlichen 2026-12-05: bis 0,5 m nur bei vollständig dichtem Gerüst, kein Wassertropfen.
          limiteEtanche: { valeur: 0.5, etat: 'PROVISOIRE', source: 'indication orale du 5 décembre 2026 – règle exacte à fournir',
            texte: 'Approche admise avec échafaudage entièrement fermé et étanche (m)' },
          limite: fehlt('Distance sans échafaudage étanche (m)'),
          marge: fehlt('Marge d’alerte (m)')
        }
      },
      retour: {
        texte: 'Câble qui ramène le courant aux rails (retour du courant)',
        valeurs: {
          limite: fehlt('Distance de travail autour d’un raccordement de retour (m)'),
          marge: fehlt('Marge d’alerte (m)')
        }
      },
      distance: {
        texte: 'Distance générale aux éléments sous tension',
        valeurs: {
          limite: fehlt('Distance minimale pour ce type de danger (m)'),
          marge: fehlt('Marge d’alerte (m)')
        }
      }
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
