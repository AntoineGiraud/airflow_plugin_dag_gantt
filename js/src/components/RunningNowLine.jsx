import React from 'react';
import { Box } from '../lib/host';

/** Ligne « maintenant » : 2 px de la couleur d'un run en cours, de bout en bout de la fenêtre.

    Le bandeau d'échelle et le corps du graphique dessinent **ce** composant, pas deux copies : deux
    traits qui divergeraient d'épaisseur ou de teinte feraient deux lignes « maintenant » différentes
    pour un seul instant. */
export const RunningNowLine = ({ now, windowStart, windowSpan }) =>
  now >= windowStart && now <= windowStart + windowSpan ? (
    <Box
      position="absolute"
      left={`${((now - windowStart) / windowSpan) * 100}%`}
      top={0}
      bottom={0}
      borderLeftWidth="2px"
      borderColor="running.solid"
    />
  ) : null;
