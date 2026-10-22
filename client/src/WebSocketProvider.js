import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const WSContext = createContext(null);

export const WebSocketProvider = ({ url, children }) => {
  const ws = useRef(null);
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const subscribers = useRef(new Map());

  useEffect(() => {
    let stopped = false;
    let retryTimer;
    let attempts = 0;
    const scheduleRetry = () => {
      if (stopped || retryTimer) return;
      setConnectionStatus('disconnected');
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        connect();
      }, Math.min(1000 * 2 ** attempts++, 8000));
    };
    const connect = () => {
      if (stopped) return;
      setConnectionStatus('connecting');
      let socket;
      try { socket = new WebSocket(url); } catch { scheduleRetry(); return; }
      ws.current = socket;
      const isCurrent = () => !stopped && ws.current === socket;
      socket.onopen = () => {
        if (!isCurrent()) return;
        attempts = 0;
        clearTimeout(retryTimer);
        retryTimer = undefined;
        setConnectionStatus('connected');
      };
      socket.onclose = () => { if (isCurrent()) scheduleRetry(); };
      socket.onerror = () => {
        if (!isCurrent()) return;
        scheduleRetry();
        socket.close();
      };
      socket.onmessage = event => {
        if (!isCurrent()) return;
        try {
          const { type, payload } = JSON.parse(event.data);
          subscribers.current.get(type)?.forEach(callback => callback(payload));
        } catch (error) {
          console.error('Failed to handle WebSocket message', error);
        }
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      const socket = ws.current;
      if (socket) {
        socket.onopen = null;
        socket.onclose = null;
        socket.onerror = null;
        socket.onmessage = null;
        socket.close();
      }
      ws.current = null;
    };
  }, [url]);

  const sendMessage = useCallback((type, payload) => {
    if (ws.current?.readyState !== WebSocket.OPEN) return false;
    try {
      ws.current.send(JSON.stringify({ type, payload }));
      return true;
    } catch {
      return false;
    }
  }, []);

  const subscribe = useCallback((type, callback) => {
    if (!subscribers.current.has(type)) subscribers.current.set(type, new Set());
    const listeners = subscribers.current.get(type);
    listeners.add(callback);
    return () => {
      listeners.delete(callback);
      if (listeners.size === 0 && subscribers.current.get(type) === listeners) {
        subscribers.current.delete(type);
      }
    };
  }, []);

  return (
    <WSContext.Provider value={{ connectionStatus, isConnected: connectionStatus === 'connected', sendMessage, subscribe }}>
      {children}
    </WSContext.Provider>
  );
};

export const useWebSocket = () => {
  const context = useContext(WSContext);
  if (!context) throw new Error('useWebSocket must be used within WebSocketProvider');
  return context;
};
