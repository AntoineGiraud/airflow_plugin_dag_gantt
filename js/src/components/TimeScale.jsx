import React from 'react';
import { RunningNowLine } from './RunningNowLine';
import { LABEL_WIDTH, GRID_LINE_COLOR, MARK_LINE_HEIGHT, UTC_LINE_COLOR, UTC_LINE_WIDTH } from '../lib/constants';
import { Box, Flex, Text } from '../lib/host';

/* Echelle de temps : graduations + repères fixes + ligne « maintenant ».
   Le `ref` de la zone de temps vient du conteneur (c'est lui qui mesure la largeur en px
   via useChartWidth) : c'est ici qu'il est posé, puisque c'est cette zone qui sert de
   référence aux pourcentages des barres.

   Trois familles de traits, et c'est voulu qu'elles ne se ressemblent pas. Ce bandeau n'en montre
   que la tête : `ticks` et `marks` se prolongent dans les lignes de DAG via `GridGuides`, à la même
   couleur et à la même position.

   - `ticks` : la grille **étiquetée**, alignée sur la borne de journée (`buildTicks`) ;
   - `marks` : crans de 4 h sur minuit **local** (`buildMarks`) — ici une encoche haute de 5 px, un
     trait pointillé dans le corps ;
   - `utc` : minuit **UTC** tombant dans la fenêtre, en `2px fg` et **libellé**. Une ligne 2 px sans
     étiquette serait prise pour la ligne « maintenant » (déjà 2 px, en `running.solid`).

   `dayLabel` : les bornes réelles quand la journée ne tombe pas à minuit. Vide sinon, et le titre
   garde la seule date choisie. */
const pctOf = (t, windowStart, windowSpan) => ((t - windowStart) / windowSpan) * 100;

export const UtcGuides = ({ times, windowStart, windowSpan, labelled }) =>
  times.map((t) => {
    const pct = pctOf(t, windowStart, windowSpan);
    return (
      <Box
        key={`utc-${t}`}
        position="absolute"
        left={`${pct}%`}
        top={0}
        bottom={0}
        borderLeftWidth={UTC_LINE_WIDTH}
        borderLeftColor={UTC_LINE_COLOR}
      >
        {labelled && (
          <Text
            fontSize="10px"
            fontWeight="bold"
            color={UTC_LINE_COLOR}
            pl={1}
            whiteSpace="nowrap"
            mt="16px"
          >
            00h UTC
          </Text>
        )}
      </Box>
    );
  });

export const TimeScale = ({
  date,
  dayLabel,
  ticks,
  marks = [],
  utc = [],
  chartRef,
  now,
  windowStart,
  windowSpan,
}) => (
  <Flex borderBottomWidth="1px" borderColor="border.subtle" bg="bg.subtle">
    <Box width={`${LABEL_WIDTH}px`} flexShrink={0} px={2}>
      <Text fontSize="11px" fontWeight="bold">DAG ({dayLabel || date})</Text>
    </Box>
    {/* 30px et pas 20 : le libellé « 00h UTC » vit sous les étiquettes d'heures. Posé à la même
        hauteur, il recouvrait la graduation sur laquelle il tombait (01h avec une borne à 19 h,
        vérifié en navigateur le 09/12) — deux textes au même endroit, illisibles l'un et l'autre. */}
    <Box ref={chartRef} position="relative" flex="1" height="30px">
      {ticks.map((t) => (
        <Box
          key={t.t}
          position="absolute"
          left={`${t.pct}%`}
          top={0}
          bottom={0}
          borderLeftWidth="1px"
          borderColor={GRID_LINE_COLOR}
        >
          {t.label && (
            <Text fontSize="10px" color="fg.muted" pl={1} whiteSpace="nowrap">
              {t.label}
            </Text>
          )}
        </Box>
      ))}
      {marks.map((m) => (
        <Box
          key={`mark-${m.t}`}
          position="absolute"
          left={`${m.pct}%`}
          top={0}
          height={MARK_LINE_HEIGHT}
          borderLeftWidth="1px"
          borderColor={GRID_LINE_COLOR}
        >
          {m.label && (
            <Text fontSize="10px" color="fg.muted" pl={1} whiteSpace="nowrap" mt="16px">
              {m.label}
            </Text>
          )}
        </Box>
      ))}
      <UtcGuides times={utc} windowStart={windowStart} windowSpan={windowSpan} labelled />
      <RunningNowLine now={now} windowStart={windowStart} windowSpan={windowSpan} />
    </Box>
  </Flex>
);
