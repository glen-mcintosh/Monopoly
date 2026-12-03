import React, { useEffect, useRef, useState } from 'react';
export default function GameStart({ connection }) {
  const { gameState, currentUserId, isConnected, isGameSynchronized, sendMessage, subscribe, syncError, resyncGame } = connection;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const players = gameState?.lobbyPlayers || [];
  const host = players.find(player => player.userId === gameState?.hostUserId);
  const isHost = !!currentUserId && gameState?.hostUserId === currentUserId;
  const ready = isConnected && isGameSynchronized && gameState?.status === 'WAITING' && isHost
    && players.length >= 2 && players.length <= 4 && players.every(player => player.connected);
  useEffect(() => subscribe('lobbyError', failure => {
    if (!inFlight.current || failure?.requestType !== 'startGame') return;
    inFlight.current = false; setPending(false); setError(failure.message || 'Unable to start the game.');
  }), [subscribe]);
  useEffect(() => { if (!isConnected) { inFlight.current = false; setPending(false); } }, [isConnected]);
  useEffect(() => {
    if (!pending) return undefined;
    const timer = setTimeout(() => { inFlight.current = false; setPending(false); setError('No start confirmation received. Try again.'); }, 10000);
    return () => clearTimeout(timer);
  }, [pending]);
  const start = () => {
    if (!ready || inFlight.current) return;
    inFlight.current = true; setPending(true); setError('');
    if (!sendMessage('startGame', { userId: currentUserId })) {
      inFlight.current = false; setPending(false); setError('Unable to send the start request. Try again.');
    }
  };
  const hint = !isConnected ? 'Reconnect to start a game.'
    : !gameState || !isGameSynchronized ? (syncError || 'Waiting for synchronized server state…')
    : !currentUserId ? players.length >= 4 ? 'The lobby is full.' : 'Join the lobby to play.'
    : players.length < 2 ? 'At least two players must join to start.'
    : players.some(player => !player.connected) ? 'Waiting for all seated players to reconnect.'
    : !isHost ? 'Waiting for the host to start the game.' : 'Everyone is connected. You can start the game.';
  return <section className="lobby-game-start" aria-labelledby="game-start-title">
    <h2 id="game-start-title">Start a game</h2><p>Host: {host?.displayName || 'Waiting for a player'}</p>
    {players.some(player => !player.connected) && <p>Offline: {players.filter(player => !player.connected).map(player => player.displayName).join(', ')}</p>}
    <p role="status">{pending ? 'Waiting for the server to start the game…' : hint}</p>
    {isHost && <button className="lobby-join-button" disabled={!ready || pending} onClick={start}>{pending ? 'Starting…' : 'Start Game'}</button>}
    {syncError && <button onClick={resyncGame}>Retry synchronization</button>}
    {error && <p role="alert" className="lobby-error">{error}</p>}
  </section>;
}
