import React from "react";
import GameBoard from "./board/GameBoard";
import PlayerLegend from "./board/PlayerLegend";
import BoardPreviewPanel from "./preview/BoardPreviewPanel";
import { useOptionalWebSocket } from "./WebSocketProvider";
import { GameProvider } from "./context/GameContext";

const Game = () => {
    const connection = useOptionalWebSocket();

    return (
        <GameProvider profiles={connection?.hasProfileSnapshot ? connection.players : undefined}>
            <BoardPreviewPanel />
            <GameBoard />
            <PlayerLegend />
        </GameProvider>
    );
}

export default Game;