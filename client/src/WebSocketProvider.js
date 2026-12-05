import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { isGameSnapshot, reconcileGameSnapshot } from './network/gameSnapshots';

const WSContext = createContext(null);
const validProfiles = profiles => profiles.filter(player => player && typeof player.userId === 'string'
  && typeof player.displayName === 'string' && typeof player.color === 'string');

export const WebSocketProvider = ({ url, children }) => {
  const ws = useRef(null);
  const identity = useRef(null);
  const latest = useRef(null);
  const syncControl = useRef(null);
  const syncSequence = useRef(0);
  const syncReady = useRef(false);
  const membership = useRef(null);
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const [players, setPlayers] = useState([]);
  const [hasProfileSnapshot, setHasProfileSnapshot] = useState(false);
  const [gameState, setGameState] = useState(null);
  const [currentUserId, setCurrentUserId] = useState(null);
  const [isGameSynchronized, setIsGameSynchronized] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [syncReason, setSyncReason] = useState(null);
  const [gameEvent, setGameEvent] = useState(null);
  const eventSequence = useRef(0);
  const subscribers = useRef(new Map());

  useEffect(() => {
    let stopped = false;
    let retryTimer;
    let syncTimer;
    let syncRetryTimer;
    let attempts = 0;
    const ready = value => { syncReady.current = value; setIsGameSynchronized(value); };
    const scheduleRetry = () => {
      if (stopped || retryTimer) return;
      clearTimeout(syncTimer); clearTimeout(syncRetryTimer); syncRetryTimer = undefined; syncControl.current = null;
      setConnectionStatus('disconnected'); membership.current = null; setCurrentUserId(null); ready(false); setSyncError('');
      retryTimer = setTimeout(() => {
        retryTimer = undefined; connect();
      }, Math.min(1000 * 2 ** attempts++, 8000));
    };
    const connect = () => {
      if (stopped) return;
      setConnectionStatus('connecting'); membership.current = null; setCurrentUserId(null); ready(false); setSyncError('');
      const connectCursor = latest.current;
      let socket;
      let instance = null;
      let boundId = null;
      let pendingSync = null;
      let closed = false;
      let syncAttempts = 0;
      try { socket = new WebSocket(url); } catch { scheduleRetry(); return; }
      ws.current = socket;
      const isCurrent = () => !stopped && !closed && ws.current === socket;
      const scheduleSyncRetry = () => {
        if (!isCurrent() || !boundId || syncRetryTimer) return;
        syncRetryTimer = setTimeout(() => {
          syncRetryTimer = undefined;
          if (isCurrent() && boundId) requestSync();
        }, Math.min(1000 * 2 ** Math.min(syncAttempts++, 3), 8000));
      };
      const requestSync = (cursor = latest.current) => {
        if (!isCurrent() || socket.readyState !== WebSocket.OPEN || !boundId || pendingSync) return false;
        clearTimeout(syncRetryTimer); syncRetryTimer = undefined;
        const requestId = `sync-${++syncSequence.current}`;
        pendingSync = { requestId, userId: boundId, baseline: latest.current };
        ready(false); setSyncError('');
        try {
          socket.send(JSON.stringify({ type: 'syncGame', payload: { userId: boundId, requestId,
            knownServerInstanceId: cursor?.serverInstanceId || null, knownGameId: cursor?.gameId || null,
            knownStateVersion: cursor?.stateVersion || 0, knownRevision: cursor?.revision || 0 } }));
        } catch {
          pendingSync = null; setSyncError('Unable to synchronize with the server. Retrying automatically.'); scheduleSyncRetry(); return false;
        }
        clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
          if (!isCurrent()) return;
          pendingSync = null; ready(false); setSyncError('Server synchronization timed out. Retrying automatically.'); scheduleSyncRetry();
        }, 10000);
        return true;
      };
      syncControl.current = () => requestSync();
      const accept = (snapshot, authoritative = false) => {
        if (!isGameSnapshot(snapshot) || (instance && snapshot.serverInstanceId !== instance)) return false;
        instance = snapshot.serverInstanceId;
        const previous = latest.current;
        const next = reconcileGameSnapshot(previous, snapshot, instance, authoritative);
        if (next !== previous) {
          let event = null;
          if (previous && previous.serverInstanceId !== next.serverInstanceId) event = 'SERVER_RESTART';
          else if (previous && (previous.lobbyGeneration !== next.lobbyGeneration || (previous.gameId && !next.gameId))) event = 'GAME_RESET';
          else if (previous?.gameId && next.gameId && previous.gameId !== next.gameId) event = 'GAME_CHANGED';
          if (event) setGameEvent({ id: ++eventSequence.current, reason: event, gameId: next.gameId, previousGameId: previous.gameId });
          else if (previous && !previous.gameId && next.gameId) setGameEvent(null);
          if (previous && previous.serverInstanceId !== next.serverInstanceId) setSyncReason('SERVER_RESTART');
          else if (previous && (previous.lobbyGeneration !== next.lobbyGeneration || (previous.gameId && !next.gameId))) setSyncReason('GAME_RESET');
          else if (previous && previous.gameId !== next.gameId) setSyncReason('GAME_CHANGED');
          latest.current = next; setGameState(next);
          setPlayers(validProfiles(next.lobbyPlayers)); setHasProfileSnapshot(true);
        }
        return true;
      };
      socket.onopen = () => {
        if (!isCurrent()) return;
        attempts = 0; clearTimeout(retryTimer); retryTimer = undefined;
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
      socket.onclose = () => { if (isCurrent()) { closed = true; scheduleRetry(); } };
      socket.onerror = () => { if (isCurrent()) { closed = true; scheduleRetry(); socket.close(); } };
      socket.onmessage = event => {
        if (!isCurrent()) return;
        try {
          const { type, payload } = JSON.parse(event.data);
          let deliverSync = false;
          let deliverState = false;
          let dispatchedPayload = payload;
          if (type === 'lobbyStatus' && payload && typeof payload === 'object') {
            const previousId = boundId;
            boundId = typeof payload.userId === 'string' ? payload.userId : null;
            membership.current = boundId; setCurrentUserId(boundId);
            if (!boundId) { pendingSync = null; clearTimeout(syncTimer); clearTimeout(syncRetryTimer); syncRetryTimer = undefined; syncAttempts = 0; ready(false); }
            else if (previousId !== boundId) requestSync(connectCursor);
          }
          if (type === 'gameState') {
            const previous = latest.current;
            const accepted = accept(payload);
            deliverState = accepted && latest.current !== previous;
            if (!accepted) requestSync();
            else if (!boundId && !pendingSync) ready(true);
          }
          if (type === 'gameSync' && pendingSync && payload?.requestId === pendingSync.requestId
              && payload.userId === boundId) {
            const force = payload.reason === 'CURSOR_AHEAD' && latest.current === pendingSync.baseline;
            if (accept(payload.snapshot, force)) {
              deliverSync = true; dispatchedPayload = { ...payload, snapshot: latest.current }; pendingSync = null; clearTimeout(syncTimer); clearTimeout(syncRetryTimer); syncRetryTimer = undefined; syncAttempts = 0; ready(true); setSyncError('');
              if (payload.reason !== 'CURRENT') setSyncReason(payload.reason);
            }
          }
          if (type === 'lobbyProfiles' && Array.isArray(payload) && !latest.current) {
            setPlayers(validProfiles(payload)); setHasProfileSnapshot(true);
          }
          if (type === 'lobbyError') {
            if (payload?.requestType === 'syncGame' && payload.requestId === pendingSync?.requestId) {
              pendingSync = null; clearTimeout(syncTimer); ready(false);
              setSyncError((typeof payload.message === 'string' ? payload.message : 'Unable to synchronize with the server.') + ' Retrying automatically.'); scheduleSyncRetry();
            } else if (['STALE_STATE', 'STALE_TURN', 'WRONG_GAME', 'GAME_NOT_STARTED'].includes(payload?.code)) requestSync();
          }
          // Subscribers cannot regress the shared state through an ignored old snapshot.
          if ((type !== 'gameState' || deliverState) && (type !== 'gameSync' || deliverSync)) subscribers.current.get(type)?.forEach(callback => callback(dispatchedPayload));
        } catch (error) { console.error('Failed to handle WebSocket message', error); }
      };
    };
    connect();
    return () => {
      stopped = true; clearTimeout(retryTimer); clearTimeout(syncTimer); clearTimeout(syncRetryTimer);
      syncControl.current = null; syncReady.current = false; membership.current = null;
      const socket = ws.current;
      if (socket) {
        socket.onopen = null; socket.onclose = null; socket.onerror = null; socket.onmessage = null; socket.close();
      }
      ws.current = null;
    };
  }, [url]);

  const sendMessage = useCallback((type, payload) => {
    if (ws.current?.readyState !== WebSocket.OPEN) return false;
    if (['startGame', 'rollDice', 'endTurn'].includes(type) && (!syncReady.current || !membership.current)) return false;
    try {
      ws.current.send(JSON.stringify({ type, payload }));
      if (['identifyPlayer', 'joinLobby'].includes(type) && typeof payload?.userId === 'string') identity.current = payload.userId;
      return true;
    } catch { return false; }
  }, []);
  const dismissGameEvent = useCallback(() => setGameEvent(null), []);
  const resyncGame = useCallback(() => syncControl.current?.() || false, []);
  const subscribe = useCallback((type, callback) => {
    if (!subscribers.current.has(type)) subscribers.current.set(type, new Set());
    const listeners = subscribers.current.get(type); listeners.add(callback);
    return () => {
      listeners.delete(callback);
      if (listeners.size === 0 && subscribers.current.get(type) === listeners) subscribers.current.delete(type);
    };
  }, []);

  return <WSContext.Provider value={{ players, hasProfileSnapshot, gameState, currentUserId,
    connectionStatus, isConnected: connectionStatus === 'connected', isGameSynchronized, syncError, syncReason,
    resyncGame, sendMessage, subscribe, gameEvent, dismissGameEvent }}>{children}</WSContext.Provider>;
};

export const useWebSocket = () => {
  const context = useContext(WSContext);
  if (!context) throw new Error('useWebSocket must be used within WebSocketProvider');
  return context;
};
export const useOptionalWebSocket = () => useContext(WSContext);
