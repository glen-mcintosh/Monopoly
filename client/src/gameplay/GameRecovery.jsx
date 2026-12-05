import React from 'react';

export default function GameRecovery({ connection, live = false }) {
  const { gameEvent, dismissGameEvent, isConnected, isGameSynchronized, connectionStatus, syncError, resyncGame, currentUserId } = connection;
  const eventText = gameEvent?.reason === 'SERVER_RESTART'
    ? gameEvent.gameId ? 'The server session changed. Showing its current game; earlier games are not persistent saves.'
      : 'The server restarted or changed. Previous in-memory game state is unavailable. Join the lobby to play again.'
    : gameEvent?.reason === 'GAME_RESET' ? 'The game was reset. Previous seats and turn state were cleared. Join the lobby to play again.'
    : gameEvent?.reason === 'GAME_CHANGED' ? 'A different game is now active. Previous pending actions and movement have been discarded.' : null;
  const status = !isConnected ? connectionStatus === 'connecting' ? 'Reconnecting to the server…' : 'Connection lost. Reconnecting…'
    : syncError ? 'Game recovery needs attention.'
    : !isGameSynchronized ? 'Synchronizing game and confirming your player identity…'
    : 'Game state synchronized. Showing the latest confirmed server state.';
  if (!live && !eventText) return null;
  return <div className="game-recovery">
    {eventText && <div className="game-context-notice">
      <p role="status" aria-label="Game session notice">{eventText}</p>
      {dismissGameEvent && <button type="button" onClick={dismissGameEvent}>Dismiss session notice</button>}
    </div>}
    {live && <>
      <p role="status" aria-label="Game recovery status">{status}</p>
      {(!isConnected || !isGameSynchronized) && <p>Showing the last confirmed game. Positions, player details and dice may be out of date; actions are paused.</p>}
      {syncError && <p role="alert">{syncError}</p>}
      {currentUserId && <button type="button" onClick={resyncGame} disabled={!isConnected || (!isGameSynchronized && !syncError)}>
        {syncError ? 'Retry synchronization' : 'Synchronize game'}
      </button>}
    </>}
  </div>;
}
