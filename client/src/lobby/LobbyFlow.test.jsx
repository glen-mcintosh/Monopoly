import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import Lobby from './Lobby';
import { useWebSocket } from '../WebSocketProvider';
jest.mock('../WebSocketProvider', () => ({ useWebSocket: jest.fn() }));
jest.mock('../preview/LobbyDevTools', () => () => null);
jest.mock('../board/GameBoard', () => () => <div>Shared board</div>);
jest.mock('../board/PlayerLegend', () => () => null);
jest.mock('uuid', () => ({ v4: () => '12345678-abcd' }));
let connection;
const player = { userId: 'user-12345678', displayName: 'Alex', color: '#2196f3', number: 1, position: 0, connected: true };
beforeEach(() => {
  localStorage.clear();
  connection = { isConnected: true, isGameSynchronized: true, currentUserId: player.userId, connectionStatus: 'connected',
    sendMessage: jest.fn(), subscribe: jest.fn(() => () => {}),
    gameState: { status: 'WAITING', hostUserId: player.userId, lobbyPlayers: [player] } };
  useWebSocket.mockImplementation(() => connection);
});
test('only an authoritative start opens live game; reset returns to the lobby', () => {
  const view = render(<Lobby />);
  expect(screen.getByRole('heading', { name: 'The lobby' })).toBeInTheDocument();
  connection = { ...connection, gameState: { ...connection.gameState, status: 'STARTED', players: [player] } };
  view.rerender(<Lobby />);
  expect(screen.getByRole('heading', { name: 'Game in progress' })).toHaveFocus();
  expect(screen.getByText('Shared board')).toBeInTheDocument();
  expect(screen.queryByText('Player test panel')).not.toBeInTheDocument();
  connection = { ...connection, currentUserId: null, gameState: { status: 'WAITING', lobbyPlayers: [] } };
  view.rerender(<Lobby />);
  expect(screen.getByRole('button', { name: 'Join Lobby' })).toBeEnabled();
});
test('refresh restores the live view and unknown identities never join automatically', () => {
  connection = { ...connection, currentUserId: null, gameState: { status: 'STARTED', players: [player] } };
  render(<Lobby />);
  expect(screen.getByText(/new players cannot join/)).toBeInTheDocument();
  expect(connection.sendMessage).not.toHaveBeenCalledWith('joinLobby', expect.anything());
  expect(screen.queryByRole('button', { name: 'Join Lobby' })).not.toBeInTheDocument();
});
