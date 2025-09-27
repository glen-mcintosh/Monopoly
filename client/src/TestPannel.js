import React from "react";
import { useWebSocket } from "./WebSocketProvider";

const TestPanel = () => {
  const { sendMessage, isConnected } = useWebSocket();

  const handleClear = () => {
    sendMessage("clearLobby", {});
    
  };

  return (
    <div style={styles.panel}>
      <button onClick={handleClear} disabled={!isConnected} style={styles.button}>
        Clear Lobby
      </button>
    </div>
  );
};

const styles = {
  panel: {
    marginTop: "20px",
    padding: "16px",
    backgroundColor: "#eee",
    borderRadius: "8px",
    textAlign: "center",
  },
  button: {
    padding: "10px 16px",
    backgroundColor: "#dc3545",
    color: "#fff",
    border: "none",
    borderRadius: "6px",
    cursor: "pointer",
  },
};

export default TestPanel;
