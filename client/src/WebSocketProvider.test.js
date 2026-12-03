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
  const state = { gameId: 'game-1', status: 'STARTED', players: profiles, hostUserId: 'user-12345678',
    activePlayerId: 'user-12345678', phase: 'AWAITING_ROLL', availableActions: ['ROLL_DICE'], turnNumber: 1, revision: 1, lastRoll: null };
  receive('gameState', state);
  view.rerender(<WebSocketProvider url="ws://test"><Game /></WebSocketProvider>);
  userEvent.click(screen.getByRole('button', { name: 'Roll test dice' }));
  expect(sockets[0].send).toHaveBeenLastCalledWith(JSON.stringify({ type: 'rollDice', payload: { userId: 'user-12345678', gameId: 'game-1', turnNumber: 1, requestId: '12345678-0000-0000-0000-000000000000', expectedRevision: 1 } }));
  receive('gameState', { ...state, phase: 'RESOLVING_SPACE', availableActions: [], revision: 2,
    lastRoll: { gameId: 'game-1', userId: 'user-12345678', turnNumber: 1, die1: 2, die2: 5, total: 7, origin: 0, destination: 7 } });
  expect(screen.getByRole('status', { name: 'Server dice result' })).toHaveTextContent('2 + 5 = 7');
  expect(screen.getByRole('img', { name: 'Alice: GO' })).toBeInTheDocument();
  act(() => { sockets[0].readyState = 3; sockets[0].onclose(); });
  expect(screen.getByRole('button', { name: 'Start server game' })).toBeDisabled();
  act(() => jest.advanceTimersByTime(1000)); act(() => { sockets[1].readyState = 1; sockets[1].onopen(); });
  expect(screen.getByRole('button', { name: 'Start server game' })).toBeDisabled();
});
