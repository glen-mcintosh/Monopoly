import React, { useEffect, useRef } from 'react';
import { GameProvider } from './context/GameContext';
import GameBoard from './board/GameBoard';
import JailStatus from './gameplay/JailStatus';
import LandingResult from './gameplay/LandingResult';
import DiceResult from './gameplay/DiceResult';
import useLiveMovement from './gameplay/useLiveMovement';
import GameRecovery from './gameplay/GameRecovery';
import TurnPanel from './gameplay/TurnPanel';
import PlayerLegend from './board/PlayerLegend';
import './css/LiveGame.css';
export default function LiveGame({ connection }) {
  const { gameState, currentUserId, isConnected, isGameSynchronized } = connection;
  const title = useRef(null);
  useEffect(() => { title.current?.focus(); }, []);
  const member = gameState.players.some(player => player.userId === currentUserId);
  const visualPlayers = useLiveMovement(gameState, isConnected, isGameSynchronized);
  const players = visualPlayers.map((player, index) => ({ ...player, id: player.number || index + 1, isInJail: player.isInJail === true }));
  return <main className="live-game"><GameProvider authoritativePlayers={players}>
    <aside className="live-game-sidebar" aria-label="Game information and controls"><div className="live-game-controls"><header className="live-game-header">
    <p>Shared server game</p><h1 tabIndex={-1} ref={title}>Game in progress</h1>
    <GameRecovery connection={connection} live />
    {isConnected && isGameSynchronized && <p>{member ? 'You have joined this game.' : 'This game is already in progress. You are viewing the board; new players cannot join until the lobby is reset.'}</p>}
    <p>Live game · Board positions come from the server.</p>
  </header><TurnPanel connection={connection} /><DiceResult game={gameState} /><JailStatus game={gameState} /><LandingResult game={gameState} /></div><PlayerLegend showLiveDetails ownership={gameState.ownership || {}} activePlayerId={gameState.activePlayerId} /></aside>
    <div className="live-game-board"><GameBoard /></div>
  </GameProvider></main>;
}
