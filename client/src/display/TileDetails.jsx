import React from 'react';

const money = value => `$${value.toLocaleString('en-US')}`;
const labels = {
  property: 'Title deed', railroad: 'Railroad', utility: 'Utility', tax: 'Tax',
  chance: 'Chance', 'community-chest': 'Community Chest',
};
const descriptions = {
  jail: 'The inner Jail area. Preview players placed in jail appear here.',
  visiting: 'The area around Jail for players who are just visiting.',
  chance: 'Draw a card from the Chance deck.',
  'community-chest': 'Draw a card from the Community Chest deck.',
};
const rentLabels = ['Base rent', 'With 1 house', 'With 2 houses', 'With 3 houses', 'With 4 houses', 'With a hotel'];

const TileDetails = ({ tile }) => (
  <>
    <header className="tile-preview-header">
      {tile.bannerColor && <span className="tile-preview-swatch" style={{ backgroundColor: tile.bannerColor }} />}
      <p className="tile-preview-kind">{labels[tile.type] || 'Board space'}</p>
      <h2>{tile.name}</h2>
    </header>
    <div className="tile-preview-body">
      {tile.price != null && (
        <div className="tile-preview-price"><span>{tile.type === 'tax' ? 'Tax amount' : 'Purchase price'}</span><strong>{money(tile.price)}</strong></div>
      )}
      {tile.rent && (
        <dl className="tile-preview-rents">
          {tile.rent.map((amount, index) => (
            <div key={rentLabels[index]}><dt>{rentLabels[index]}</dt><dd>{money(amount)}</dd></div>
          ))}
        </dl>
      )}
      {tile.houseCost != null && <p className="tile-preview-note">Houses & hotels <strong>{money(tile.houseCost)} each</strong></p>}
      {descriptions[tile.type] && <p className="tile-preview-description">{descriptions[tile.type]}</p>}
    </div>
  </>
);

export default TileDetails;
