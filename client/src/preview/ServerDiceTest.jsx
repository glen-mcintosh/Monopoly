import React, { useEffect, useRef, useState } from 'react';
import { useOptionalWebSocket } from '../WebSocketProvider';
import { boardConfig } from '../board/BoardConfig';
import useGameCommand from '../gameplay/useGameCommand';
import CommandFeedback from '../gameplay/CommandFeedback';

const spaceName = index => boardConfig[index]?.name || `Space ${index}`;
const hint = c => !c.isConnected ? 'Connect to the lobby server to test dice.'
  : !c.currentUserId ? 'Join the lobby, then return here to test server dice.'
  : !c.isGameSynchronized ? (c.syncError || 'Synchronizing server game state…') : null;

function StartTestGame({ connection: c }) {
  const { subscribe } = c;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const players = c.players || [];
  const ready = c.isConnected && c.isGameSynchronized && c.currentUserId && c.gameState?.status === 'WAITING'
    && c.gameState.hostUserId === c.currentUserId && players.length >= 2 && players.every(p => p.connected !== false);
  useEffect(() => subscribe('lobbyError', failure => {
    if (!inFlight.current || failure?.requestType !== 'startGame') return;
    inFlight.current = false; setPending(false); setError(failure.message || 'Unable to start the game.');
  }), [subscribe]);
  useEffect(() => {
    if (!pending) return undefined;
    const timer = setTimeout(() => { inFlight.current = false; setPending(false); setError('No server confirmation received. Check the connection and try again.'); }, 10000);
    return () => clearTimeout(timer);
  }, [pending]);
  useEffect(() => { if (!c.isConnected) { inFlight.current = false; setPending(false); } }, [c.isConnected]);
  const start = () => {
    if (!ready || inFlight.current) return;
    inFlight.current = true; setPending(true); setError('');
    if (!c.sendMessage('startGame', { userId: c.currentUserId })) {
      inFlight.current = false; setPending(false); setError('Unable to send the request. Check the server connection.');
    }
  };
  return <><button type="button" onClick={start} disabled={!ready || pending}>{pending ? 'Starting…' : 'Start server game'}</button>
    <p role="status" aria-label="Server dice test status">{hint(c) || (pending ? 'Waiting for server confirmation…'
      : players.length < 2 ? 'Join at least two players before starting a server game.'
      : players.some(p => p.connected === false) ? 'Waiting for all lobby players to reconnect.'
      : ready ? 'You are the host. Start the server game to test a roll.' : 'Waiting for the host to start the server game.')}</p>
    {error && <p role="alert">{error}</p>}</>;
}
function RollTestDice({ connection: c }) {
  const action = useGameCommand(c);
  const active = c.gameState.players.find(p => p.userId === c.gameState.activePlayerId);
  const canRoll = action.canSend('rollDice');
  return <><button type="button" onClick={() => action.send('rollDice')} disabled={!canRoll || action.blocked}>
    {action.waiting ? 'Rolling…' : 'Roll test dice'}</button>
    <p role="status" aria-label="Server dice test status">{hint(c) || (action.command?.status === 'uncertain' ? 'The action outcome is unknown. Use the recovery controls below.'
      : action.needsSync ? 'Synchronize before choosing another action.'
      : action.waiting ? 'Waiting for server confirmation…'
      : c.gameState.phase === 'RESOLVING_SPACE' ? 'Landing rules are pending. Reset the lobby to test a fresh game.'
      : c.gameState.activePlayerId !== c.currentUserId ? `Waiting for ${active?.displayName || 'the active player'} to roll.`
      : !canRoll ? 'Rolling is unavailable in the current turn phase.' : 'Your turn. Roll dice on the server.')}</p>
    <CommandFeedback action={action} /></>;
}
export default function ServerDiceTest() {
  const c = useOptionalWebSocket();
  if (!c) return null;
  const started = c.gameState?.status === 'STARTED';
  const roll = started ? c.gameState.lastRoll : null;
  const validRoll = roll && [roll.die1, roll.die2].every(die => Number.isInteger(die) && die >= 1 && die <= 6)
    && Number.isInteger(roll.origin) && roll.origin >= 0 && roll.origin < boardConfig.length
    && Number.isInteger(roll.destination) && roll.destination >= 0 && roll.destination < boardConfig.length
    && roll.total === roll.die1 + roll.die2;
  const roller = c.gameState?.players?.find(p => p.userId === roll?.userId);
  return <section className="preview-server-dice" aria-labelledby="server-dice-title">
    <h3 id="server-dice-title">Server dice test</h3><p className="preview-move-hint">Server result only. Board preview movement stays local.</p>
    {started ? <RollTestDice connection={c} /> : <StartTestGame connection={c} />}
    {validRoll && <div className="preview-dice-result" role="status" aria-label="Server dice result">
      <p>{roller?.displayName || 'Player'} rolled</p>
      <p className="preview-dice-values"><span>{roll.die1}</span> + <span>{roll.die2}</span> = <strong>{roll.total}</strong></p>
      <p>{spaceName(roll.origin)} → {spaceName(roll.destination)}{roll.passedGo ? ' · Crossed GO' : ''}</p>
    </div>}
    {c.syncError && c.resyncGame && <button type="button" onClick={c.resyncGame} disabled={!c.isConnected}>Retry server sync</button>}
  </section>;
}
