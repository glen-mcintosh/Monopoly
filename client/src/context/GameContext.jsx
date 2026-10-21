import React, { createContext, useState, useContext } from 'react';
import { boardConfig } from '../board/BoardConfig'; 

const GameContext = createContext();
const jailPosition = boardConfig.findIndex(tile => tile.showJailBox);

export const useGame = () => {
    return useContext(GameContext);
};

export const GameProvider = ({ children }) => {

    const [playerPositions, setPlayerPositions] = useState([
        { id: 1, position: 0, isInJail: false, color: '#f44336' },
        { id: 2, position: 0, isInJail: false, color: '#2196f3' },
        { id: 3, position: 0, isInJail: false, color: '#4caf50' },
        { id: 4, position: 0, isInJail: false, color: '#ffeb3b' },
    ]);

    const movePlayer = (playerId, steps) => {
        setPlayerPositions(prevPositions => {
            return prevPositions.map(player => {
                if (player.id === playerId) {
                    const newPosition = (player.position + steps) % boardConfig.length;
                    return { ...player, position: newPosition, isInJail: false };
                }
                return player;
            });
        });
    };

    // Preview-only placement: reset the chosen token without advancing it.
    const resetPlayer = (playerId) => {
        setPlayerPositions(prevPositions => prevPositions.map(player =>
            player.id === playerId ? { ...player, position: 0, isInJail: false } : player
        ));
    };

    // Explicit preview placement only; this does not enforce jail rules.
    const setPlayerJailPreview = (playerId, isInJail) => {
        setPlayerPositions(players => players.map(player =>
            player.id === playerId ? { ...player, position: jailPosition, isInJail } : player
        ));
    };

    const value = {
        playerPositions,
        movePlayer,
        resetPlayer,
        setPlayerJailPreview,
    };

    return (
        <GameContext.Provider value={value}>
            {children}
        </GameContext.Provider>
    );
};
