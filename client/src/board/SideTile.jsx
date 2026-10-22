import React from 'react';
import Modal from '../display/Modal';
import PlayerToken, { describePlayers } from './PlayerToken';
import TileDetails from '../display/TileDetails';
import useTilePreview from '../display/useTilePreview';
import '../css/Tile.css';

const SideTile = ({ tile, playersOnTile = [] }) => {
  const { name, style, banner, bannerColor, bannerFmt } = tile;
  const { triggerProps, modalProps } = useTilePreview();
  const bannerParentClass = banner && bannerFmt ? `banner-parent-${bannerFmt}` : '';

  return (
    <>
      <div {...triggerProps} aria-label={`View ${name} details`} aria-description={describePlayers(playersOnTile)}
        className={`tile property-tile ${style} ${bannerParentClass}`}>
        <div className="player-piece-container token-grid">
          {playersOnTile?.map(player => (
            <PlayerToken key={player.id} player={player} location={name} />
          ))}
        </div>
        {banner && <div className="color-banner" style={{ backgroundColor: bannerColor }} />}
      </div>
      <Modal {...modalProps}><TileDetails tile={tile} /></Modal>
    </>
  );
};

export default SideTile;
