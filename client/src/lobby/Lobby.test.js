import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import Lobby from './Lobby';
import { useWebSocket } from '../WebSocketProvider';
import { v4 as uuidv4 } from 'uuid';

jest.mock('../WebSocketProvider', () => ({ useWebSocket: jest.fn() }));
jest.mock('uuid', () => ({ v4: jest.fn(() => 'me123456-0000-0000-0000-000000000000') }));
let listeners;
let socket;
beforeEach(() => {
  localStorage.clear();
  listeners = new Map();
  uuidv4.mockReturnValue('me123456-0000-0000-0000-000000000000');
  socket = { connectionStatus: 'connected', isConnected: true, sendMessage: jest.fn(() => true),
    subscribe: jest.fn((type, callback) => { listeners.set(type, callback); return () => listeners.delete(type); }) };
  useWebSocket.mockImplementation(() => socket);
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });
const emit = (type, payload) => act(() => listeners.get(type)(payload));
const push = users => emit('lobbyUpdate', users);
const status = (userId = null, developmentTools = false) => emit('lobbyStatus', { userId, developmentTools });

test.each([0, 1, 4, 6])('renders %s reported players safely with labeled seats and an accurate count', count => {
  render(<Lobby />);
  push(Array.from({ length: count }, (_, i) => `user-${i}`));
  const seats = within(screen.getByRole('list', { name: 'Lobby seats' })).getAllByRole('listitem');
  expect(seats).toHaveLength(Math.max(4, count));
  expect(screen.getByText(`${count} ${count === 1 ? 'player' : 'players'}`)).toBeInTheDocument();
  expect(screen.queryAllByText('Waiting for a player')).toHaveLength(Math.max(0, 4 - count));
});

test.each([
  ['connecting', 'Connecting', 'Connecting to the lobby server.'],
  ['disconnected', 'Disconnected', 'Connection lost.'],
])('explains why joining is disabled while %s', (state, label, hint) => {
  socket.connectionStatus = state;
  socket.isConnected = false;
  render(<Lobby />);
  expect(screen.getByText(label)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Join Lobby' })).toBeDisabled();
  expect(screen.getByText(new RegExp(hint))).toBeInTheDocument();
});

test('waits for server confirmation, marks your seat, and prevents duplicate joins', () => {
  render(<Lobby />);
  userEvent.click(screen.getByRole('button', { name: 'Join Lobby' }));
  const pending = screen.getByRole('button', { name: 'Joining…' });
  expect(pending).toBeDisabled();
  userEvent.click(pending);
  expect(socket.sendMessage).toHaveBeenCalledTimes(2);
  expect(socket.sendMessage).toHaveBeenCalledWith('joinLobby', expect.objectContaining({ userId: 'user-me123456' }));
  status('user-me123456');
  push(['user-me123456']);
  expect(screen.getByRole('button', { name: 'Joined' })).toBeDisabled();
  expect(screen.getByText('You')).toBeInTheDocument();
});

test('allows retry when confirmation times out', () => {
  jest.useFakeTimers();
  render(<Lobby />);
  userEvent.click(screen.getByRole('button', { name: 'Join Lobby' }));
  act(() => jest.advanceTimersByTime(10000));
  expect(screen.getByRole('alert')).toHaveTextContent('No confirmation received');
  expect(screen.getByRole('button', { name: 'Join Lobby' })).toBeEnabled();
});

test('reports an unsent join request without getting stuck pending', () => {
  socket.sendMessage.mockReturnValue(false);
  render(<Lobby />);
  userEvent.click(screen.getByRole('button', { name: 'Join Lobby' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Unable to send');
  expect(screen.getByRole('button', { name: 'Join Lobby' })).toBeEnabled();
});

test('retains but identifies stale seats after disconnection', () => {
  const view = render(<Lobby />);
  push(['user-other']);
  socket = { ...socket, isConnected: false, connectionStatus: 'disconnected' };
  view.rerender(<Lobby />);
  expect(screen.getByText('Showing the last known player list.')).toBeInTheDocument();
  expect(screen.getByText('user-other')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Join Lobby' })).toBeDisabled();
});

test('ignores malformed payloads and removes invalid or duplicate player IDs', () => {
  render(<Lobby />);
  push(['user-other', null, {}, '', 'user-other']);
  push({ unexpected: true });
  expect(screen.getByText('1 player')).toBeInTheDocument();
  expect(screen.getByText('user-other')).toBeInTheDocument();
});

test('keeps developer controls in a collapsed section outside the lobby card', () => {
  render(<Lobby />);
  expect(screen.queryByText('Developer tools')).not.toBeInTheDocument();
  status(null, true);
  const details = screen.getByText('Developer tools').closest('details');
  expect(details).not.toHaveAttribute('open');
  expect(screen.getByRole('region', { name: 'The lobby' })).not.toContainElement(details);
});


test('saves a new player ID and reuses it after a page remount', () => {
  const firstVisit = render(<Lobby />);
  expect(localStorage.getItem('monopoly.playerId')).toBe('user-me123456');
  firstVisit.unmount();
  render(<Lobby />);
  expect(uuidv4).toHaveBeenCalledTimes(1);
  userEvent.click(screen.getByRole('button', { name: 'Join Lobby' }));
  expect(socket.sendMessage).toHaveBeenCalledWith('joinLobby', expect.objectContaining({ userId: 'user-me123456' }));
});

test('recognizes a saved player in the refreshed server roster without another join', () => {
  localStorage.setItem('monopoly.playerId', 'user-existing');
  render(<Lobby />);
  status('user-existing');
  push(['user-existing', 'user-other']);
  expect(screen.getByRole('button', { name: 'Joined' })).toBeDisabled();
  expect(screen.getByText('You')).toBeInTheDocument();
  expect(uuidv4).not.toHaveBeenCalled();
  expect(socket.sendMessage).toHaveBeenCalledWith('identifyPlayer', { userId: 'user-existing' });
  expect(socket.sendMessage).not.toHaveBeenCalledWith('joinLobby', expect.anything());
});

test('replaces invalid saved IDs', () => {
  localStorage.setItem('monopoly.playerId', 'invalid');
  render(<Lobby />);
  expect(localStorage.getItem('monopoly.playerId')).toBe('user-me123456');
});

test('still allows joining when browser storage is blocked', () => {
  jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Blocked'); });
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Blocked'); });
  render(<Lobby />);
  userEvent.click(screen.getByRole('button', { name: 'Join Lobby' }));
  expect(socket.sendMessage).toHaveBeenCalledWith('joinLobby', expect.objectContaining({ userId: 'user-me123456' }));
});


test('shows explicit server rejection immediately and allows retry', () => {
  render(<Lobby />);
  userEvent.click(screen.getByRole('button', { name: 'Join Lobby' }));
  emit('lobbyError', { code: 'LOBBY_FULL', requestType: 'joinLobby', message: 'The lobby is full.' });
  expect(screen.getByRole('alert')).toHaveTextContent('The lobby is full.');
  expect(screen.getByRole('button', { name: 'Join Lobby' })).toBeEnabled();
});

test('reset clears membership and makes the lobby joinable', () => {
  render(<Lobby />);
  status('user-me123456', true);
  push(['user-me123456']);
  expect(screen.getByRole('button', { name: 'Joined' })).toBeDisabled();
  status(null, true);
  push([]);
  expect(screen.getByRole('button', { name: 'Join Lobby' })).toBeEnabled();
});

test('a matching roster alone does not claim an unbound connection', () => {
  render(<Lobby />);
  push(['user-me123456']);
  expect(screen.getByRole('button', { name: 'Join Lobby' })).toBeEnabled();
  status('user-me123456');
  expect(screen.getByRole('button', { name: 'Joined' })).toBeDisabled();
});



const publishProfiles = players => emit('lobbyProfiles', players);
const canonical = (displayName = 'Alice', color = '#2196f3') => ({ userId: 'user-me123456', displayName, color, number: 1 });
const acceptProfile = profile => {
  emit('lobbyStatus', { userId: profile.userId, developmentTools: false, profile });
  push([profile.userId]); publishProfiles([profile]);
};

test('the generated ID is a placeholder, never an editable default value', () => {
  render(<Lobby />);
  const input = screen.getByLabelText('Your display name');
  expect(input).toHaveValue('');
  expect(input).toHaveAttribute('placeholder', 'user-me123456');
  userEvent.click(input);
  expect(input).toHaveValue('');
  expect(input).toHaveAttribute('placeholder', '');
  expect(input.selectionStart).toBe(0);
  userEvent.type(input, 'Alice');
  userEvent.click(screen.getByRole('button', { name: 'Join Lobby' }));
  expect(socket.sendMessage).toHaveBeenCalledWith('joinLobby', { userId: 'user-me123456', displayName: 'Alice' });
  acceptProfile(canonical());
  const roster = screen.getByRole('list', { name: 'Lobby seats' });
  expect(roster).toHaveTextContent('Alice');
  expect(roster).not.toHaveTextContent('user-me123456');
  expect(within(roster).getByRole('img', { name: 'Alice: player icon' })).toHaveStyle({ color: '#2196f3' });
  expect(screen.queryByRole('group', { name: 'Available player tokens' })).not.toBeInTheDocument();
});

test('blank names join using the generated ID and remain blank in the input afterward', () => {
  render(<Lobby />);
  userEvent.click(screen.getByRole('button', { name: 'Join Lobby' }));
  expect(socket.sendMessage).toHaveBeenCalledWith('joinLobby', { userId: 'user-me123456', displayName: 'user-me123456' });
  acceptProfile(canonical('user-me123456'));
  expect(screen.getByLabelText('Your display name')).toHaveValue('');
});

test.each(['Player', 'Play'])('migrates the old %s default into an empty input', displayName => {
  localStorage.setItem('monopoly.profile', JSON.stringify({ displayName, tokenId: 'cat' }));
  render(<Lobby />);
  expect(screen.getByLabelText('Your display name')).toHaveValue('');
});

test.each(['a'.repeat(25), 'bad\u0001name'])('rejects invalid names %p', value => {
  render(<Lobby />);
  fireEvent.change(screen.getByLabelText('Your display name'), { target: { value } });
  expect(screen.getByRole('button', { name: 'Join Lobby' })).toBeDisabled();
});

test('rename preserves generated identity and assigned color', () => {
  render(<Lobby />); acceptProfile(canonical());
  fireEvent.change(screen.getByLabelText('Your display name'), { target: { value: 'Renamed' } });
  userEvent.click(screen.getByRole('button', { name: 'Save profile' }));
  expect(socket.sendMessage).toHaveBeenCalledWith('updateProfile', { userId: 'user-me123456', displayName: 'Renamed' });
  acceptProfile(canonical('Renamed'));
  expect(screen.getByRole('img', { name: 'Renamed: player icon' })).toHaveStyle({ color: '#2196f3' });
  expect(JSON.parse(localStorage.getItem('monopoly.profile'))).toEqual({ userId: 'user-me123456', displayName: 'Renamed' });
});

test('unrelated roster broadcasts preserve drafts and canonical confirmations restore the accepted name', () => {
  render(<Lobby />); acceptProfile(canonical());
  fireEvent.change(screen.getByLabelText('Your display name'), { target: { value: 'Draft' } });
  publishProfiles([canonical()]);
  expect(screen.getByLabelText('Your display name')).toHaveValue('Draft');
  emit('lobbyStatus', { userId: 'user-me123456', profile: canonical() });
  expect(screen.getByLabelText('Your display name')).toHaveValue('Alice');
});


test('a saved generated-ID default stays an empty field on refresh', () => {
  localStorage.setItem('monopoly.playerId', 'user-me123456');
  localStorage.setItem('monopoly.profile', JSON.stringify({ displayName: 'user-me123456' }));
  render(<Lobby />);
  const input = screen.getByLabelText('Your display name');
  expect(input).toHaveValue('');
  userEvent.click(input);
  userEvent.type(input, 'Alice');
  expect(input).toHaveValue('Alice');
});


test('saved names cannot migrate to a different generated identity', () => {
  localStorage.setItem('monopoly.profile', JSON.stringify({ userId: 'user-other123', displayName: 'Other' }));
  render(<Lobby />);
  expect(screen.getByLabelText('Your display name')).toHaveValue('');
});

test('a returning identity restores its saved name', () => {
  localStorage.setItem('monopoly.playerId', 'user-me123456');
  localStorage.setItem('monopoly.profile', JSON.stringify({ userId: 'user-me123456', displayName: 'Mine' }));
  render(<Lobby />);
  expect(screen.getByLabelText('Your display name')).toHaveValue('Mine');
});

test('seat labels agree with assigned token numbers after a vacancy', () => {
  render(<Lobby />);
  publishProfiles([{ ...canonical(), number: 3 }]);
  push(['user-me123456']);
  expect(screen.getByText('Alice').closest('li')).toHaveTextContent('Seat 3');
});
