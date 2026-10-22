import React from 'react';
import Modal from '../display/Modal';
import PlayerToken, { describePlayers } from './PlayerToken';
import TileDetails from '../display/TileDetails';
import useTilePreview from '../display/useTilePreview';
import '../css/Tile.css';

const JailRegion = ({ name, className, style, players }) => {
  const { triggerProps, modalProps } = useTilePreview();
  return (
    <>
      <div {...triggerProps} className={className} style={style} aria-label={`View ${name} details`} aria-description={describePlayers(players)}>
        <div className={`jail-region-tokens ${name === 'Jail' ? 'token-grid' : ''}`}>
          {players.map((player, index) => <PlayerToken key={player.id} player={player} location={name} style={{ '--visitor-slot': index }} />)}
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
      <div className="player-piece-container token-grid">
        {playersOnTile.map(player => (
          <PlayerToken key={player.id} player={player} location={tile.name} />
        ))}
      </div>
    )}
  </div>
);

export default CornerTile;
