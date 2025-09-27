import React, { createContext, useContext, useEffect, useRef, useState } from "react";

const WSContext = createContext(null);

export const WebSocketProvider = ({ url, children }) => {
  const ws = useRef(null);
  const [isConnected, setIsConnected] = useState(false);
  const subscribers = useRef(new Map()); // Map<messageType, Set<callback>>

  useEffect(() => {
    ws.current = new WebSocket(url);

    ws.current.onopen = () => setIsConnected(true);
    ws.current.onclose = () => setIsConnected(false);

    ws.current.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        const { type, payload } = data;
        if (subscribers.current.has(type)) {
          subscribers.current.get(type).forEach((callback) => callback(payload));
        }
      } catch (err) {
        console.error("Failed to parse WS message", err);
      }
    };

    return () => {
      ws.current.close();
    };
  }, [url]);

  const sendMessage = (type, payload) => {
    if (ws.current && ws.current.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify({ type, payload }));
    } else {
      console.warn("WebSocket not connected.");
    }
  };

  const subscribe = (type, callback) => {
    if (!subscribers.current.has(type)) {
      subscribers.current.set(type, new Set());
    }
    subscribers.current.get(type).add(callback);

    return () => {
      subscribers.current.get(type).delete(callback);
      if (subscribers.current.get(type).size === 0) {
        subscribers.current.delete(type);
      }
    };
  };

  return (
    <WSContext.Provider value={{ isConnected, sendMessage, subscribe }}>
      {children}
    </WSContext.Provider>
  );
};

export const useWebSocket = () => {
  const context = useContext(WSContext);
  if (!context) throw new Error("useWebSocket must be used within WebSocketProvider");
  return context;
};
