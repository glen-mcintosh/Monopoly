import React, { createContext, useState, useContext, useEffect } from 'react';
import { boardConfig } from '../board/BoardConfig'; 

const GameContext = createContext();
const jailPosition = boardConfig.findIndex(tile => tile.showJailBox);

export const useGame = () => {
    return useContext(GameContext);
};

export const GameProvider = ({ children, profiles, authoritativePlayers }) => {

    const [playerPositions, setPlayerPositions] = useState([
        { id: 1, position: 0, isInJail: false, color: '#f44336' },
        { id: 2, position: 0, isInJail: false, color: '#2196f3' },
        { id: 3, position: 0, isInJail: false, color: '#4caf50' },
        { id: 4, position: 0, isInJail: false, color: '#ffeb3b' },
    ]);

    useEffect(() => {
        if (!Array.isArray(profiles)) return;
        setPlayerPositions(previous => {
            if (!profiles.length) {
                if (!previous.some(player => player.userId)) return previous;
                return [1, 2, 3, 4].map((id, index) => ({ id, position: 0, isInJail: false, color: ['#f44336', '#2196f3', '#4caf50', '#ffeb3b'][index] }));
            }
            return profiles.map((profile, index) => {
                const prior = previous.find(player => player.userId === profile.userId);
                const id = profile.number || index + 1;
                return { position: 0, isInJail: false, ...prior, id, userId: profile.userId,
                    displayName: profile.displayName,
                    color: profile.color || ['#f44336', '#2196f3', '#4caf50', '#ffeb3b'][(id - 1) % 4] };
            });
        });
    }, [profiles]);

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
        playerPositions: authoritativePlayers || playerPositions,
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
