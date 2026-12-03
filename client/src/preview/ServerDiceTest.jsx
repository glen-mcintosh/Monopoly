import React, { useEffect, useRef, useState } from 'react';
import { useOptionalWebSocket } from '../WebSocketProvider';
import { v4 as uuidv4 } from 'uuid';
import { boardConfig } from '../board/BoardConfig';

const spaceName = index => boardConfig[index]?.name || `Space ${index}`;

const ServerDiceTest = () => {
  const connection = useOptionalWebSocket();
  const { gameState, currentUserId, isConnected, isGameSynchronized, syncError, resyncGame, sendMessage, subscribe, players = [] } = connection || {};
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  const request = useRef(null);
  const started = gameState?.status === 'STARTED';
  const canStart = isConnected && isGameSynchronized !== false && currentUserId && gameState?.status === 'WAITING'
    && gameState.hostUserId === currentUserId && players.length >= 2 && players.every(player => player.connected !== false);
  const canRoll = isConnected && isGameSynchronized !== false && currentUserId && started && gameState.activePlayerId === currentUserId
    && gameState.phase === 'AWAITING_ROLL' && gameState.availableActions?.includes('ROLL_DICE');
  const roll = started ? gameState.lastRoll : null;
  const validRoll = roll && [roll.die1, roll.die2].every(die => Number.isInteger(die) && die >= 1 && die <= 6)
    && Number.isInteger(roll.origin) && roll.origin >= 0 && roll.origin < boardConfig.length
    && Number.isInteger(roll.destination) && roll.destination >= 0 && roll.destination < boardConfig.length
    && roll.total === roll.die1 + roll.die2;
  const roller = gameState?.players?.find(player => player.userId === roll?.userId);
  const active = gameState?.players?.find(player => player.userId === gameState.activePlayerId);

  useEffect(() => {
    if (!subscribe) return undefined;
    return subscribe('lobbyError', failure => {
      if (!request.current || failure?.requestType !== request.current.type || (failure.requestId && failure.requestId !== request.current.requestId) || typeof failure?.message !== 'string') return;
      request.current = null; setPending(null); setError(failure.message);
    });
  }, [subscribe]);

  useEffect(() => {
    if (!isConnected) {
      request.current = null; setPending(null); setError(''); return;
    }
    const current = request.current;
    if (!current || !gameState) return;
    const accepted = current.type === 'startGame' ? started
      : gameState.gameId === current.gameId && gameState.revision > current.revision
        && gameState.phase !== 'AWAITING_ROLL' && gameState.lastRoll?.userId === currentUserId
        && gameState.lastRoll?.turnNumber === current.turnNumber;
    if (accepted || (current.type === 'rollDice' && gameState.gameId !== current.gameId)) {
      request.current = null; setPending(null);
    }
  }, [gameState, currentUserId, started, isConnected, pending]);

  useEffect(() => {
    if (!pending) return undefined;
    const timer = setTimeout(() => {
      request.current = null; setPending(null); setError('No server confirmation received. Check the connection and try again.');
    }, 10000);
    return () => clearTimeout(timer);
  }, [pending]);

  const send = type => {
    if (request.current || (type === 'startGame' ? !canStart : !canRoll)) return;
    const payload = { userId: currentUserId };
    if (type === 'rollDice') Object.assign(payload, { gameId: gameState.gameId, turnNumber: gameState.turnNumber,
      requestId: uuidv4(), expectedRevision: gameState.revision });
    request.current = { type, requestId: payload.requestId, gameId: gameState?.gameId, turnNumber: gameState?.turnNumber, revision: gameState?.revision };
    setPending(type); setError('');
    if (!sendMessage(type, payload)) {
      request.current = null; setPending(null); setError('Unable to send the request. Check the server connection.');
    }
  };

  if (!connection) return null;
  const hint = !isConnected ? 'Connect to the lobby server to test dice.'
    : !currentUserId ? 'Join the lobby, then return here to test server dice.'
    : isGameSynchronized === false ? (syncError || 'Synchronizing server game state…')
    : !gameState ? 'Waiting for server game state.'
    : pending ? 'Waiting for server confirmation…'
    : !started ? players.length < 2 ? 'Join at least two players before starting a server game.'
      : players.some(player => player.connected === false) ? 'Waiting for all lobby players to reconnect.'
      : canStart ? 'You are the host. Start the server game to test a roll.' : 'Waiting for the host to start the server game.'
    : gameState.phase === 'RESOLVING_SPACE' ? 'Landing rules are pending. Reset the lobby to test a fresh game.'
    : gameState.activePlayerId !== currentUserId ? `Waiting for ${active?.displayName || 'the active player'} to roll.`
    : !canRoll ? 'Rolling is unavailable in the current turn phase.' : 'Your turn. Roll dice on the server.';

  return (
    <section className="preview-server-dice" aria-labelledby="server-dice-title">
      <h3 id="server-dice-title">Server dice test</h3>
      <p className="preview-move-hint">Server result only. Board preview movement stays local.</p>
      {started ? <button type="button" onClick={() => send('rollDice')} disabled={!canRoll || !!pending}>
        {pending === 'rollDice' ? 'Rolling…' : 'Roll test dice'}
      </button> : <button type="button" onClick={() => send('startGame')} disabled={!canStart || !!pending}>
        {pending === 'startGame' ? 'Starting…' : 'Start server game'}
      </button>}
      <p className="preview-move-hint" role="status" aria-label="Server dice test status">{hint}</p>
      {validRoll && <div className="preview-dice-result" role="status" aria-label="Server dice result">
        <p>{roller?.displayName || 'Player'} rolled</p>
        <p className="preview-dice-values"><span>{roll.die1}</span> + <span>{roll.die2}</span> = <strong>{roll.total}</strong></p>
        <p>{spaceName(roll.origin)} → {spaceName(roll.destination)}{roll.passedGo ? ' · Crossed GO' : ''}</p>
      </div>}
      {syncError && resyncGame && <button type="button" onClick={resyncGame} disabled={!isConnected}>Retry server sync</button>}
      {error && <p role="alert" className="preview-dice-error">{error}</p>}
    </section>
  );
};
export default ServerDiceTest;
