import React, { useState, useEffect, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useWebSocket } from '../WebSocketProvider';
import GameRecovery from '../gameplay/GameRecovery';
import GameStart from './GameStart';
import LiveGame from '../LiveGame';
import LobbyDevTools from '../preview/LobbyDevTools';
import PlayerAvatar from '../players/PlayerAvatar';
import { playerColors } from '../players/colors';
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

const PROFILE_KEY = 'monopoly.profile';
const savedProfile = userId => {
  try {
    const profile = JSON.parse(localStorage.getItem(PROFILE_KEY));
    if (profile && profile.userId === userId && typeof profile.displayName === 'string') {
      const displayName = profile.tokenId && ['Player', 'Play'].includes(profile.displayName) ? '' : profile.displayName;
      return { displayName };
    }
  } catch { /* A new profile can still be chosen. */ }
  return { displayName: '' };
};
const statusLabels = { connecting: 'Connecting', connected: 'Connected', disconnected: 'Disconnected' };

const Lobby = () => {
  const [userId] = useState(getPlayerId);
  const [users, setUsers] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [draft, setDraft] = useState(() => {
    const saved = savedProfile(userId);
    return { displayName: saved.displayName === userId ? '' : saved.displayName };
  });
  const [nameFocused, setNameFocused] = useState(false);
  const profileVersion = useRef('');
  const [memberId, setMemberId] = useState(null);
  const [developmentTools, setDevelopmentTools] = useState(false);
  const [pending, setPending] = useState(null);
  const [joinError, setJoinError] = useState('');
  const connection = useWebSocket();
  const { sendMessage, subscribe, connectionStatus, isConnected, gameState } = connection;
  const hasJoined = isConnected && memberId === userId && users.includes(userId);
  const ownProfile = profiles.find(player => player.userId === userId);
  const name = draft.displayName.trim();
  const nameCharacters = Array.from(name);
  const validName = nameCharacters.length <= 24 && nameCharacters.every(character => {
    const code = character.codePointAt(0);
    return code >= 32 && (code < 127 || code > 159);
  });
  const unchanged = !ownProfile || ownProfile.displayName === (name || userId);

  useEffect(() => {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify({ userId, ...draft })); } catch { /* Storage is optional. */ }
  }, [draft, userId]);

  useEffect(() => {
    const adopt = (profile, force = false) => {
      if (!profile || profile.userId !== userId || !playerColors.includes(profile.color) || typeof profile.displayName !== 'string') return;
      const version = JSON.stringify([profile.displayName, profile.color]);
      if (force || version !== profileVersion.current) {
        profileVersion.current = version;
        setDraft({ displayName: profile.displayName === userId ? '' : profile.displayName });
      }
    };
    const releases = [
      subscribe('lobbyUpdate', userList => {
        if (Array.isArray(userList)) setUsers([...new Set(userList.filter(user => typeof user === 'string' && user.trim()))]);
      }),
      subscribe('lobbyProfiles', playerList => {
        if (!Array.isArray(playerList)) return;
        const valid = playerList.filter(player => player && typeof player.userId === 'string' && typeof player.displayName === 'string' && playerColors.includes(player.color));
        setProfiles(valid);
        adopt(valid.find(player => player.userId === userId));
      }),
      subscribe('lobbyStatus', status => {
        if (!status || typeof status !== 'object') return;
        setMemberId(typeof status.userId === 'string' ? status.userId : null);
        setDevelopmentTools(status.developmentTools === true);
        if (status.userId === userId) { adopt(status.profile, true); setPending(null); setJoinError(''); }
      }),
      subscribe('lobbyError', error => {
        if (typeof error?.message !== 'string') return;
        setPending(null); setJoinError(error.message);
      }),
    ];
    return () => releases.forEach(release => release());
  }, [subscribe, userId]);

  useEffect(() => {
    if (isConnected) sendMessage('identifyPlayer', { userId });
    else { setMemberId(null); setDevelopmentTools(false); setPending(null); setJoinError(''); }
  }, [isConnected, sendMessage, userId]);

  useEffect(() => {
    if (!pending) return;
    const timeout = setTimeout(() => { setPending(null); setJoinError('No confirmation received. Try again.'); }, 10000);
    return () => clearTimeout(timeout);
  }, [pending]);

  const submit = event => {
    event.preventDefault();
    if (!isConnected || pending || !validName || (hasJoined && unchanged)) return;
    const type = hasJoined ? 'updateProfile' : 'joinLobby';
    setJoinError('');
    if (sendMessage(type, { userId, displayName: name || userId })) setPending(type);
    else setJoinError('Unable to send your join request. Check the connection and try again.');
  };
  const joinHint = !isConnected
    ? connectionStatus === 'connecting' ? 'Connecting to the lobby server. You can join once connected.' : 'Connection lost. Reconnecting automatically when the server is available.'
    : !validName ? 'Use up to 24 characters without control characters.'
    : pending ? 'Waiting for server confirmation…' : hasJoined ? 'You are in the lobby. Edit your display name below.' : 'Choose a display name or use your player ID, then join the lobby.';
  const seats = Array(Math.max(4, users.length)).fill(null);
  users.forEach((id, index) => {
    const player = profiles.find(profile => profile.userId === id)
      || { userId: id, displayName: id === userId ? name || userId : id, number: index + 1 };
    const desired = Number.isInteger(player.number) && player.number > 0 && player.number <= seats.length ? player.number - 1 : index;
    const slot = seats[desired] === null ? desired : seats.indexOf(null);
    seats[slot] = player;
  });

  if (gameState?.status === 'STARTED') return <LiveGame connection={connection} />;
  return (
    <main className="lobby-screen"><div className="lobby-layout">
      <section className="lobby-card" aria-labelledby="lobby-title">
        <header className="lobby-header">
          <div><p className="lobby-eyebrow">Monopoly</p><h1 id="lobby-title">The lobby</h1></div>
          <span role="status" className={`lobby-connection lobby-connection-${connectionStatus}`}><span aria-hidden="true" />{statusLabels[connectionStatus]}</span>
        </header>
        <GameRecovery connection={connection} />
        <p className="lobby-intro">Gather your players around the board.</p>
        <div className="lobby-roster-heading"><h2>Players</h2><span role="status">{users.length} {users.length === 1 ? 'player' : 'players'}</span></div>
        {!isConnected && users.length > 0 && <p className="lobby-note">Showing the last known player list.</p>}
        {users.length > 4 && <p className="lobby-note">More than four players were reported. All are listed below.</p>}
        <ol className="lobby-seats" aria-label="Lobby seats">
          {seats.map((player, index) => <li key={index} className={`lobby-seat ${player ? 'lobby-seat-occupied' : ''}`}>
            {player ? <PlayerAvatar player={{ ...player, id: player.number || index + 1 }} /> : <span className="lobby-seat-number" aria-hidden="true">{index + 1}</span>}
            <div><span className="lobby-seat-label">Seat {player?.number || index + 1}</span><strong>{player?.displayName || 'Waiting for a player'}</strong></div>
            {player?.userId === userId && <span className="lobby-you">You</span>}
          </li>)}
        </ol>
        <GameStart connection={connection} />
        <form className="lobby-profile" onSubmit={submit}>
          <label htmlFor="display-name">Your display name</label>
          <input id="display-name" value={draft.displayName}
            placeholder={nameFocused ? '' : userId} onFocus={() => setNameFocused(true)} onBlur={() => setNameFocused(false)} aria-describedby="display-name-hint"
            disabled={!!pending} onChange={event => setDraft({ ...draft, displayName: event.target.value })} autoComplete="off" />
          <p id="display-name-hint" className="lobby-note">Optional, up to 24 characters. Leave blank to use your player ID.</p>

          <div className="lobby-join">
            <button type="submit" className="lobby-join-button" disabled={!isConnected || !!pending || !validName || (hasJoined && unchanged) || (!hasJoined && gameState?.lobbyPlayers?.length >= 4)} aria-describedby="lobby-join-hint">
              {pending === 'updateProfile' ? 'Saving…' : pending ? 'Joining…' : hasJoined ? unchanged ? 'Joined' : 'Save profile' : 'Join Lobby'}
            </button>
            <p id="lobby-join-hint">{joinHint}</p>
            {joinError && <p role="alert" className="lobby-error">{joinError}</p>}
          </div>
        </form>
      </section>
      {process.env.NODE_ENV !== 'production' && developmentTools && <LobbyDevTools />}
    </div></main>
  );
};
export default Lobby;
