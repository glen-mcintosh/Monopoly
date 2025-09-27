import React from 'react';
import CornerTile from './CornerTile';
import SideTile from './SideTile';
import { boardConfig } from './BoardConfig';
import { useGame } from '../context/GameContext';
import '../css/GameBoard.css';

const GameBoard = () => {

  const { playerPositions } = useGame();


  return (
    <div className="game-board">
      {boardConfig.map((tile, index) => {

        const playersOnTile = playerPositions.filter(player => player.position === index);

        if (tile.type === 'corner') {
          return (
            <CornerTile
              key={index}
              tile={tile}
              playersOnTile={playersOnTile}
            />
          );
        }

        return (
          <SideTile
            key={index}
            tile={tile}
            playersOnTile={playersOnTile}
          />
        );
      })}

      <div className="center-board">Monopoly</div>
    </div>
  );
};

export default GameBoard;