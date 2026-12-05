import React from 'react';
import { boardConfig } from '../board/BoardConfig';
import useGameCommand from './useGameCommand';
import CommandFeedback from './CommandFeedback';
import PlayerAvatar from '../players/PlayerAvatar';

const phases = {
  AWAITING_ROLL: 'Awaiting roll', RESOLVING_MOVEMENT: 'Moving',
  RESOLVING_SPACE: 'Resolving landing', AWAITING_END_TURN: 'Ready to end turn',
};

export default function TurnPanel({ connection }) {
  const { gameState: game, currentUserId, isConnected, isGameSynchronized } = connection;
  const action = useGameCommand(connection);
  const active = game.players.find(player => player.userId === game.activePlayerId);
  const yours = !!currentUserId && active?.userId === currentUserId;
  const canRoll = action.canSend('rollDice');
  const canEnd = action.canSend('endTurn');
  const pending = action.waiting ? action.command : null;
  const hint = !isConnected ? 'Connection lost. Turn controls are paused until reconnection.'
    : !isGameSynchronized ? 'Synchronizing the game. Turn controls are paused.'
    : active?.connected === false ? `${active.displayName} is disconnected. Their turn is paused until they reconnect.`
    : action.command?.status === 'uncertain' ? 'The action outcome is unknown. Use the recovery controls below.'
    : action.needsSync ? 'Synchronize before choosing another action.'
    : pending ? 'Waiting for the server to confirm your action…'
    : game.pendingPurchase ? `${active?.displayName || 'The active player'} · Seat ${active?.number} is choosing whether to buy or pass.`
    : game.pendingObligation?.reason === 'JAIL_RELEASE' ? 'Jail release payment is pending. Rolling and End Turn are unavailable until the debt is settled.'
    : game.pendingObligation ? 'A mandatory payment is pending. This turn cannot advance until the debt is settled.'
    : game.phase === 'RESOLVING_SPACE' ? 'Waiting for the server to resolve this landing or decision.'
    : game.phase === 'RESOLVING_MOVEMENT' ? 'Waiting for the server to finish movement.'
    : !yours ? 'Waiting for the active player.'
    : canRoll && game.lastJail?.kind === 'RELEASED' && game.lastJail.turnNumber === game.turnNumber ? 'Your Jail release fee is paid. Take your normal roll from Just Visiting.'
    : canRoll ? 'Your turn. Roll the dice when ready.'
    : canEnd ? 'Your turn is complete. You can end your turn.' : 'Waiting for a legal action from the server.';
  return <section className="turn-panel" aria-labelledby="turn-panel-title">
    <h2 id="turn-panel-title">Turn {game.turnNumber || '—'}</h2>
    {active && <div className="turn-active-player"><PlayerAvatar player={active} />
      <strong>Active player: {active.displayName} · Seat {active.number}{yours ? ' · You' : ''}</strong></div>}
    <p>Phase: {phases[game.phase] || 'Waiting for turn state'}</p>
    <p role="status" aria-label="Turn status">{hint}</p>
    <div className="turn-actions">
      <button type="button" disabled={!canRoll || action.blocked} onClick={() => action.send('rollDice')}>{pending?.type === 'rollDice' ? 'Rolling…' : 'Roll Dice'}</button>
      <button type="button" disabled={!canEnd || action.blocked} onClick={() => action.send('endTurn')}>{pending?.type === 'endTurn' ? 'Ending turn…' : 'End Turn'}</button>
    </div>
    {game.pendingPurchase && <div className="purchase-decision" role="group" aria-label="Property purchase decision">
      <h3>{boardConfig[game.pendingPurchase.spaceIndex]?.name || game.pendingPurchase.spaceId}</h3>
      <p>Purchase price: ${game.pendingPurchase.price.toLocaleString('en-US')}</p>
      {yours ? <>
        {!game.availableActions?.includes('BUY_PROPERTY') && <p>Not enough cash to buy. You can Pass.</p>}
        <div className="turn-actions">
          <button type="button" disabled={!action.canSend('buyProperty') || action.blocked} onClick={() => action.send('buyProperty')}>{pending?.type === 'buyProperty' ? 'Buying…' : 'Buy Property'}</button>
          <button type="button" disabled={!action.canSend('passProperty') || action.blocked} onClick={() => action.send('passProperty')}>{pending?.type === 'passProperty' ? 'Passing…' : 'Pass'}</button>
        </div>
      </> : <p>Waiting for {active?.displayName} · Seat {active?.number} to decide.</p>}
      <p>Passing leaves this property unowned. Auctions are deferred.</p>
    </div>}
    <CommandFeedback action={action} />
  </section>;
}
