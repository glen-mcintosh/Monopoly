import React from "react";
import GameBoard from "./board/GameBoard";
import PlayerLegend from "./board/PlayerLegend";
import TestBoardPannel from "./panels/TestBoardPannel";
import { useOptionalWebSocket } from "./WebSocketProvider";
import { GameProvider } from "./context/GameContext";

const Game = () => {
    const connection = useOptionalWebSocket();

    return (
        <GameProvider profiles={connection?.hasProfileSnapshot ? connection.players : undefined}>
            <TestBoardPannel />
            <GameBoard />
            <PlayerLegend />
        </GameProvider>
    );
}

export default Game;