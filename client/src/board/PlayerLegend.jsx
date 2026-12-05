import React from 'react';
import { useGame } from '../context/GameContext';
import { isBoardPosition } from './positions';
import { boardConfig } from './BoardConfig';
import PlayerToken, { playerName } from './PlayerToken';
import '../css/PlayerLegend.css';

const PlayerLegend = ({ showLiveDetails = false, activePlayerId }) => {
  const { playerPositions } = useGame();
  return (
    <section className="player-legend" aria-labelledby="player-legend-title">
      <header><h2 id="player-legend-title">Players & tokens</h2><p>Match each token to its player, wherever they land.</p></header>
      <ul aria-label="Player legend">
        {playerPositions.map(player => (
          <li key={player.id}>
            <PlayerToken player={player} className="legend-token" />
            <div><h3>{playerName(player)}</h3><p>Token {player.id}</p>
              <span>{!isBoardPosition(player.position) ? 'Position unavailable' : player.isInJail ? 'Jail' : boardConfig[player.position].name}</span>
              {showLiveDetails && <>
                <span>{Number.isSafeInteger(player.balance) ? `$${player.balance.toLocaleString('en-US')}` : 'Balance unavailable'}</span>
                <span>{player.connected === false ? 'Disconnected' : 'Connected'}{player.userId === activePlayerId ? ' · Active turn' : ''}</span>
              </>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default PlayerLegend;
