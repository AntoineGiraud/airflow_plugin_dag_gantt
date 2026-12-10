import React, { useCallback, useEffect, useRef, useState } from 'react';
import { TIP_DELAY_MS, tipContentFor } from '../lib/tipText';

/* Un seul tooltip pour tout le Gantt, piloté par délégation d'événement : 1 127 barres ne
   portent pas 1 127 gestionnaires. Le survol ne relie qu'une **clé** (`data-gk`) à l'item,
   et le contenu n'est construit que pour celle-là.

   Ce qui circule ici est le contenu **structuré** de `tipContentFor` (`{title, meta, lines}`) et non
   plus une chaîne : c'est ce qui permet au nom du DAG d'être en gras sans réécrire le tooltip en
   HTML. La position se prend **avant** le délai : une barre ne bouge pas pendant les 100 ms. */
export const useHoverTip = (tipItems) => {
  const [tip, setTip] = useState(null);
  const tipItemsRef = useRef(tipItems);
  const hoverKeyRef = useRef(null);
  const tipTimerRef = useRef(null);
  useEffect(() => {
    tipItemsRef.current = tipItems;
    hoverKeyRef.current = null; // le contenu de la barre survolée a changé
  }, [tipItems]);
  useEffect(() => () => clearTimeout(tipTimerRef.current), []);

  const onChartMouseOver = useCallback((event) => {
    const target = event.target && event.target.closest ? event.target.closest('[data-gk]') : null;
    const key = target ? target.dataset.gk : null;
    if (key === hoverKeyRef.current) return; // rien à faire au mousemove : pas de re-render
    hoverKeyRef.current = key;
    clearTimeout(tipTimerRef.current);
    setTip(null);
    if (!key) return;
    const content = tipContentFor(tipItemsRef.current.get(key));
    if (!content) return;
    const rect = target.getBoundingClientRect();
    tipTimerRef.current = setTimeout(() => {
      setTip({ x: rect.left + rect.width / 2, top: rect.top, bottom: rect.bottom, content });
    }, TIP_DELAY_MS);
  }, []);

  const onChartMouseLeave = useCallback(() => {
    hoverKeyRef.current = null;
    clearTimeout(tipTimerRef.current);
    setTip(null);
  }, []);
  return { tip, onChartMouseOver, onChartMouseLeave };
};
