import React from 'react';
import { DagRow } from './DagRow';
import { GridGuides } from './GridGuides';
import { GroupHeader } from './GroupHeader';
import { TimeScale, UtcGuides } from './TimeScale';
import { LABEL_WIDTH, NO_ITEMS } from '../lib/constants';
import { primaryTagOf } from '../lib/grouping';
import { Box, Text } from '../lib/host';
import { RunningNowLine } from './RunningNowLine';

/* ------------------------------------------------------------------ */
/* Le Gantt lui-même : chargement / vide / graphique (groupé ou à plat) */
/* ------------------------------------------------------------------ */

/* Le conteneur décide **quand** dessiner, ce fichier décide **quoi**. Trois rendus
   mutuellement exclusifs, et deux façons d'aligner les lignes — chacun a son petit
   composant, donc aucun `if` imbriqué n'atteint le conteneur.

   `React.memo` compte ici : l'onglet du ruban, une frappe dans un champ ou un clic sur la
   légende re-renderaient 1 127 barres pour rien. `Bar` et `DagRow` sont déjà mémoïsés, mais
   l'arbre du dessous n'était jamais épargné ; avec cette porte, une bascule d'onglet ne
   recalcule plus rien tant que les runs, la fenêtre et l'ordre n'ont pas bougé. */

/* Ligne de DAG : mêmes props dans les deux modes, seul le tag principal change de source. */
const GanttRow = ({ row, primaryTag, groupTag, activeTag, onFilterTag, model }) => (
  <DagRow
    dagId={row.dagId}
    items={model.itemsByDag.get(row.dagId) || NO_ITEMS}
    runCount={row.count}
    tags={row.tags}
    primaryTag={primaryTag}
    groupTag={groupTag}
    activeTag={activeTag}
    onFilterTag={onFilterTag}
    windowStart={model.windowStart}
    windowSpan={model.windowSpan}
    chartWidth={model.chartWidth}
    dayStartMs={model.dayStart}
    dayEndMs={model.dayEnd}
  />
);

/* Mode groupé : un en-tête par tag, et les lignes seulement si le groupe est déplié.
   Le tri choisi s'applique à l'intérieur du groupe (`buildGroups` s'en charge). */
const GroupedRows = ({ groups, collapsed, onToggle, activeTag, onFilterTag, model }) => (
  <>
    {groups.map((group) => (
      <Box key={group.key}>
        <GroupHeader
          group={group}
          collapsed={collapsed.has(group.key)}
          onToggle={() => onToggle(group.key)}
          activeTag={activeTag}
          onFilterTag={onFilterTag}
        />
        {!collapsed.has(group.key) &&
          group.rows.map((row) => (
            <GanttRow
              key={row.dagId}
              row={row}
              /* Le tag principal vient du groupe (`buildGroups` l'a posé sur la ligne) : sans lui, le
                 badge de la ligne répéterait celui de l'en-tête — et depuis qu'un badge se clique, le
                 même tag deux fois sur la même verticale invite à cliquer celui qui ne fait rien. */
              primaryTag={row.primaryTag}
              groupTag={group.tag}
              activeTag={activeTag}
              onFilterTag={onFilterTag}
              model={model}
            />
          ))}
      </Box>
    ))}
  </>
);

/* Mode liste plate : le tag principal est calculé par ligne, il n'y a plus d'en-tête. */
const FlatRows = ({ rows, stages, tagRank, activeTag, onFilterTag, model }) => (
  <>
    {rows.map((row) => (
      <GanttRow
        key={row.dagId}
        row={row}
        primaryTag={primaryTagOf(row.tags, stages, tagRank)}
        activeTag={activeTag}
        onFilterTag={onFilterTag}
        model={model}
      />
    ))}
  </>
);

export const GanttChart = React.memo(function GanttChart({
  loading,
  rows,
  groups,
  grouped,
  collapsed,
  onToggleGroup,
  stages,
  tagRank,
  activeTag,
  onFilterTag,
  itemsByDag,
  date,
  dayLabel,
  ticks,
  marks = [],
  gridMarks = [],
  utcMidnightMs = [],
  chartRef,
  now,
  windowStart,
  windowSpan,
  chartWidth,
  dayStart,
  dayEnd,
  onChartMouseOver,
  onChartMouseLeave,
  onChartClick,
}) {
  if (loading) return <Text>Loading…</Text>;
  if (rows.length === 0)
    return <Text color="fg.muted">Aucun run pour cette journée / ces filtres.</Text>;

  // Les cinq valeurs dont a besoin chaque ligne, regroupées pour ne pas les ressasser
  // dans les deux modes. Aucun calcul ici : ce sont les `useMemo` du conteneur, tels quels.
  const model = { itemsByDag, windowStart, windowSpan, chartWidth, dayStart, dayEnd };

  return (
    <Box
      position="relative"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="md"
      overflow="hidden"
      onMouseOver={onChartMouseOver}
      onMouseLeave={onChartMouseLeave}
      onClick={onChartClick}
    >
      <TimeScale
        date={date}
        dayLabel={dayLabel}
        ticks={ticks}
        marks={marks}
        utc={utcMidnightMs}
        chartRef={chartRef}
        now={now}
        windowStart={windowStart}
        windowSpan={windowSpan}
      />
      {/* Grille verticale **derrière** les lignes de DAG : posée avant elles dans l'arbre, elle se
          peint donc dessous (aucun `zIndex` à manipuler) et les barres restent lisibles — le trait
          réapparaît dans les 3 px qui les séparent. `pointerEvents="none"` : elle ne prend jamais
          ni le survol d'une barre ni le clic d'un tag.

          `gridMarks` et non `marks` : l'axe dédouble ses crans de 4 h qui tombent sur une graduation
          étiquetée, le corps doit les garder tous (voir `GridGuides`).

          Décalée de `LABEL_WIDTH` : la zone de temps commence là, et c'est en pourcentage de cette
          zone que graduations, crans et barres sont posés. */}
      <Box
        position="absolute"
        top={0}
        bottom={0}
        left={`${LABEL_WIDTH}px`}
        right={0}
        pointerEvents="none"
      >
        <GridGuides marks={gridMarks} />
      </Box>
      {grouped ? (
        <GroupedRows
          groups={groups}
          collapsed={collapsed}
          onToggle={onToggleGroup}
          activeTag={activeTag}
          onFilterTag={onFilterTag}
          model={model}
        />
      ) : (
        <FlatRows
          rows={rows}
          stages={stages}
          tagRank={tagRank}
          activeTag={activeTag}
          onFilterTag={onFilterTag}
          model={model}
        />
      )}
      {/* Repères verticaux **sur les lignes de DAG**, au-dessus d'elles : `00h UTC` et « maintenant »
          ne doivent pas s'arrêter au bandeau du haut, sinon on ne peut pas suivre la frontière d'un
          run à l'autre à la verticale. `pointerEvents="none"` : ce calque ne prend jamais ni le clic
          ni le survol d'une barre, ils restent délégués depuis ce `Box`.

          Décalé de `LABEL_WIDTH` : la zone de temps commence là, et c'est en pourcentage de cette
          zone que barres et graduations sont posées. */}
      <Box
        position="absolute"
        top={0}
        bottom={0}
        left={`${LABEL_WIDTH}px`}
        right={0}
        pointerEvents="none"
      >
        <UtcGuides times={utcMidnightMs} windowStart={windowStart} windowSpan={windowSpan} />
        <RunningNowLine now={now} windowStart={windowStart} windowSpan={windowSpan} />
      </Box>
    </Box>
  );
});
