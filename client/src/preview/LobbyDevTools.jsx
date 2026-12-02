import React from 'react';
import { useWebSocket } from '../WebSocketProvider';

const LobbyDevTools = () => {
  const { sendMessage, isConnected } = useWebSocket();
  return (
    <details className="lobby-dev-tools">
      <summary>Developer tools</summary>
      <p>Clear the shared player list while testing the lobby.</p>
      <button type="button" onClick={() => sendMessage('clearLobby', {})}
        disabled={!isConnected}>Clear Lobby</button>
    </details>
  );
};

export default LobbyDevTools;
