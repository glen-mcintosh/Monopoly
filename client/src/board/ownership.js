import { boardConfig } from './BoardConfig';

// Canonical IDs follow the board catalog contract; the board keeps its existing display names.
export const ownableSpaces = Object.fromEntries(boardConfig.flatMap((space, index) =>
  ['property', 'railroad', 'utility'].includes(space.type)
    ? [[space.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), { ...space, index }]] : []));
