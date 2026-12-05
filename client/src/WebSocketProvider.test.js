import React, { useEffect, useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { WebSocketProvider, useWebSocket } from './WebSocketProvider';
import Lobby from './lobby/Lobby';
import Game from './Game';

jest.mock('uuid', () => ({ v4: () => '12345678-0000-0000-0000-000000000000' }));

let sockets;
const OriginalWebSocket = global.WebSocket;
beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  sockets = [];
  global.WebSocket = class {
    static OPEN = 1;
    constructor(url) { this.url = url; this.readyState = 0; this.close = jest.fn(); this.send = jest.fn(); sockets.push(this); }
  };
});
afterEach(() => { global.WebSocket = OriginalWebSocket; jest.useRealTimers(); });
const Consumer = () => {
  const { connectionStatus, isConnected, sendMessage, subscribe } = useWebSocket();
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(null);
  useEffect(() => subscribe('lobbyUpdate', payload => setMessage(payload.join(','))), [subscribe]);
  return <><p>{connectionStatus}</p><p>{isConnected ? 'online' : 'offline'}</p><p>{message}</p>
    <button onClick={() => setSent(sendMessage('joinLobby', { userId: 'test-user' }))}>Send</button>
    {sent !== null && <p>{sent ? 'sent' : 'not sent'}</p>}</>;
};

test('reports connecting, connected, and disconnected states and only sends on an open socket', () => {
  render(<WebSocketProvider url="ws://test"><Consumer /></WebSocketProvider>);
  expect(screen.getByText('connecting')).toBeInTheDocument();
  userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(screen.getByText('not sent')).toBeInTheDocument();
  act(() => { sockets[0].readyState = 1; sockets[0].onopen(); });
  expect(screen.getByText('online')).toBeInTheDocument();
  userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(sockets[0].send).toHaveBeenCalledWith(JSON.stringify({ type: 'joinLobby', payload: { userId: 'test-user' } }));
  expect(screen.getByText('sent')).toBeInTheDocument();
  act(() => sockets[0].onclose());
  expect(screen.getByText('disconnected')).toBeInTheDocument();
});

test('handles errors and preserves message subscriptions across connection renders', () => {
  render(<WebSocketProvider url="ws://test"><Consumer /></WebSocketProvider>);
  act(() => sockets[0].onopen());
  act(() => sockets[0].onmessage({ data: JSON.stringify({ type: 'lobbyUpdate', payload: ['alice'] }) }));
  expect(screen.getByText('alice')).toBeInTheDocument();
  act(() => sockets[0].onerror());
  expect(screen.getByText('disconnected')).toBeInTheDocument();
});

test('cleans up the old socket when the URL changes without closing the replacement', () => {
  const view = render(<WebSocketProvider url="ws://first"><Consumer /></WebSocketProvider>);
  view.rerender(<WebSocketProvider url="ws://second"><Consumer /></WebSocketProvider>);
  expect(sockets).toHaveLength(2);
  expect(sockets[0].close).toHaveBeenCalledTimes(1);
  expect(sockets[0].onclose).toBeNull();
  expect(sockets[1].close).not.toHaveBeenCalled();
  act(() => sockets[1].onopen());
  expect(screen.getByText('connected')).toBeInTheDocument();
  view.unmount();
  expect(sockets[1].close).toHaveBeenCalledTimes(1);
});


test('retries closed sockets with backoff and retains message subscriptions', () => {
  const view = render(<WebSocketProvider url="ws://test"><Consumer /></WebSocketProvider>);
  act(() => sockets[0].onclose());
  act(() => jest.advanceTimersByTime(1000));
  expect(sockets).toHaveLength(2);
  act(() => sockets[1].onclose());
  act(() => jest.advanceTimersByTime(1999));
  expect(sockets).toHaveLength(2);
  act(() => jest.advanceTimersByTime(1));
  expect(sockets).toHaveLength(3);
  act(() => { sockets[2].readyState = 1; sockets[2].onopen(); });
  act(() => sockets[2].onmessage({ data: JSON.stringify({ type: 'lobbyUpdate', payload: ['reconnected'] }) }));
  expect(screen.getByText('reconnected')).toBeInTheDocument();
  act(() => sockets[2].onclose());
  view.unmount();
  act(() => jest.advanceTimersByTime(10000));
  expect(sockets).toHaveLength(3);
});

test('error and close events schedule only one replacement socket', () => {
  render(<WebSocketProvider url="ws://test"><Consumer /></WebSocketProvider>);
  act(() => { sockets[0].onerror(); sockets[0].onclose(); });
  act(() => jest.advanceTimersByTime(1000));
  expect(sockets).toHaveLength(2);
});

test('lobby identifies its saved player again after reconnect and handles a server restart', () => {
  render(<WebSocketProvider url="ws://test"><Lobby /></WebSocketProvider>);
  const receive = (index, type, payload) => act(() => sockets[index].onmessage({ data: JSON.stringify({ type, payload }) }));
  const open = index => act(() => { sockets[index].readyState = 1; sockets[index].onopen(); });
  open(0);
  expect(sockets[0].send).toHaveBeenCalledWith(JSON.stringify({ type: 'identifyPlayer', payload: { userId: 'user-12345678' } }));
  receive(0, 'lobbyStatus', { userId: 'user-12345678', developmentTools: false });
  receive(0, 'lobbyUpdate', ['user-12345678']);
  expect(screen.getByRole('button', { name: 'Joined' })).toBeDisabled();
  act(() => { sockets[0].readyState = 3; sockets[0].onclose(); });
  expect(screen.getByText('Disconnected')).toBeInTheDocument();
  act(() => jest.advanceTimersByTime(1000));
  open(1);
  expect(sockets[1].send).toHaveBeenCalledWith(JSON.stringify({ type: 'identifyPlayer', payload: { userId: 'user-12345678' } }));
  receive(1, 'lobbyStatus', { userId: null, developmentTools: false });
  receive(1, 'lobbyUpdate', []);
  expect(screen.getByRole('button', { name: 'Join Lobby' })).toBeEnabled();
  userEvent.click(screen.getByRole('button', { name: 'Join Lobby' }));
  receive(1, 'lobbyStatus', { userId: 'user-12345678', developmentTools: false });
  receive(1, 'lobbyUpdate', ['user-12345678']);
  expect(screen.getByRole('button', { name: 'Joined' })).toBeDisabled();
});


test('server profile snapshots feed display names and matching colors into the board preview', () => {
  render(<WebSocketProvider url="ws://test"><Game /></WebSocketProvider>);
  act(() => sockets[0].onmessage({ data: JSON.stringify({ type: 'lobbyProfiles', payload: [
    { userId: 'generated-id', displayName: 'Morgan', color: '#4caf50', number: 1 },
  ] }) }));
  expect(screen.getByRole('img', { name: 'Morgan: GO' })).toHaveStyle({ color: '#4caf50' });
  expect(screen.getByRole('button', { name: 'Move Morgan (Player 1) forward' })).toBeInTheDocument();
});


test('board-only refresh and reconnect resume the stored lobby identity', () => {
  localStorage.setItem('monopoly.playerId', 'user-12345678');
  render(<WebSocketProvider url="ws://test"><Game /></WebSocketProvider>);
  const open = index => act(() => { sockets[index].readyState = 1; sockets[index].onopen(); });
  const identify = JSON.stringify({ type: 'identifyPlayer', payload: { userId: 'user-12345678' } });
  open(0);
  expect(sockets[0].send).toHaveBeenCalledWith(identify);
  act(() => { sockets[0].readyState = 3; sockets[0].onclose(); });
  act(() => jest.advanceTimersByTime(1000));
  open(1);
  expect(sockets[1].send).toHaveBeenCalledWith(identify);
});

test('the preview dice control uses cached server state and leaves local board positions alone', () => {
  localStorage.setItem('monopoly.playerId', 'user-12345678');
  const view = render(<WebSocketProvider url="ws://test"><Consumer /></WebSocketProvider>);
  const receive = (type, payload) => act(() => sockets[0].onmessage({ data: JSON.stringify({ type, payload }) }));
  act(() => { sockets[0].readyState = 1; sockets[0].onopen(); });
  const profiles = [
    { userId: 'user-12345678', displayName: 'Alice', color: '#2196f3', number: 1 },
    { userId: 'user-87654321', displayName: 'Bob', color: '#4caf50', number: 2 },
  ];
  receive('lobbyStatus', { userId: 'user-12345678' }); receive('lobbyProfiles', profiles);
  const state = { gameId: 'game-1', status: 'STARTED', players: profiles.map(player => ({ ...player, position: 0, connected: true })), hostUserId: 'user-12345678',
    activePlayerId: 'user-12345678', phase: 'AWAITING_ROLL', availableActions: ['ROLL_DICE'], turnNumber: 1, revision: 1, lastRoll: null,
    serverInstanceId: 'server-1', stateVersion: 1, lobbyGeneration: 1, lobbyPlayers: profiles };
  receive('gameState', state);
  const syncRequest = JSON.parse(sockets[0].send.mock.calls.find(([message]) => JSON.parse(message).type === 'syncGame')[0]);
  receive('gameSync', { requestId: syncRequest.payload.requestId, userId: 'user-12345678', reason: 'CURRENT', snapshot: state });
  view.rerender(<WebSocketProvider url="ws://test"><Game /></WebSocketProvider>);
  userEvent.click(screen.getByRole('button', { name: 'Roll test dice' }));
  expect(sockets[0].send).toHaveBeenLastCalledWith(JSON.stringify({ type: 'rollDice', payload: { userId: 'user-12345678', gameId: 'game-1', turnNumber: 1, requestId: '12345678-0000-0000-0000-000000000000', expectedRevision: 1 } }));
  receive('commandResult', { requestId: '12345678-0000-0000-0000-000000000000', requestType: 'rollDice', userId: 'user-12345678', gameId: state.gameId, turnNumber: 1, status: 'ACCEPTED', appliedRevision: 2 });
  receive('gameState', { ...state, phase: 'RESOLVING_SPACE', availableActions: [], revision: 2, stateVersion: 2,
    lastRoll: { gameId: 'game-1', userId: 'user-12345678', turnNumber: 1, die1: 2, die2: 5, total: 7, origin: 0, destination: 7 } });
  expect(screen.getByRole('status', { name: 'Server dice result' })).toHaveTextContent('2 + 5 = 7');
  expect(screen.getByRole('img', { name: 'Alice: GO' })).toBeInTheDocument();
  act(() => { sockets[0].readyState = 3; sockets[0].onclose(); });
  expect(screen.getByRole('button', { name: 'Roll test dice' })).toBeDisabled();
  act(() => jest.advanceTimersByTime(1000)); act(() => { sockets[1].readyState = 1; sockets[1].onopen(); });
  expect(screen.getByRole('button', { name: 'Roll test dice' })).toBeDisabled();
});

const recoveryState = (patch = {}) => ({
  status: 'STARTED', gameId: 'game-recovery', serverInstanceId: 'server-a', stateVersion: 1, revision: 1, lobbyGeneration: 1,
  players: [{ userId: 'user-12345678', displayName: 'Alice', color: '#2196f3', number: 1, position: 0, balance: 1500, isInJail: false, connected: true }],
  lobbyPlayers: [{ userId: 'user-12345678', displayName: 'Alice', color: '#2196f3', number: 1, connected: true }],
  hostUserId: 'user-12345678', activePlayerId: 'user-12345678', turnNumber: 1, phase: 'AWAITING_ROLL', availableActions: ['ROLL_DICE'], lastRoll: null, ...patch,
});
const RecoveryConsumer = () => {
  const c = useWebSocket();
  return <><pre data-testid="snapshot">{JSON.stringify(c.gameState)}</pre><p data-testid="sync-ready">{c.isGameSynchronized ? 'ready' : 'syncing'}</p>
    <p data-testid="sync-error">{c.syncError}</p><p data-testid="sync-reason">{c.syncReason}</p>
    <button onClick={c.resyncGame}>Resync</button><button onClick={() => c.sendMessage('rollDice', { test: true })}>Try stale action</button></>;
};
const openRecovery = i => act(() => { sockets[i].readyState = 1; sockets[i].onopen(); });
const receiveRecovery = (i, type, payload) => act(() => sockets[i].onmessage({ data: JSON.stringify({ type, payload }) }));
const syncRequestFor = i => sockets[i].send.mock.calls.map(([m]) => JSON.parse(m)).filter(m => m.type === 'syncGame').pop();
const finishSync = (i, state, reason = 'CURRENT') => receiveRecovery(i, 'gameSync', { requestId: syncRequestFor(i).payload.requestId, userId: 'user-12345678', snapshot: state, reason });
const currentRecoveryState = () => JSON.parse(screen.getByTestId('snapshot').textContent);
const beginRecovery = () => {
  localStorage.setItem('monopoly.playerId', 'user-12345678');
  const view = render(<WebSocketProvider url="ws://recovery"><RecoveryConsumer /></WebSocketProvider>);
  openRecovery(0); receiveRecovery(0, 'lobbyStatus', { userId: 'user-12345678' });
  receiveRecovery(0, 'gameState', recoveryState()); finishSync(0, recoveryState()); return view;
};

test('stale/duplicate and reordered old-game snapshots cannot regress the cache', () => {
  beginRecovery(); receiveRecovery(0, 'gameState', recoveryState({ stateVersion: 5, revision: 4 }));
  receiveRecovery(0, 'gameState', recoveryState({ stateVersion: 3, revision: 2 })); expect(currentRecoveryState().stateVersion).toBe(5);
  const reset = recoveryState({ stateVersion: 6, status: 'WAITING', gameId: null, revision: 0, players: [], lobbyPlayers: [], lobbyGeneration: 2 });
  receiveRecovery(0, 'gameState', reset); receiveRecovery(0, 'gameState', recoveryState({ stateVersion: 5, revision: 99 }));
  expect(currentRecoveryState().gameId).toBeNull(); expect(screen.getByTestId('sync-reason')).toHaveTextContent('GAME_RESET');
});

test('disconnects retain the accepted game and block actions until membership and resync are confirmed', () => {
  beginRecovery(); const oldMessage = sockets[0].onmessage;
  act(() => { sockets[0].readyState = 3; sockets[0].onclose(); });
  expect(currentRecoveryState().gameId).toBe('game-recovery'); expect(screen.getByTestId('sync-ready')).toHaveTextContent('syncing');
  act(() => oldMessage({ data: JSON.stringify({ type: 'gameState', payload: recoveryState({ stateVersion: 999 }) }) }));
  expect(currentRecoveryState().stateVersion).toBe(1);
  act(() => jest.advanceTimersByTime(1000)); openRecovery(1);
  const count = sockets[1].send.mock.calls.length; userEvent.click(screen.getByRole('button', { name: 'Try stale action' }));
  expect(sockets[1].send).toHaveBeenCalledTimes(count);
  receiveRecovery(1, 'lobbyStatus', { userId: 'user-12345678' });
  expect(syncRequestFor(1).payload.knownGameId).toBe('game-recovery'); expect(screen.getByTestId('sync-ready')).toHaveTextContent('syncing');
  const next = recoveryState({ stateVersion: 3, revision: 3 }); receiveRecovery(1, 'gameState', next); finishSync(1, next);
  expect(screen.getByTestId('sync-ready')).toHaveTextContent('ready'); expect(currentRecoveryState().revision).toBe(3);
});

test('new server instances explicitly replace a cached game after reconnect without restoring an old socket', () => {
  beginRecovery(); const oldMessage = sockets[0].onmessage;
  act(() => { sockets[0].readyState = 3; sockets[0].onclose(); jest.advanceTimersByTime(1000); }); openRecovery(1);
  receiveRecovery(1, 'lobbyStatus', { userId: null });
  const restart = recoveryState({ status: 'WAITING', gameId: null, revision: 0, players: [], lobbyPlayers: [], serverInstanceId: 'server-b' });
  receiveRecovery(1, 'gameState', restart);
  act(() => oldMessage({ data: JSON.stringify({ type: 'gameState', payload: recoveryState({ stateVersion: 100 }) }) }));
  expect(currentRecoveryState().serverInstanceId).toBe('server-b'); expect(currentRecoveryState().gameId).toBeNull();
  expect(screen.getByTestId('sync-reason')).toHaveTextContent('SERVER_RESTART');
});

test('timeouts permit manual resync and mismatched responses cannot unlock actions', () => {
  beginRecovery(); userEvent.click(screen.getByRole('button', { name: 'Resync' })); const old = syncRequestFor(0);
  act(() => jest.advanceTimersByTime(10000)); expect(screen.getByTestId('sync-error')).toHaveTextContent('timed out');
  userEvent.click(screen.getByRole('button', { name: 'Resync' }));
  receiveRecovery(0, 'gameSync', { requestId: old.payload.requestId, userId: 'user-12345678', reason: 'CURRENT', snapshot: recoveryState({ stateVersion: 2 }) });
  expect(screen.getByTestId('sync-ready')).toHaveTextContent('syncing');
  finishSync(0, recoveryState({ stateVersion: 3 })); expect(screen.getByTestId('sync-ready')).toHaveTextContent('ready');
  expect(screen.getByTestId('sync-error')).toBeEmptyDOMElement();
});

test('a stale-state rejection triggers one correlated resync and a late reply cannot overwrite newer broadcasts', () => {
  beginRecovery(); receiveRecovery(0, 'lobbyError', { code: 'STALE_STATE', requestType: 'rollDice', requestId: 'roll' });
  const count = sockets[0].send.mock.calls.length;
  receiveRecovery(0, 'lobbyError', { code: 'STALE_TURN', requestType: 'rollDice' }); expect(sockets[0].send).toHaveBeenCalledTimes(count);
  receiveRecovery(0, 'gameState', recoveryState({ stateVersion: 7, revision: 6 }));
  finishSync(0, recoveryState({ stateVersion: 4, revision: 3 })); expect(currentRecoveryState().stateVersion).toBe(7);
  expect(screen.getByTestId('sync-ready')).toHaveTextContent('ready');
});

test('cursor-ahead recovery can correct the request baseline without rolling back later broadcasts', () => {
  beginRecovery(); receiveRecovery(0, 'gameState', recoveryState({ stateVersion: 100 }));
  userEvent.click(screen.getByRole('button', { name: 'Resync' })); finishSync(0, recoveryState({ stateVersion: 5 }), 'CURSOR_AHEAD');
  expect(currentRecoveryState().stateVersion).toBe(5);
  userEvent.click(screen.getByRole('button', { name: 'Resync' })); receiveRecovery(0, 'gameState', recoveryState({ stateVersion: 6 }));
  finishSync(0, recoveryState({ stateVersion: 4 }), 'CURSOR_AHEAD'); expect(currentRecoveryState().stateVersion).toBe(6);
});

test('an empty waiting-lobby reset is visible even without a previous initialized game', () => {
  render(<WebSocketProvider url="ws://reset"><RecoveryConsumer /></WebSocketProvider>); openRecovery(0);
  const waiting = recoveryState({ status: 'WAITING', gameId: null, revision: 0, players: [], lobbyPlayers: [] });
  receiveRecovery(0, 'gameState', waiting); expect(screen.getByTestId('sync-reason')).toBeEmptyDOMElement();
  receiveRecovery(0, 'gameState', { ...waiting, stateVersion: 2, lobbyGeneration: 2 });
  expect(screen.getByTestId('sync-reason')).toHaveTextContent('GAME_RESET');
});

test('malformed player positions preserve cached state, request resync, and recover', () => {
  beginRecovery();
  const good = currentRecoveryState();
  const malformed = recoveryState({ stateVersion: 2, revision: 2,
    players: good.players.map(({ position, ...player }) => player) });
  receiveRecovery(0, 'gameState', malformed);
  expect(currentRecoveryState()).toEqual(good);
  expect(screen.getByTestId('sync-ready')).toHaveTextContent('syncing');
  expect(syncRequestFor(0).payload.knownStateVersion).toBe(good.stateVersion);
  finishSync(0, malformed);
  expect(currentRecoveryState()).toEqual(good);
  expect(screen.getByTestId('sync-ready')).toHaveTextContent('syncing');
  const recovered = recoveryState({ stateVersion: 3, revision: 2,
    players: good.players.map(player => ({ ...player, position: 39 })) });
  finishSync(0, recovered);
  expect(currentRecoveryState()).toEqual(recovered);
  expect(screen.getByTestId('sync-ready')).toHaveTextContent('ready');
});

test('the live screen sends legal turn actions and follows authoritative end-turn confirmation', () => {
  localStorage.setItem('monopoly.playerId', 'user-12345678');
  render(<WebSocketProvider url="ws://live-turn"><Lobby /></WebSocketProvider>);
  openRecovery(0);
  receiveRecovery(0, 'lobbyStatus', { userId: 'user-12345678' });
  const initial = recoveryState();
  receiveRecovery(0, 'gameState', initial); finishSync(0, initial);
  userEvent.click(screen.getByRole('button', { name: 'Roll Dice' }));
  const roll = JSON.parse(sockets[0].send.mock.calls[sockets[0].send.mock.calls.length - 1][0]);
  expect(roll).toEqual({ type: 'rollDice', payload: { userId: 'user-12345678', gameId: initial.gameId,
    turnNumber: 1, expectedRevision: 1, requestId: '12345678-0000-0000-0000-000000000000' } });
  const resolved = { ...initial, stateVersion: 2, revision: 2, phase: 'AWAITING_END_TURN', availableActions: ['END_TURN'],
    lastRoll: { userId: 'user-12345678', turnNumber: 1 } };
  acceptCommand('rollDice', initial, 2);
  receiveRecovery(0, 'gameState', resolved);
  userEvent.click(screen.getByRole('button', { name: 'End Turn' }));
  expect(JSON.parse(sockets[0].send.mock.calls[sockets[0].send.mock.calls.length - 1][0])).toEqual({ type: 'endTurn', payload: {
    userId: 'user-12345678', gameId: initial.gameId, turnNumber: 1, expectedRevision: 2, requestId: '12345678-0000-0000-0000-000000000000' } });
  expect(screen.getByRole('button', { name: 'Ending turn…' })).toBeDisabled();
  acceptCommand('endTurn', initial, 3);
  receiveRecovery(0, 'gameState', { ...resolved, stateVersion: 3, revision: 3, turnNumber: 2, phase: 'AWAITING_ROLL', availableActions: ['ROLL_DICE'] });
  expect(screen.getByRole('heading', { name: 'Turn 2' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeEnabled();
});

test('a verified live roll animates the board once while dice and phase stay authoritative', () => {
  localStorage.setItem('monopoly.playerId', 'user-12345678');
  render(<WebSocketProvider url="ws://live-dice"><Lobby /></WebSocketProvider>);
  openRecovery(0); receiveRecovery(0, 'lobbyStatus', { userId: 'user-12345678' });
  const initial = recoveryState(); receiveRecovery(0, 'gameState', initial); finishSync(0, initial);
  const rolled = { ...initial, revision: 2, stateVersion: 2, phase: 'RESOLVING_SPACE', availableActions: [],
    players: initial.players.map(player => ({ ...player, position: 7 })),
    lastRoll: { gameId: initial.gameId, turnNumber: 1, userId: 'user-12345678', die1: 2, die2: 5, total: 7, origin: 0, destination: 7, passedGo: false } };
  receiveRecovery(0, 'gameState', rolled);
  expect(screen.getByRole('status', { name: 'Dice result' })).toHaveTextContent('2 + 5 = 7');
  expect(screen.getByRole('img', { name: 'Alice: GO' })).toBeInTheDocument();
  expect(screen.getByRole('status', { name: 'Turn status' })).toHaveTextContent('Landing rules are not implemented');
  for (let i = 0; i < 7; i++) act(() => jest.advanceTimersByTime(140));
  expect(screen.getByRole('img', { name: 'Alice: Chance' })).toBeInTheDocument();
  receiveRecovery(0, 'gameState', { ...rolled, stateVersion: 3, revision: 3 });
  expect(screen.getByRole('img', { name: 'Alice: Chance' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeDisabled();
});

function acceptCommand(type, state, revision) {
  receiveRecovery(0, 'commandResult', { requestId: '12345678-0000-0000-0000-000000000000', requestType: type,
    userId: 'user-12345678', gameId: state.gameId, turnNumber: 1, status: 'ACCEPTED', appliedRevision: revision });
}

test('live timeout recovery resends the original request after sync and a replay receipt never moves twice', () => {
  localStorage.setItem('monopoly.playerId', 'user-12345678');
  render(<WebSocketProvider url="ws://retry"><Lobby /></WebSocketProvider>);
  openRecovery(0); receiveRecovery(0, 'lobbyStatus', { userId: 'user-12345678' });
  const initial = recoveryState(); receiveRecovery(0, 'gameState', initial); finishSync(0, initial);
  userEvent.click(screen.getByRole('button', { name: 'Roll Dice' }));
  const original = sockets[0].send.mock.calls.map(([message]) => JSON.parse(message)).find(message => message.type === 'rollDice');
  act(() => jest.advanceTimersByTime(10000));
  expect(screen.getByRole('button', { name: 'Retry action' })).toBeDisabled();
  const applied = { ...initial, revision: 2, stateVersion: 2, phase: 'RESOLVING_SPACE', availableActions: [],
    players: initial.players.map(player => ({ ...player, position: 7 })),
    lastRoll: { gameId: initial.gameId, turnNumber: 1, userId: 'user-12345678', die1: 2, die2: 5, total: 7, origin: 0, destination: 7, passedGo: false } };
  finishSync(0, applied);
  expect(screen.getByRole('button', { name: 'Retry action' })).toBeEnabled();
  userEvent.click(screen.getByRole('button', { name: 'Retry action' }));
  const rolls = sockets[0].send.mock.calls.map(([message]) => JSON.parse(message)).filter(message => message.type === 'rollDice');
  expect(rolls).toEqual([original, original]);
  acceptCommand('rollDice', initial, 2); receiveRecovery(0, 'gameState', applied);
  expect(screen.queryByRole('button', { name: 'Retry action' })).not.toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'Alice: Chance' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeDisabled();
});

test('a cached live view restores full player details before mount and retains them throughout reconnect', () => {
  const view = beginRecovery();
  const state = recoveryState({ revision: 8, stateVersion: 8, turnNumber: 4,
    players: [{ userId: 'user-12345678', displayName: 'Morgan', color: '#4caf50', number: 1, position: 10, isInJail: true, balance: 1325, connected: true }],
    lastRoll: { gameId: 'game-recovery', userId: 'user-12345678', turnNumber: 3, die1: 2, die2: 5, total: 7, origin: 3, destination: 10, passedGo: false } });
  receiveRecovery(0, 'gameState', state);
  view.rerender(<WebSocketProvider url="ws://recovery"><Lobby /></WebSocketProvider>);
  expect(screen.getByRole('img', { name: 'Morgan: Jail' })).toHaveStyle({ color: '#4caf50' });
  expect(screen.getByText('$1,325')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Turn 4' })).toBeInTheDocument();
  expect(screen.getByRole('status', { name: 'Dice result' })).toHaveTextContent('2 + 5 = 7');
  const oldMessage = sockets[0].onmessage;
  act(() => { sockets[0].readyState = 3; sockets[0].onclose(); });
  expect(screen.getByRole('heading', { name: 'Game in progress' })).toBeInTheDocument();
  expect(screen.getByText(/Showing the last confirmed game/)).toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'Morgan: Jail' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeDisabled();
  act(() => jest.advanceTimersByTime(1000));
  expect(screen.getByRole('status', { name: 'Game recovery status' })).toHaveTextContent('Reconnecting');
  openRecovery(1); receiveRecovery(1, 'lobbyStatus', { userId: 'user-12345678' });
  const newer = { ...state, revision: 9, stateVersion: 9, players: state.players.map(player => ({ ...player, balance: 1250 })) };
  receiveRecovery(1, 'gameState', newer);
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeDisabled();
  finishSync(1, newer);
  expect(screen.getByRole('status', { name: 'Game recovery status' })).toHaveTextContent('Game state synchronized');
  expect(screen.getByText('$1,250')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeEnabled();
  act(() => oldMessage({ data: JSON.stringify({ type: 'gameState', payload: recoveryState({ stateVersion: 999 }) }) }));
  expect(screen.getByRole('img', { name: 'Morgan: Jail' })).toBeInTheDocument();
  expect(screen.getByText('$1,250')).toBeInTheDocument();
  const messages = sockets.flatMap(socket => socket.send.mock.calls.map(([message]) => JSON.parse(message)));
  expect(messages.some(message => message.type === 'joinLobby')).toBe(false);
});

test('reset leaves the live view with an explicit dismissible session notice and no stale action', () => {
  localStorage.setItem('monopoly.playerId', 'user-12345678');
  render(<WebSocketProvider url="ws://reset-live"><Lobby /></WebSocketProvider>);
  openRecovery(0); receiveRecovery(0, 'lobbyStatus', { userId: 'user-12345678' });
  receiveRecovery(0, 'gameState', recoveryState()); finishSync(0, recoveryState());
  userEvent.click(screen.getByRole('button', { name: 'Roll Dice' }));
  receiveRecovery(0, 'lobbyStatus', { userId: null });
  receiveRecovery(0, 'gameState', recoveryState({ stateVersion: 2, lobbyGeneration: 2, status: 'WAITING', gameId: null, revision: 0, players: [], lobbyPlayers: [] }));
  expect(screen.getByRole('heading', { name: 'The lobby' })).toBeInTheDocument();
  expect(screen.getByRole('status', { name: 'Game session notice' })).toHaveTextContent('The game was reset');
  expect(screen.queryByRole('button', { name: 'Stop waiting' })).not.toBeInTheDocument();
  userEvent.click(screen.getByRole('button', { name: 'Dismiss session notice' }));
  expect(screen.queryByRole('status', { name: 'Game session notice' })).not.toBeInTheDocument();
});

test('server restart explicitly explains loss of in-memory state and rejects old live frames', () => {
  const view = beginRecovery(); view.rerender(<WebSocketProvider url="ws://recovery"><Lobby /></WebSocketProvider>);
  const oldMessage = sockets[0].onmessage;
  act(() => { sockets[0].readyState = 3; sockets[0].onclose(); jest.advanceTimersByTime(1000); });
  openRecovery(1); receiveRecovery(1, 'lobbyStatus', { userId: null });
  receiveRecovery(1, 'gameState', recoveryState({ serverInstanceId: 'server-b', status: 'WAITING', gameId: null, revision: 0, players: [], lobbyPlayers: [] }));
  expect(screen.getByRole('status', { name: 'Game session notice' })).toHaveTextContent('Previous in-memory game state is unavailable');
  act(() => oldMessage({ data: JSON.stringify({ type: 'gameState', payload: recoveryState({ stateVersion: 999 }) }) }));
  expect(screen.queryByRole('heading', { name: 'Game in progress' })).not.toBeInTheDocument();
});

test('replacement game discards pending commands and animation, and notices survive view remount', () => {
  const view = beginRecovery(); view.rerender(<WebSocketProvider url="ws://recovery"><Lobby /></WebSocketProvider>);
  userEvent.click(screen.getByRole('button', { name: 'Roll Dice' }));
  const replacement = recoveryState({ gameId: 'replacement', stateVersion: 2 });
  receiveRecovery(0, 'gameState', replacement);
  expect(screen.getByRole('status', { name: 'Game session notice' })).toHaveTextContent('A different game is now active');
  expect(screen.queryByRole('button', { name: 'Stop waiting' })).not.toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'Alice: GO' })).toBeInTheDocument();
  view.rerender(<WebSocketProvider url="ws://recovery"><Consumer /></WebSocketProvider>);
  view.rerender(<WebSocketProvider url="ws://recovery"><Lobby /></WebSocketProvider>);
  expect(screen.getByRole('status', { name: 'Game session notice' })).toBeInTheDocument();
});

test('movement interrupted by socket loss snaps to server position and a timed-out resync recovers automatically in the live UI', () => {
  const view = beginRecovery(); view.rerender(<WebSocketProvider url="ws://recovery"><Lobby /></WebSocketProvider>);
  const applied = recoveryState({ revision: 2, stateVersion: 2, phase: 'RESOLVING_SPACE', availableActions: [],
    players: recoveryState().players.map(player => ({ ...player, position: 7 })),
    lastRoll: { gameId: 'game-recovery', userId: 'user-12345678', turnNumber: 1, die1: 2, die2: 5, total: 7, origin: 0, destination: 7, passedGo: false } });
  receiveRecovery(0, 'gameState', applied); act(() => jest.advanceTimersByTime(140));
  expect(screen.getByRole('img', { name: 'Alice: Mediterranean Avenue' })).toBeInTheDocument();
  act(() => { sockets[0].readyState = 3; sockets[0].onclose(); });
  expect(screen.getByRole('img', { name: 'Alice: Chance' })).toBeInTheDocument();
  act(() => jest.advanceTimersByTime(1000)); openRecovery(1);
  receiveRecovery(1, 'lobbyStatus', { userId: 'user-12345678' });
  act(() => jest.advanceTimersByTime(10000));
  expect(screen.getByRole('alert')).toHaveTextContent('Server synchronization timed out');
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: /synchron/i })).not.toBeInTheDocument();
  const timedOutRequest = syncRequestFor(1).payload.requestId;
  act(() => jest.advanceTimersByTime(1000));
  expect(syncRequestFor(1).payload.requestId).not.toBe(timedOutRequest);
  finishSync(1, { ...applied, revision: 3, stateVersion: 3 });
  expect(screen.getByRole('status', { name: 'Game recovery status' })).toHaveTextContent('Game state synchronized');
  expect(screen.getByRole('img', { name: 'Alice: Chance' })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('a new game after reset clears the old session notice instead of claiming the reset still applies', () => {
  const view = beginRecovery(); view.rerender(<WebSocketProvider url="ws://recovery"><Lobby /></WebSocketProvider>);
  receiveRecovery(0, 'gameState', recoveryState({ status: 'WAITING', gameId: null, revision: 0, stateVersion: 2, lobbyGeneration: 2, players: [], lobbyPlayers: [] }));
  expect(screen.getByRole('status', { name: 'Game session notice' })).toHaveTextContent('The game was reset');
  receiveRecovery(0, 'gameState', recoveryState({ gameId: 'new-game', stateVersion: 3, lobbyGeneration: 2 }));
  expect(screen.getByRole('heading', { name: 'Game in progress' })).toBeInTheDocument();
  expect(screen.queryByRole('status', { name: 'Game session notice' })).not.toBeInTheDocument();
});

test('automatic sync retries use backoff, reject late replies and stop after successful recovery', () => {
  beginRecovery(); userEvent.click(screen.getByRole('button', { name: 'Resync' }));
  const first = syncRequestFor(0);
  act(() => jest.advanceTimersByTime(10000));
  const calls = sockets[0].send.mock.calls.length;
  act(() => jest.advanceTimersByTime(999)); expect(sockets[0].send).toHaveBeenCalledTimes(calls);
  act(() => jest.advanceTimersByTime(1)); const second = syncRequestFor(0);
  expect(second.payload.requestId).not.toBe(first.payload.requestId);
  receiveRecovery(0, 'gameSync', { requestId: first.payload.requestId, userId: 'user-12345678', reason: 'CURRENT', snapshot: recoveryState() });
  expect(screen.getByTestId('sync-ready')).toHaveTextContent('syncing');
  act(() => jest.advanceTimersByTime(10000));
  const count = sockets[0].send.mock.calls.length;
  act(() => jest.advanceTimersByTime(1999)); expect(sockets[0].send).toHaveBeenCalledTimes(count);
  act(() => jest.advanceTimersByTime(1)); expect(sockets[0].send).toHaveBeenCalledTimes(count + 1);
  finishSync(0, recoveryState());
  const complete = sockets[0].send.mock.calls.length;
  act(() => jest.advanceTimersByTime(30000)); expect(sockets[0].send).toHaveBeenCalledTimes(complete);
  expect(screen.getByTestId('sync-ready')).toHaveTextContent('ready');
});

test('sync rejection retries automatically and reset/unmount cancel queued retries', () => {
  const view = beginRecovery(); userEvent.click(screen.getByRole('button', { name: 'Resync' }));
  receiveRecovery(0, 'lobbyError', { requestType: 'syncGame', requestId: syncRequestFor(0).payload.requestId, message: 'Temporarily unavailable' });
  act(() => jest.advanceTimersByTime(1000));
  expect(screen.getByTestId('sync-error')).toBeEmptyDOMElement();
  act(() => jest.advanceTimersByTime(10000));
  receiveRecovery(0, 'lobbyStatus', { userId: null });
  const count = sockets[0].send.mock.calls.length;
  act(() => jest.advanceTimersByTime(8000)); expect(sockets[0].send).toHaveBeenCalledTimes(count);
  view.unmount(); expect(jest.getTimerCount()).toBe(0);
});

test('failed synchronization sends recover automatically without duplicate socket retries', () => {
  beginRecovery(); sockets[0].send.mockImplementationOnce(() => { throw new Error('send failed'); });
  userEvent.click(screen.getByRole('button', { name: 'Resync' }));
  expect(screen.getByTestId('sync-error')).toHaveTextContent('Retrying automatically');
  act(() => jest.advanceTimersByTime(1000)); finishSync(0, recoveryState());
  expect(screen.getByTestId('sync-ready')).toHaveTextContent('ready');
});
