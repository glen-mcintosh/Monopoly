import React from 'react';
import '../css/Tile.css';

const SideTile = ({ tile, playersOnTile }) => {
  const { name, style, banner, bannerColor, bannerFmt } = tile;

  const bannerParentClass = (banner && bannerFmt) 
    ? `banner-parent-${bannerFmt}` 
    : '';

  const tileClassName = `tile property-tile ${style} ${bannerParentClass}`;

  return (
    <div className={tileClassName}>
      <div className="player-piece-container">
        {playersOnTile && playersOnTile.map(player => (
          <div 
            key={player.id} 
            className="player-piece" 
            style={{ backgroundColor: player.color }}
            title={`Player ${player.id}`}
          ></div>
        ))}
      </div>
      {banner && (
        <div
          className="color-banner"
          style={{ backgroundColor: bannerColor }}
        ></div>
      )}
      {/* <div className="tile-name">{name}</div> */}
    </div>
  );
};

export default SideTile;