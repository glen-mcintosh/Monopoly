import React, { createContext, useState, useContext } from 'react';
import { boardConfig } from '../board/BoardConfig'; 

const GameContext = createContext();

export const useGame = () => {
    return useContext(GameContext);
};

export const GameProvider = ({ children }) => {

    const [playerPositions, setPlayerPositions] = useState([
        { id: 1, position: 0, color: '#f44336' },
        { id: 2, position: 0, color: '#2196f3' },
        { id: 3, position: 0, color: '#4caf50' },
        { id: 4, position: 0, color: '#ffeb3b' },
    ]);

    const movePlayer = (playerId, steps) => {
        setPlayerPositions(prevPositions => {
            return prevPositions.map(player => {
                if (player.id === playerId) {
                    const newPosition = (player.position + steps) % boardConfig.length;
                    return { ...player, position: newPosition };
                }
                return player;
            });
        });
    };

    const value = {
        playerPositions,
        movePlayer,
    };

    return (
        <GameContext.Provider value={value}>
            {children}
        </GameContext.Provider>
    );
};
