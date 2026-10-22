import React from "react";
import GameBoard from "./board/GameBoard";
import PlayerLegend from "./board/PlayerLegend";
import TestBoardPannel from "./panels/TestBoardPannel";
import { GameProvider } from "./context/GameContext";

const Game = () => {

    return (
        <GameProvider>
            <TestBoardPannel />
            <GameBoard />
            <PlayerLegend />
        </GameProvider>
    );
}

export default Game;