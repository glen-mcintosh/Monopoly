import React from "react";
import GameBoard from "./board/GameBoard";
import TestBoardPannel from "./panels/TestBoardPannel";
import { GameProvider } from "./context/GameContext";

const Game = () => {

    return (
        <GameProvider>
            <TestBoardPannel />
            <GameBoard />
        </GameProvider>
    );
}

export default Game;