import React, { useCallback, useEffect, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import PlayerAvatar from '../players/PlayerAvatar';

const phases = {
  AWAITING_ROLL: 'Awaiting roll', RESOLVING_MOVEMENT: 'Moving',
  RESOLVING_SPACE: 'Resolving landing', AWAITING_END_TURN: 'Ready to end turn',
};

export default function TurnPanel({ connection }) {
  const { gameState: game, currentUserId, isConnected, isGameSynchronized, sendMessage, subscribe, resyncGame } = connection;
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  const request = useRef(null);
  const finish = useCallback(() => { request.current = null; setPending(null); }, []);
  const active = game.players.find(player => player.userId === game.activePlayerId);
  const yours = !!currentUserId && active?.userId === currentUserId;
  const ready = isConnected && isGameSynchronized && game.status === 'STARTED' && yours && active?.connected === true;
  const canRoll = ready && game.phase === 'AWAITING_ROLL' && game.availableActions?.includes('ROLL_DICE');
  const canEnd = ready && game.phase === 'AWAITING_END_TURN' && game.availableActions?.includes('END_TURN');

  useEffect(() => {
    if (!subscribe) return undefined;
    const releases = [subscribe('lobbyError', failure => {
      const current = request.current;
      if (!current || failure?.requestId !== current.payload.requestId || failure.requestType !== current.type) return;
      finish(); setError(failure.message || 'The server rejected this action.');
    }), subscribe('commandResult', receipt => {
      const current = request.current;
      if (!current || receipt?.requestId !== current.payload.requestId || receipt.requestType !== current.type
          || receipt.gameId !== current.payload.gameId || receipt.userId !== current.payload.userId
          || receipt.status !== 'ACCEPTED' || !Number.isSafeInteger(receipt.appliedRevision)) return;
      const accepted = { ...current, appliedRevision: receipt.appliedRevision };
      request.current = accepted; setPending(accepted);
    })];
    return () => releases.forEach(release => release());
  }, [subscribe, finish]);

  useEffect(() => {
    const current = request.current;
    if (!current) return;
    if (game.gameId !== current.payload.gameId) { finish(); setError(''); return; }
    if (game.revision <= current.payload.expectedRevision) return;
    const applied = current.appliedRevision != null && game.revision >= current.appliedRevision;
    const observed = current.type === 'endTurn' ? game.turnNumber > current.payload.turnNumber
      : game.lastRoll?.userId === current.payload.userId && game.lastRoll?.turnNumber === current.payload.turnNumber
        && game.phase !== 'AWAITING_ROLL';
    if (applied || observed) finish();
  }, [game, pending, finish]);

  useEffect(() => {
    if (!pending) return undefined;
    const timer = setTimeout(() => {
      finish(); setError('No action confirmation received. Synchronize the game before trying again.'); resyncGame?.();
    }, 10000);
    return () => clearTimeout(timer);
  }, [pending, finish, resyncGame]);

  const act = type => {
    if (request.current || (type === 'rollDice' ? !canRoll : !canEnd)) return;
    const payload = { userId: currentUserId, gameId: game.gameId, turnNumber: game.turnNumber,
      requestId: uuidv4(), expectedRevision: game.revision };
    const current = { type, payload };
    request.current = current; setPending(current); setError('');
    if (!sendMessage(type, payload)) { finish(); setError('Unable to send the action. Check your connection and try again.'); }
  };
  const hint = !isConnected ? 'Connection lost. Turn controls are paused until reconnection.'
    : !isGameSynchronized ? 'Synchronizing the game. Turn controls are paused.'
    : active?.connected === false ? `${active.displayName} is disconnected. Their turn is paused until they reconnect.`
    : pending ? 'Waiting for the server to confirm your action…'
    : game.phase === 'RESOLVING_SPACE' ? 'Waiting for the server to resolve this landing. Landing rules are not implemented yet; this turn cannot advance.'
    : game.phase === 'RESOLVING_MOVEMENT' ? 'Waiting for the server to finish movement.'
    : !yours ? 'Waiting for the active player.'
    : canRoll ? 'Your turn. Roll the dice when ready.'
    : canEnd ? 'Your turn is complete. You can end your turn.' : 'Waiting for a legal action from the server.';
  return <section className="turn-panel" aria-labelledby="turn-panel-title">
    <h2 id="turn-panel-title">Turn {game.turnNumber || '—'}</h2>
    {active && <div className="turn-active-player"><PlayerAvatar player={active} />
      <strong>Active player: {active.displayName} · Seat {active.number}{yours ? ' · You' : ''}</strong></div>}
    <p>Phase: {phases[game.phase] || 'Waiting for turn state'}</p>
    <p role="status" aria-label="Turn status">{hint}</p>
    <div className="turn-actions">
      <button type="button" disabled={!canRoll || !!pending} onClick={() => act('rollDice')}>{pending?.type === 'rollDice' ? 'Rolling…' : 'Roll Dice'}</button>
      <button type="button" disabled={!canEnd || !!pending} onClick={() => act('endTurn')}>{pending?.type === 'endTurn' ? 'Ending turn…' : 'End Turn'}</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}
