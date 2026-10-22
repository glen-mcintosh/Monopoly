import React from 'react';
import '../css/PlayerToken.css';

export const playerName = player => player.name || `Player ${player.id}`;
export const describePlayers = players => players.length
  ? `Players here: ${players.map(player => `${playerName(player)} (token ${player.id})`).join(', ')}.`
  : 'No players here.';

// A high-contrast numeral stays identifiable even when token colors look alike.
const PlayerToken = ({ player, location, className = '', style, decorative = false }) => {
  const label = `${playerName(player)}: ${location || `Token ${player.id}`}`;
  return (
    <span className={`player-piece ${className}`} role={decorative ? undefined : 'img'} aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : label} title={decorative ? undefined : label}
      style={{ backgroundColor: player.color, ...style }}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" fill="#fffefa" />
        <text x="12" y="16.5" textAnchor="middle" fill="#182a20" fontSize="13" fontWeight="800"
          fontFamily="system-ui, sans-serif">{player.id}</text>
      </svg>
    </span>
  );
};

export default PlayerToken;
