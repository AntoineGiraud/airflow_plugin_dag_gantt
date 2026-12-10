import React from 'react';
import { OTHER_GROUP } from '../lib/grouping';
import { TagBadge } from './TagBadge';
import { Box, Flex, HStack, Text } from '../lib/host';

/* ------------------------------------------------------------------ */
/* En-tete d'un groupe de tags (clic = replier / déplier)              */
/* ------------------------------------------------------------------ */

/* Le conteneur n'est **pas** un `<button>` : son badge de tag est un `<a>` cliquable, et la spec
   HTML interdit un lien interactif dans un bouton — React le dénonce en `console.error`, ce que le
   test headless (`js/test/render.test.mjs`) fait rougir. `role="button"` + `tabIndex` + `onKeyDown`
   rendent exactement ce que le `<button>` apportait : focus clavier et activation par Entrée/Espace.

   Le clic sur le tag, lui, filtre la vue et `stopPropagation` avant d'arriver ici : il ne replie
   donc pas le groupe (voir `TagBadge`). Le tag « autre » n'est pas un tag : il reste inerte. */
const onHeaderKeyDown = (event, onToggle) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault(); // Espace sans ça : la page descend d'un écran
  onToggle();
};

export const GroupHeader = ({ group, collapsed, onToggle, activeTag, onFilterTag }) => (
  <Flex
    role="button"
    tabIndex={0}
    aria-expanded={!collapsed}
    width="100%"
    alignItems="center"
    gap={2}
    px={2}
    py={1}
    bg="bg.subtle"
    borderBottomWidth="1px"
    borderColor="border.subtle"
    cursor="pointer"
    onClick={onToggle}
    onKeyDown={(event) => onHeaderKeyDown(event, onToggle)}
    title={collapsed ? 'Déplier ce groupe' : 'Replier ce groupe'}
  >
    <Text fontSize="11px" w="14px" flexShrink={0}>{collapsed ? '▶' : '▼'}</Text>
    {group.tag ? (
      <TagBadge tag={group.tag} active={group.tag === activeTag} onFilterTag={onFilterTag} fontSize="10px" />
    ) : (
      <Text fontSize="11px" fontStyle="italic" color="fg.muted">« {OTHER_GROUP} »</Text>
    )}
    <Text fontSize="11px" color="fg.muted">
      {group.dagCount} DAG{group.dagCount > 1 ? 's' : ''} · {group.runCount} run{group.runCount > 1 ? 's' : ''}
    </Text>
    {group.failedCount > 0 && (
      <HStack gap={1}>
        <Box width="8px" height="8px" borderRadius="2px" bg="failed.solid" />
        <Text fontSize="11px" color="failed.solid" fontWeight="bold">{group.failedCount} failed</Text>
      </HStack>
    )}
  </Flex>
);
