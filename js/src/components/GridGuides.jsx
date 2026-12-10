import React from 'react';
import { GRID_LINE_COLOR } from '../lib/constants';
import { Box } from '../lib/host';

/* ------------------------------------------------------------------ */
/* Grille verticale du corps du Gantt                                  */
/* ------------------------------------------------------------------ */

/* Une seule famille de traits, prolongée **jusque dans les lignes de DAG** : avant, la grille
   s'arrêtait dans le bandeau d'échelle (30 px) et l'œil ne pouvait suivre aucune colonne d'un bout à
   l'autre.

   Volontairement **les seuls crans de 4 h calés sur minuit local** (0, 4, 8, 12, 16, 20 h) : les
   graduations de l'axe ont été essayées dans le corps et le résultat faisait « trop de traits » — un
   plan 24 h en décale une douzaine de plus, toutes bleues sur le même fond, et plus aucune ne se
   lisait comme un repère. L'axe du haut garde ses graduations étiquetées, le corps ne garde que les
   heures que l'on cherche (« où est midi ? »), y compris quand la journée se coupe à 19 h.

   `marks` vient du conteneur, **sans** le dédoublonnage contre les graduations : celui-ci est propre à
   l'axe (deux traits superposés y feraient du bruit) et, appliqué ici, il effacerait les six heures
   rondes dès que la borne de journée tombe sur une graduation — journée calendaire, donc.

   La couleur est un token du thème (`border.emphasized`, voir `constants.js`) et **jamais** un hex :
   le gray.50 d'avant rendait ces traits inexistants sur fond blanc, un hex « #ccc » serait invisible
   en thème sombre.

   `data-gk-grid` : marqueur de test (à ne pas confondre avec `data-gk`, qui désigne les **barres**). */
export const GridGuides = ({ marks = [] }) => (
  <>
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
