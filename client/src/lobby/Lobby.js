import React, { useState, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useWebSocket } from '../WebSocketProvider';
import TestPanel from '../TestPannel';
import '../css/Lobby.css';

const PLAYER_ID_KEY = 'monopoly.playerId';
const getPlayerId = () => {
  try {
    const saved = localStorage.getItem(PLAYER_ID_KEY);
    if (/^user-[a-z0-9]{8}$/i.test(saved || '')) return saved;
  } catch {
    // Browser storage may be unavailable; keep this visit usable.
  }
  const userId = `user-${uuidv4().split('-')[0]}`;
  try { localStorage.setItem(PLAYER_ID_KEY, userId); } catch { /* Keep an in-memory ID for this visit. */ }
  return userId;
};

const statusLabels = { connecting: 'Connecting', connected: 'Connected', disconnected: 'Disconnected' };

const Lobby = () => {
  const [userId] = useState(getPlayerId);
  const [users, setUsers] = useState([]);
  const [memberId, setMemberId] = useState(null);
  const [developmentTools, setDevelopmentTools] = useState(false);
  const [isJoining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState('');
  const { sendMessage, subscribe, connectionStatus, isConnected } = useWebSocket();
  const hasJoined = isConnected && memberId === userId && users.includes(userId);

  useEffect(() => subscribe('lobbyUpdate', userList => {
    // The server currently sends user IDs as strings; ignore malformed entries.
    if (Array.isArray(userList)) setUsers([...new Set(userList.filter(user => typeof user === 'string' && user.trim()))]);
  }), [subscribe]);

  useEffect(() => subscribe('lobbyStatus', status => {
    if (!status || typeof status !== 'object') return;
    setMemberId(typeof status.userId === 'string' ? status.userId : null);
    setDevelopmentTools(status.developmentTools === true);
    if (status.userId === userId) { setJoining(false); setJoinError(''); }
  }), [subscribe, userId]);

  useEffect(() => subscribe('lobbyError', error => {
    if (typeof error?.message !== 'string') return;
    setJoining(false);
    setJoinError(error.message);
  }), [subscribe]);

  useEffect(() => {
    if (isConnected) sendMessage('identifyPlayer', { userId });
    else {
      setMemberId(null);
      setDevelopmentTools(false);
      setJoining(false);
      setJoinError('');
    }
  }, [isConnected, sendMessage, userId]);

  useEffect(() => {
    if (hasJoined) { setJoining(false); setJoinError(''); }
  }, [hasJoined]);

  useEffect(() => {
    if (!isJoining) return;
    const timeout = setTimeout(() => {
      setJoining(false);
      setJoinError('No confirmation received. Try joining again.');
    }, 10000);
    return () => clearTimeout(timeout);
  }, [isJoining]);

  const handleJoinLobby = () => {
    if (!isConnected || isJoining || hasJoined) return;
    setJoinError('');
    if (sendMessage('joinLobby', { userId })) setJoining(true);
    else setJoinError('Unable to send your join request. Check the connection and try again.');
  };

  const joinHint = !isConnected
    ? connectionStatus === 'connecting' ? 'Connecting to the lobby server. You can join once connected.' : 'Connection lost. Reconnecting automatically when the server is available.'
    : hasJoined ? 'You are in the lobby.' : isJoining ? 'Waiting for the server to confirm your seat…' : 'Join to add yourself to the player list.';
  const seats = Array.from({ length: Math.max(4, users.length) }, (_, index) => users[index] || null);

  return (
    <main className="lobby-screen">
      <div className="lobby-layout">
        <section className="lobby-card" aria-labelledby="lobby-title">
          <header className="lobby-header">
            <div><p className="lobby-eyebrow">Monopoly</p><h1 id="lobby-title">The lobby</h1></div>
            <span role="status" className={`lobby-connection lobby-connection-${connectionStatus}`}>
              <span aria-hidden="true" />{statusLabels[connectionStatus]}
            </span>
          </header>
          <p className="lobby-intro">Gather your players around the board.</p>
          <div className="lobby-identity"><span>Your player ID</span><strong>{userId}</strong></div>
          <div className="lobby-roster-heading"><h2>Players</h2><span role="status">{users.length} {users.length === 1 ? 'player' : 'players'}</span></div>
          {!isConnected && users.length > 0 && <p className="lobby-note">Showing the last known player list.</p>}
          {users.length > 4 && <p className="lobby-note">More than four players were reported. All are listed below.</p>}
          <ol className="lobby-seats" aria-label="Lobby seats">
            {seats.map((user, index) => (
              <li key={index} className={`lobby-seat ${user ? 'lobby-seat-occupied' : ''}`}>
                <span className="lobby-seat-number" aria-hidden="true">{index + 1}</span>
                <div><span className="lobby-seat-label">Seat {index + 1}</span><strong>{user || 'Waiting for a player'}</strong></div>
                {user === userId && <span className="lobby-you">You</span>}
              </li>
            ))}
          </ol>
          <div className="lobby-join">
            <button type="button" className="lobby-join-button" onClick={handleJoinLobby}
              disabled={!isConnected || isJoining || hasJoined} aria-describedby="lobby-join-hint">
              {hasJoined ? 'Joined' : isJoining ? 'Joining…' : 'Join Lobby'}
            </button>
            <p id="lobby-join-hint">{joinHint}</p>
            {joinError && <p role="alert" className="lobby-error">{joinError}</p>}
          </div>
        </section>
        {process.env.NODE_ENV !== 'production' && developmentTools && <TestPanel />}
      </div>
    </main>
  );
};

export default Lobby;
