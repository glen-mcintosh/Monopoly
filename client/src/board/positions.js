import { boardConfig } from './BoardConfig';

export const isBoardPosition = position => Number.isInteger(position)
  && position >= 0 && position < boardConfig.length;
