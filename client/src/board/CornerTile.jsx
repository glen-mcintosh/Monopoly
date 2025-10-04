import React from 'react';
import '../css/Tile.css'; 


const CornerTile = ({ tile, playersOnTile }) => {



  return (
    <div className={`tile corner-tile ${tile.style}`}>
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
      {/* <div className="corner-label">{tile.name}</div> */}
      {tile.showJailBox && (
        <div
          className="jail-box"
          style={{ backgroundColor: tile.jailBoxColor }}
        >
          {/* <div>{tile.inner_label}</div> */}
        </div>
      )}
    </div>
  );
};

export default CornerTile;