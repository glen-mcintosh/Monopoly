import React from 'react';
import { boardConfig } from '../board/BoardConfig';
import { validRoll } from './rolls';
const faces = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
export default function DiceResult({ game }) {
  if (!validRoll(game)) return <section className="live-dice"><h2>Dice</h2><p>No server roll yet.</p></section>;
  const roll = game.lastRoll;
  const player = game.players.find(candidate => candidate.userId === roll.userId);
  return <section className="live-dice" aria-labelledby="live-dice-title">
    <h2 id="live-dice-title">Last roll</h2>
    <div role="status" aria-label="Dice result">
      <p>{player.displayName} · Seat {player.number} rolled</p>
      <p className="live-dice-faces"><span aria-hidden="true">{faces[roll.die1 - 1]} {faces[roll.die2 - 1]}</span>
        <span className="live-dice-numbers">{roll.die1} + {roll.die2} = {roll.total}</span></p>
      <p>{boardConfig[roll.origin].name} → {boardConfig[roll.destination].name}</p>
      {game.lastLanding?.kind === 'SENT_TO_JAIL' && <p>Go To Jail → Jail. Direct transfer; no GO salary.</p>}
      {roll.passedGo && <p>Crossed GO</p>}
    </div>
    <p>Server result. The landing panel shows resolved effects and any pending decisions.</p>
  </section>;
}
