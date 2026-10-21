import React from 'react';
import Modal from '../display/Modal';
import TileDetails from '../display/TileDetails';
import useTilePreview from '../display/useTilePreview';
import '../css/Tile.css';

const SideTile = ({ tile, playersOnTile }) => {
  const { name, style, banner, bannerColor, bannerFmt } = tile;
  const { triggerProps, modalProps } = useTilePreview();
  const bannerParentClass = banner && bannerFmt ? `banner-parent-${bannerFmt}` : '';

  return (
    <>
      <div {...triggerProps} aria-label={`View ${name} details`}
        className={`tile property-tile ${style} ${bannerParentClass}`}>
        <div className="player-piece-container">
          {playersOnTile?.map(player => (
            <div key={player.id} className="player-piece"
              style={{ backgroundColor: player.color }} title={`Player ${player.id}`} />
          ))}
        </div>
        {banner && <div className="color-banner" style={{ backgroundColor: bannerColor }} />}
      </div>
      <Modal {...modalProps}><TileDetails tile={tile} /></Modal>
    </>
  );
};

export default SideTile;
