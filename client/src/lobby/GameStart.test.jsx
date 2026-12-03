import React from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import GameStart from './GameStart';
const players = [{ userId: 'user-host0001', displayName: 'Alex', connected: true }, { userId: 'user-guest001', displayName: 'Casey', connected: true }];
let connection, reject;
beforeEach(() => { connection = { currentUserId: players[0].userId, isConnected: true, isGameSynchronized: true,
  gameState: { status: 'WAITING', hostUserId: players[0].userId, lobbyPlayers: players },
  sendMessage: jest.fn(() => true), subscribe: jest.fn((type, callback) => { reject = callback; return () => {}; }) }; });
test('only confirmed host starts, sends generated identity once and waits for authority', () => {
  render(<GameStart connection={connection} />);
  expect(screen.getByText('Host: Alex')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Start Game' }));
  fireEvent.click(screen.getByRole('button', { name: 'Starting…' }));
  expect(connection.sendMessage).toHaveBeenCalledTimes(1);
  expect(connection.sendMessage).toHaveBeenCalledWith('startGame', { userId: players[0].userId });
  act(() => reject({ requestType: 'startGame', message: 'The roster changed.' }));
  expect(screen.getByRole('alert')).toHaveTextContent('The roster changed.');
  expect(screen.getByRole('button', { name: 'Start Game' })).toBeEnabled();
});
test.each(['guest', 'unknown', 'offline', 'syncing', 'alone'])('blocks start for %s', scenario => {
  if (scenario === 'guest') connection.currentUserId = players[1].userId;
  if (scenario === 'unknown') connection.currentUserId = null;
  if (scenario === 'offline') connection.gameState = { ...connection.gameState, lobbyPlayers: [players[0], { ...players[1], connected: false }] };
  if (scenario === 'syncing') connection.isGameSynchronized = false;
  if (scenario === 'alone') connection.gameState = { ...connection.gameState, lobbyPlayers: [players[0]] };
  render(<GameStart connection={connection} />);
  const button = screen.queryByRole('button', { name: 'Start Game' });
  if (button) expect(button).toBeDisabled();
  expect(connection.sendMessage).not.toHaveBeenCalled();
});
test('unsent start restores retry', () => {
  connection.sendMessage.mockReturnValue(false); render(<GameStart connection={connection} />);
  fireEvent.click(screen.getByRole('button', { name: 'Start Game' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Unable to send');
  expect(screen.getByRole('button', { name: 'Start Game' })).toBeEnabled();
});
