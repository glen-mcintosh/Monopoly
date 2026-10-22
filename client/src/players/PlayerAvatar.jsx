import React from 'react';
import { playerColor } from './colors';

export const PlayerIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor" stroke="#24382b" strokeWidth="0.5">
      <circle cx="12" cy="7" r="4" />
      <path d="M4 21v-3a8 8 0 0 1 16 0v3z" />
    </svg>
);

// One player silhouette, colored identically to that player's board marker.
const PlayerAvatar = ({ player }) => (
  <span className="player-avatar" role="img" aria-label={`${player.displayName || player.name || `Player ${player.id}`}: player icon`}
    style={{ color: playerColor(player) }}>
    <PlayerIcon />
  </span>
);
export default PlayerAvatar;
