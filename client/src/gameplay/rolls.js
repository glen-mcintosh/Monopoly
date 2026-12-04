import { boardConfig } from '../board/BoardConfig';
import { isBoardPosition } from '../board/positions';

export const validRoll = (game, roll = game.lastRoll) => !!roll && roll.gameId === game.gameId
  && Number.isSafeInteger(roll.turnNumber) && roll.turnNumber > 0 && roll.turnNumber <= game.turnNumber
  && game.players.some(player => player.userId === roll.userId)
  && [roll.die1, roll.die2].every(die => Number.isInteger(die) && die >= 1 && die <= 6)
  && roll.total === roll.die1 + roll.die2 && isBoardPosition(roll.origin) && isBoardPosition(roll.destination)
  && roll.destination === (roll.origin + roll.total) % boardConfig.length
  && roll.passedGo === (roll.origin + roll.total >= boardConfig.length);

// Metadata revisions can change without another roll. Include the result itself so
// an extra roll within the same turn still gets its own visual identity.
export const rollKey = game => validRoll(game) ? JSON.stringify([
  game.serverInstanceId, game.gameId, game.lastRoll.turnNumber, game.lastRoll.userId,
  game.lastRoll.origin, game.lastRoll.destination, game.lastRoll.die1, game.lastRoll.die2,
]) : null;
