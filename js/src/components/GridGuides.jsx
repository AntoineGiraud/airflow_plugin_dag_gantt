import React from 'react';
import { GRID_LINE_COLOR } from '../lib/constants';
import { Box } from '../lib/host';

/* ------------------------------------------------------------------ */
/* Grille verticale du corps du Gantt                                  */
/* ------------------------------------------------------------------ */

/* Deux familles de traits, prolongées **jusque dans les lignes de DAG** : avant, elles s'arrêtaient
   dans le bandeau d'échelle (30 px) et l'œil ne pouvait suivre aucune colonne d'un bout à l'autre.

   - `ticks` : les graduations **étiquetées** de l'axe, en trait continu — on descend depuis
     l'étiquette pour dater une barre ;
   - `marks` : les crans de 4 h alignés sur **minuit local** (0, 4, 8, 12, 16, 20 h), en pointillé —
     les heures que l'on cherche (« où est midi ? »), qui ne coïncident pas avec les graduations
     quand la journée se coupe à 19 h.

   Les positions `pct` viennent déjà de `buildTicks` / `buildMarks` : ce composant ne calcule rien.
   La couleur est un token du thème (`border.emphasized`, voir `constants.js`) et **jamais** un hex :
   le gray.50 d'avant rendait ces traits inexistants sur fond blanc, un hex « #ccc » serait invisible
   en thème sombre.

   `data-gk-grid` : marqueur de test (à ne pas confondre avec `data-gk`, qui désigne les **barres**). */
export const GridGuides = ({ ticks = [], marks = [] }) => (
  <>
    {ticks.map((t) => (
      <Box
        key={`grid-${t.t}`}
        data-gk-grid="tick"
        position="absolute"
        left={`${t.pct}%`}
        top={0}
        bottom={0}
        borderLeftWidth="1px"
        borderLeftColor={GRID_LINE_COLOR}
      />
    ))}
    {marks.map((m) => (
      <Box
        key={`grid-mark-${m.t}`}
        data-gk-grid="mark"
        position="absolute"
        left={`${m.pct}%`}
        top={0}
        bottom={0}
        borderLeftWidth="1px"
        borderLeftStyle="dashed"
        borderLeftColor={GRID_LINE_COLOR}
      />
    ))}
  </>
);
