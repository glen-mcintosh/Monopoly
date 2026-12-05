import React from 'react';
const money = amount => `$${amount.toLocaleString('en-US')}`;
export default function JailStatus({ game }) {
  const event = game.lastJail;
  const jailed = game.players.filter(player => player.isInJail);
  if (!event && !jailed.length) return null;
  const player = game.players.find(candidate => candidate.userId === event?.userId);
  return <section className="jail-status" aria-labelledby="jail-status-title">
    <h2 id="jail-status-title">Jail</h2>
    <div role="status" aria-label="Jail status">
      {jailed.map(candidate => <p key={candidate.userId}>{candidate.displayName} · Seat {candidate.number} is in Jail.
        {candidate.userId !== game.activePlayerId || game.phase === 'AWAITING_END_TURN' ? ' Release is resolved on their next connected active turn.'
          : candidate.connected === false ? ' Their turn is paused until reconnection.' : ' Release payment is pending; rolling is unavailable.'}</p>)}
      {event?.kind === 'RELEASED' && <p>{player?.displayName} · Seat {player?.number} paid {money(event.feePaid)} to the bank and left Jail on Turn {event.turnNumber}. No movement was added; their normal roll starts from Just Visiting.</p>}
      {event?.kind === 'PAYMENT_PENDING' && <p>{player?.displayName} · Seat {player?.number}: Release fee owed to bank: {money(event.feeAmount)}. No fee has been paid. The turn is paused pending insolvency settlement.</p>}
      {event?.kind === 'SENT_TO_JAIL' && <p>{player?.displayName} · Seat {player?.number}: Sent directly to Jail. No GO salary was awarded for the transfer. Release fee on the next turn: {money(event.feeAmount)}.</p>}
    </div>
    <p>First playable rule: automatic paid release on the next connected active turn. Three-attempt choices, release cards and doubles rules are deferred.</p>
  </section>;
}
