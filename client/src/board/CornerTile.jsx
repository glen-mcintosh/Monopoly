import React from 'react';
import Modal from '../display/Modal';
import TileDetails from '../display/TileDetails';
import useTilePreview from '../display/useTilePreview';
import '../css/Tile.css';

const PlayerPiece = ({ player, area, index }) => (
  <div className="player-piece" role="img" aria-label={`Player ${player.id}: ${area}`}
    title={`Player ${player.id}: ${area}`}
    style={{ backgroundColor: player.color, '--visitor-slot': index }} />
);

const JailRegion = ({ name, className, style, players }) => {
  const { triggerProps, modalProps } = useTilePreview();
  return (
    <>
      <div {...triggerProps} className={className} style={style} aria-label={`View ${name} details`}>
        <div className="jail-region-tokens">
          {players.map((player, index) => <PlayerPiece key={player.id} player={player} area={name} index={index} />)}
        </div>
      </div>
      <Modal {...modalProps}><TileDetails tile={{ name, type: name === 'Jail' ? 'jail' : 'visiting' }} /></Modal>
    </>
  );
};

const CornerTile = ({ tile, playersOnTile = [] }) => (
  <div className={`tile corner-tile ${tile.style}`}>
    {tile.showJailBox ? (
      <>
        <JailRegion name="Just Visiting" className="visiting-region jail-region"
          players={playersOnTile.filter(player => !player.isInJail)} />
        <JailRegion name="Jail" className="jail-box jail-region"
          style={{ backgroundColor: tile.jailBoxColor }}
          players={playersOnTile.filter(player => player.isInJail)} />
      </>
    ) : (
      <div className="player-piece-container">
        {playersOnTile.map(player => (
          <div key={player.id} className="player-piece" style={{ backgroundColor: player.color }} title={`Player ${player.id}`} />
        ))}
      </div>
    )}
  </div>
);

export default CornerTile;
