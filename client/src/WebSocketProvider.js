import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const WSContext = createContext(null);

export const WebSocketProvider = ({ url, children }) => {
  const ws = useRef(null);
  const identity = useRef(null);
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const [players, setPlayers] = useState([]);
  const [gameState, setGameState] = useState(null);
  const [currentUserId, setCurrentUserId] = useState(null);
  const [hasProfileSnapshot, setHasProfileSnapshot] = useState(false);
  const subscribers = useRef(new Map());

  useEffect(() => {
    let stopped = false;
    let retryTimer;
    let attempts = 0;
    const scheduleRetry = () => {
      if (stopped || retryTimer) return;
      setConnectionStatus('disconnected');
      setCurrentUserId(null);
      setGameState(null);
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        connect();
      }, Math.min(1000 * 2 ** attempts++, 8000));
    };
    const connect = () => {
      if (stopped) return;
      setConnectionStatus('connecting');
      setCurrentUserId(null);
      setGameState(null);
      let socket;
      try { socket = new WebSocket(url); } catch { scheduleRetry(); return; }
      ws.current = socket;
      const isCurrent = () => !stopped && ws.current === socket;
      socket.onopen = () => {
        if (!isCurrent()) return;
        attempts = 0;
        clearTimeout(retryTimer);
        retryTimer = undefined;
        // Resume membership on board routes as well as the lobby.
        let userId = identity.current;
        if (!userId) {
          try { userId = localStorage.getItem('monopoly.playerId'); } catch { /* Storage is optional. */ }
        }
        if (/^user-[a-z0-9]{8}$/i.test(userId || '')) {
          identity.current = userId;
          socket.send(JSON.stringify({ type: 'identifyPlayer', payload: { userId } }));
        }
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
          if (type === 'lobbyStatus' && payload && typeof payload === 'object') {
            setCurrentUserId(typeof payload.userId === 'string' ? payload.userId : null);
          }
          if (type === 'gameState' && payload && ['WAITING', 'STARTED'].includes(payload.status)
              && Array.isArray(payload.players)) setGameState(payload);
          if (type === 'lobbyProfiles' && Array.isArray(payload)) {
            setPlayers(payload.filter(player => player && typeof player.userId === 'string' && typeof player.displayName === 'string' && typeof player.color === 'string'));
            setHasProfileSnapshot(true);
          }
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
      if (['identifyPlayer', 'joinLobby'].includes(type) && typeof payload?.userId === 'string') identity.current = payload.userId;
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
    <WSContext.Provider value={{ players, hasProfileSnapshot, gameState, currentUserId, connectionStatus, isConnected: connectionStatus === 'connected', sendMessage, subscribe }}>
      {children}
    </WSContext.Provider>
  );
};

export const useWebSocket = () => {
  const context = useContext(WSContext);
  if (!context) throw new Error('useWebSocket must be used within WebSocketProvider');
  return context;
};

// Standalone board previews can render without a WebSocket provider.
export const useOptionalWebSocket = () => useContext(WSContext);
