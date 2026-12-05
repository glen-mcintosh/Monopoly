import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import ServerDiceTest from './ServerDiceTest';
import { useOptionalWebSocket } from '../WebSocketProvider';

jest.mock('uuid', () => ({ v4: () => 'request-1' }));
jest.mock('../WebSocketProvider', () => ({ useOptionalWebSocket: jest.fn() }));
const players = [
  { userId: 'host', displayName: 'Alice', number: 1, connected: true },
  { userId: 'guest', displayName: 'Bob', number: 2, connected: true },
];
const waiting = { status: 'WAITING', gameId: null, players: [], hostUserId: 'host', lastRoll: null };
const started = { status: 'STARTED', gameId: 'game-1', players, hostUserId: 'host', activePlayerId: 'host',
  phase: 'AWAITING_ROLL', availableActions: ['ROLL_DICE'], turnNumber: 1, revision: 1, lastRoll: null };
const result = { userId: 'host', gameId: 'game-1', turnNumber: 1, die1: 2, die2: 5, total: 7, origin: 0, destination: 7, passedGo: false };
let connection, listeners;
beforeEach(() => {
  listeners = new Map();
  connection = { isGameSynchronized: true, isConnected: true, currentUserId: 'host', players, gameState: started,
    sendMessage: jest.fn(() => true), subscribe: jest.fn((type, callback) => { listeners.set(type, callback); return () => listeners.delete(type); }) };
  useOptionalWebSocket.mockImplementation(() => connection);
});
afterEach(() => jest.useRealTimers());
const setup = () => render(<ServerDiceTest />);
const update = (view, changes) => { connection = { ...connection, ...changes }; view.rerender(<ServerDiceTest />); };
const error = payload => act(() => listeners.get('lobbyError')(payload));

test('standalone local previews do not require a server dice section', () => {
  connection = null; const view = setup(); expect(view.container).toBeEmptyDOMElement();
});

test('the host starts a server game with only their confirmed generated identity', () => {
  connection.gameState = waiting; const view = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Start server game' }));
  expect(connection.sendMessage).toHaveBeenCalledWith('startGame', { userId: 'host' });
  expect(screen.getByRole('button', { name: 'Starting…' })).toBeDisabled();
  update(view, { gameState: started }); expect(screen.getByRole('button', { name: 'Roll test dice' })).toBeEnabled();
});

test.each([
  [{ isConnected: false }, 'Connect to the lobby server'],
  [{ currentUserId: null }, 'Join the lobby'],
  [{ currentUserId: 'guest' }, 'Waiting for the host'],
  [{ players: players.slice(0, 1) }, 'Join at least two players'],
])('explains why server game start is unavailable (%p)', (changes, hint) => {
  connection = { ...connection, gameState: waiting, ...changes }; setup();
  expect(screen.getByRole('button', { name: 'Start server game' })).toBeDisabled();
  expect(screen.getByRole('status', { name: 'Server dice test status' })).toHaveTextContent(hint);
});

test('rolls through the server and displays dice, total, and the authoritative destination', () => {
  const view = setup(); const button = screen.getByRole('button', { name: 'Roll test dice' });
  fireEvent.click(button); fireEvent.click(button);
  expect(connection.sendMessage).toHaveBeenCalledTimes(1);
  expect(connection.sendMessage).toHaveBeenCalledWith('rollDice', { userId: 'host', gameId: 'game-1', turnNumber: 1, requestId: 'request-1', expectedRevision: 1 });
  expect(screen.getByRole('button', { name: 'Rolling…' })).toBeDisabled();
  act(() => listeners.get('commandResult')({ requestId: 'request-1', requestType: 'rollDice', gameId: 'game-1', userId: 'host', turnNumber: 1, status: 'ACCEPTED', appliedRevision: 2 }));
  update(view, { gameState: { ...started, phase: 'RESOLVING_SPACE', revision: 2, availableActions: [], lastRoll: result } });
  const output = screen.getByRole('status', { name: 'Server dice result' });
  expect(output).toHaveTextContent('Alice rolled'); expect(output).toHaveTextContent('2 + 5 = 7'); expect(output).toHaveTextContent('GO → Chance');
  expect(screen.getByRole('button', { name: 'Roll test dice' })).toBeDisabled();
  expect(screen.getByText(/Landing rules are pending/)).toBeInTheDocument();
});

test('shows a cached last roll immediately, including a GO crossing, and clears it after reset', () => {
  connection.gameState = { ...started, phase: 'RESOLVING_SPACE', availableActions: [], lastRoll: { ...result, origin: 39, destination: 6, passedGo: true } };
  const view = setup(); expect(screen.getByRole('status', { name: 'Server dice result' })).toHaveTextContent('Boardwalk → Oriental Avenue · Crossed GO');
  update(view, { gameState: waiting }); expect(screen.queryByRole('status', { name: 'Server dice result' })).not.toBeInTheDocument();
});

test('another player cannot roll for the active player', () => {
  connection.currentUserId = 'guest'; setup();
  expect(screen.getByRole('button', { name: 'Roll test dice' })).toBeDisabled();
  expect(screen.getByText('Waiting for Alice to roll.')).toBeInTheDocument();
});

test('reports the matching server error and permits retry without accepting unrelated errors', () => {
  setup(); fireEvent.click(screen.getByRole('button', { name: 'Roll test dice' }));
  error({ requestType: 'rollDice', requestId: 'another-request', message: 'Other action' });
  error({ requestType: 'updateProfile', message: 'Unrelated' }); expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Rolling…' })).toBeDisabled();
  error({ requestType: 'rollDice', requestId: 'request-1', code: 'DICE_UNAVAILABLE', message: 'Dice are unavailable.' });
  expect(screen.getByRole('alert')).toHaveTextContent('Dice are unavailable.'); expect(screen.getByRole('button', { name: 'Roll test dice' })).toBeEnabled();
});

test('a failed send preserves the request for safe recovery', () => {
  connection.sendMessage.mockReturnValue(false); setup(); fireEvent.click(screen.getByRole('button', { name: 'Roll test dice' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Unable to send'); expect(screen.getByRole('button', { name: 'Roll test dice' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Retry action' })).toBeDisabled();
});

test('timeouts preserve recovery and unmount cleans up subscriptions and timers', () => {
  jest.useFakeTimers(); const view = setup(); fireEvent.click(screen.getByRole('button', { name: 'Roll test dice' }));
  act(() => jest.advanceTimersByTime(10000)); expect(screen.getByRole('alert')).toHaveTextContent('No action confirmation');
  expect(screen.getByRole('button', { name: 'Roll test dice' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Retry action' })).toBeDisabled();
  view.unmount();
  expect(listeners.size).toBe(0); expect(jest.getTimerCount()).toBe(0);
});

test('disconnects cancel pending requests and stale actions remain disabled', () => {
  const view = setup(); fireEvent.click(screen.getByRole('button', { name: 'Roll test dice' }));
  update(view, { isConnected: false, gameState: null, currentUserId: null });
  expect(screen.queryByRole('button', { name: 'Rolling…' })).not.toBeInTheDocument();
  expect(screen.getByRole('button')).toBeDisabled(); expect(screen.getByText(/Connect to the lobby server/)).toBeInTheDocument();
});

test('recovery disables dice controls and exposes a manual sync retry without removing the cached result', () => {
  connection.gameState = { ...started, phase: 'RESOLVING_SPACE', availableActions: [], lastRoll: result };
  connection.isGameSynchronized = false; connection.syncError = 'Server synchronization timed out. Try again.';
  connection.resyncGame = jest.fn(); setup();
  expect(screen.getByRole('button', { name: 'Roll test dice' })).toBeDisabled();
  expect(screen.getByRole('status', { name: 'Server dice result' })).toHaveTextContent('2 + 5 = 7');
  fireEvent.click(screen.getByRole('button', { name: 'Retry server sync' })); expect(connection.resyncGame).toHaveBeenCalledTimes(1);
});

test('waiting snapshots with an offline seat disable host start until the player returns', () => {
  connection.gameState = waiting; connection.players = players.map((player, index) => ({ ...player, connected: index === 0 }));
  setup(); expect(screen.getByRole('button', { name: 'Start server game' })).toBeDisabled();
  expect(screen.getByText('Waiting for all lobby players to reconnect.')).toBeInTheDocument();
});
