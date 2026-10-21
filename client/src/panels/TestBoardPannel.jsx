import React from "react";
import { useGame } from "../context/GameContext"; 

import "./../css/TestBoardPannel.css"





const ButtonRow = ({title, playerId}) => {

const { movePlayer } = useGame();

  return (
    <div className="button-row">
      <span>{title}</span>  
      <button onClick={() => movePlayer(playerId, 0)}>Start</button>
      <button onClick={() => movePlayer(playerId, 1)}>Move 1</button>
      <button onClick={() => movePlayer(playerId, 6)}>Move 6</button>
    </div>
  );
}


const TestBoardPannel = () => {

    

    return (
        
        <div className="side-panel">
            <h2 className="side-panel-title">Board Preview</h2>
                <ButtonRow title={"Player 1 Move"} playerId={1}/>
                <ButtonRow title={"Player 2 Move"} playerId={2}/>
                <ButtonRow title={"Player 3 Move"} playerId={3}/>
                <ButtonRow title={"Player 4 Move"} playerId={4}/>
            <ul className="side-panel-nav"/> 
        </div>
    );
};

export default TestBoardPannel;
