import React from 'react';
import '../css/PlayerToken.css';
import { playerColor } from '../players/colors';
import { PlayerIcon } from '../players/PlayerAvatar';

export const playerName = player => player.displayName || player.name || `Player ${player.id}`;
export const describePlayers = players => players.length
  ? `Players here: ${players.map(player => `${playerName(player)} (token ${player.id})`).join(', ')}.`
  : 'No players here.';

// Use the same colored silhouette as the lobby.
const PlayerToken = ({ player, location, className = '', style, decorative = false }) => {
  const label = `${playerName(player)}: ${location || `Token ${player.id}`}`;
  return (
    <span className={`player-piece ${className}`} role={decorative ? undefined : 'img'} aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : label} title={decorative ? undefined : label}
      style={{ color: playerColor(player), ...style }}>
      <PlayerIcon />
    </span>
  );
};

export default PlayerToken;
