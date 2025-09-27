import React, { useState, useEffect } from "react";
import { v4 as uuidv4 } from "uuid";
import { useWebSocket } from "../WebSocketProvider";
import TestPannel from '../TestPannel';

import '../css/Lobby.css';



const Lobby = () => {
  const [userId, setUserId] = useState("");
  const [users, setUsers] = useState([]);
  const { sendMessage, subscribe, isConnected } = useWebSocket();

  useEffect(() => {
    const shortId = uuidv4().split("-")[0];
    setUserId(`user-${shortId}`);
  }, []);

  useEffect(() => {
    const unsubscribe = subscribe("lobbyUpdate", (userList) => {
      setUsers(userList);
    });
    return unsubscribe;
  }, [subscribe]);

  const handleJoinLobby = () => {
    sendMessage("joinLobby", { userId });
  };

  return (
    <div className="screen">
      <div className="box">
        <div className="topSection">
          <div>{userId}</div>
          <button
            className="joinButton"
            onClick={handleJoinLobby}
            disabled={!isConnected}
          >
            Join Lobby
          </button>
        </div>

        <div className="bottomSection">
          <h3>Lobby</h3>
          <div className="segmentContainer">
            {[...users, ...Array(4 - users.length).fill(null)]
              .slice(0, 4)
              .map((user, index) => (
                <div key={index} className="segmentBox">
                  {user ? (
                    <div className="segmentContent">{user}</div>
                  ) : null}
                </div>
              ))}
          </div>
        </div>
      </div>
      <TestPannel/>
    </div>
  );
};



export default Lobby;
