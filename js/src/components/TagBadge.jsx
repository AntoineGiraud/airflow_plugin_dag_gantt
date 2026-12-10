import React from 'react';
import { dagsTagHref } from '../lib/grouping';
import { Badge } from '../lib/host';

/* ------------------------------------------------------------------ */
/* Libellé de tag qui se clique                                        */
/* ------------------------------------------------------------------ */

/* **Un seul composant pour les deux endroits** où un tag s'affiche (badge de ligne, en-tête de
   groupe) : le même geste doit faire la même chose des deux côtés.

   Deux destinations, un seul `<a>` :
   - **clic simple** → filtre le Gantt sur ce tag (`onFilterTag`), sans quitter la vue journée ; le
     filtre est déjà celui du ruban, donc la puce « tag : … » et l'URL `?tag=` suivent toutes seules ;
   - **Ctrl/maj/alt+clic** (ou clic du milieu) → le `href` natif ouvre la liste des DAGs du tag dans
     un onglet. On ne `preventDefault` donc **que** pour un clic gauche sans modificateur.

   `stopPropagation` est indispensable : l'en-tête de groupe replie son contenu au clic, et un clic
   sur son tag ne doit pas en plus le refermer.

   C'est un `<a>` natif et non un `Badge as="a"` : d'une part l'en-tête de groupe n'a pas le droit
   d'héberger un bouton (imbriquation invalide, voir `GroupHeader`), d'autre part le stub Chakra du
   test headless ne sait rendre `as=` que pour `as="button"` — un lien inexistant dans le DOM du test
   ne prouverait rien. Le style vient de la règle `.gk-tag` du conteneur. */
export const TagBadge = ({ tag, active, onFilterTag, size = 'sm', fontSize = '9px' }) => {
  const onClick = (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    // Ctrl/maj+clic : le navigateur garde son onglet, on ne `preventDefault` **pas**. Mais on arrête
    // quand même la propagation : le badge vit dans l'en-tête d'un groupe, et sans ça le clic qui
    // ouvre l'onglet replierait aussi le groupe (constaté sous happy-dom : la vue se vidait).
    event.stopPropagation();
    if (modified) return;
    event.preventDefault(); // clic simple : on filtre, on ne navigue pas
    if (onFilterTag) onFilterTag(tag);
  };
  return (
    <a
      href={dagsTagHref(tag)}
      data-gk-tag={tag}
      data-state={active ? 'on' : 'off'}
      className="gk-tag"
      onClick={onClick}
      title={
        active
          ? `Filtre actif sur « ${tag} » — cliquer pour le retirer`
          : `Filtrer le Gantt sur ce tag · Ctrl+clic : la liste des DAGs de « ${tag} »`
      }
      style={{ flexShrink: 0, display: 'block' }}
    >
      <Badge size={size} colorPalette="purple" variant={active ? 'solid' : 'subtle'} fontSize={fontSize}>
        {tag}
      </Badge>
    </a>
  );
};
