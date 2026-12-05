import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import TurnPanel from './TurnPanel';
jest.mock('uuid', () => ({ v4: () => 'request-42' }));
const host = { userId: 'user-host0001', displayName: 'Alex', color: '#2196f3', number: 1, connected: true };
const guest = { ...host, userId: 'user-guest001', number: 2 };
let connection, listeners;
beforeEach(() => {
  listeners = new Map();
  connection = { currentUserId: host.userId, isConnected: true, isGameSynchronized: true,
    sendMessage: jest.fn(() => true), resyncGame: jest.fn(), subscribe: (type, callback) => { listeners.set(type, callback); return () => listeners.delete(type); },
    gameState: { gameId: 'game-42', status: 'STARTED', players: [host, guest], activePlayerId: host.userId,
      turnNumber: 1, revision: 1, phase: 'AWAITING_ROLL', availableActions: ['ROLL_DICE'], lastRoll: null } };
});
afterEach(() => jest.useRealTimers());
const emit = (type, payload) => act(() => listeners.get(type)(payload));
const update = (view, patch) => { connection = { ...connection, gameState: { ...connection.gameState, ...patch } }; view.rerender(<TurnPanel connection={connection} />); };
test('keyboard roll sends exact generated identity/context once and waits for matching authoritative state', () => {
  const view = render(<TurnPanel connection={connection} />);
  const button = screen.getByRole('button', { name: 'Roll Dice' }); button.focus(); userEvent.keyboard('{enter}');
  fireEvent.click(screen.getByRole('button', { name: 'Rolling…' }));
  expect(connection.sendMessage).toHaveBeenCalledTimes(1);
  expect(connection.sendMessage).toHaveBeenCalledWith('rollDice', { userId: host.userId, gameId: 'game-42', turnNumber: 1, expectedRevision: 1, requestId: 'request-42' });
  update(view, { revision: 2 }); // Profile/connectivity revision is not action confirmation.
  expect(screen.getByRole('button', { name: 'Rolling…' })).toBeDisabled();
  emit('commandResult', { requestId: 'request-42', requestType: 'rollDice', gameId: 'game-42', userId: host.userId, turnNumber: 1, status: 'ACCEPTED', appliedRevision: 3 });
  update(view, { revision: 3, phase: 'RESOLVING_SPACE', availableActions: [], lastRoll: { userId: host.userId, turnNumber: 1 } });
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('resolve this landing or decision');
  expect(screen.queryByRole('button', { name: /skip|resolve/i })).not.toBeInTheDocument();
});
test('end turn waits for snapshot, follows guest, then server wraparound returns to the host', () => {
  connection.gameState = { ...connection.gameState, phase: 'AWAITING_END_TURN', availableActions: ['END_TURN'] };
  const view = render(<TurnPanel connection={connection} />);
  fireEvent.click(screen.getByRole('button', { name: 'End Turn' }));
  expect(connection.sendMessage).toHaveBeenCalledWith('endTurn', expect.objectContaining({ userId: host.userId, gameId: 'game-42', turnNumber: 1, expectedRevision: 1 }));
  emit('commandResult', { requestId: 'request-42', requestType: 'endTurn', gameId: 'game-42', userId: host.userId, turnNumber: 1, status: 'ACCEPTED', appliedRevision: 2 });
  expect(screen.getByRole('button', { name: 'Ending turn…' })).toBeDisabled();
  update(view, { revision: 2, turnNumber: 2, activePlayerId: guest.userId, phase: 'AWAITING_ROLL', availableActions: ['ROLL_DICE'] });
  expect(screen.getByText('Active player: Alex · Seat 2')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeDisabled();
  update(view, { revision: 5, turnNumber: 3, activePlayerId: host.userId });
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeEnabled();
  expect(screen.getByRole('heading', { name: 'Turn 3' })).toBeInTheDocument();
});
test.each(['guest', 'observer', 'disconnected', 'syncing', 'offline-active', 'unsupported'])('blocks commands for %s', scenario => {
  if (scenario === 'guest') connection.currentUserId = guest.userId;
  if (scenario === 'observer') connection.currentUserId = null;
  if (scenario === 'disconnected') connection.isConnected = false;
  if (scenario === 'syncing') connection.isGameSynchronized = false;
  if (scenario === 'offline-active') connection.gameState.players = [{ ...host, connected: false }, guest];
  if (scenario === 'unsupported') connection.gameState.availableActions = [];
  render(<TurnPanel connection={connection} />);
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'End Turn' })).toBeDisabled();
  expect(connection.sendMessage).not.toHaveBeenCalled();
  if (scenario === 'offline-active') expect(screen.getByRole('status')).toHaveTextContent('Their turn is paused');
});
test('errors are correlated and an unsent command or rejection permits another attempt', () => {
  render(<TurnPanel connection={connection} />);
  connection.sendMessage.mockReturnValueOnce(false);
  fireEvent.click(screen.getByRole('button', { name: 'Roll Dice' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Unable to send');
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeDisabled();
  emit('gameSync', {});
  fireEvent.click(screen.getByRole('button', { name: 'Retry action' }));
  emit('lobbyError', { requestId: 'other', requestType: 'rollDice', message: 'Unrelated' });
  expect(screen.getByRole('button', { name: 'Rolling…' })).toBeDisabled();
  emit('lobbyError', { requestId: 'request-42', requestType: 'rollDice', message: 'Game changed.' });
  expect(screen.getByRole('alert')).toHaveTextContent('Game changed.');
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeEnabled();
});
test('a lost confirmation times out and requests resynchronization', () => {
  jest.useFakeTimers(); render(<TurnPanel connection={connection} />);
  fireEvent.click(screen.getByRole('button', { name: 'Roll Dice' }));
  act(() => jest.advanceTimersByTime(10000));
  expect(screen.getByRole('alert')).toHaveTextContent('No action confirmation');
  expect(connection.resyncGame).toHaveBeenCalledTimes(1);
});
test('movement state is server-owned and exposes no turn actions', () => {
  connection.gameState = { ...connection.gameState, phase: 'RESOLVING_MOVEMENT', availableActions: ['ROLL_DICE', 'END_TURN'] };
  render(<TurnPanel connection={connection} />);
  expect(screen.getByText('Phase: Moving')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'End Turn' })).toBeDisabled();
});
test('pending mandatory payment blocks both actions and explains the paused turn', () => {
  connection.gameState = { ...connection.gameState, phase: 'RESOLVING_SPACE', availableActions: [],
    pendingObligation: { amount: 200, debtorUserId: host.userId } };
  render(<TurnPanel connection={connection} />);
  expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'End Turn' })).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('mandatory payment is pending');
  expect(connection.sendMessage).not.toHaveBeenCalled();
});
test('purchase sends exact decision context once and waits for authoritative ownership', () => {
  connection.gameState = { ...connection.gameState, phase: 'RESOLVING_SPACE', availableActions: ['BUY_PROPERTY', 'PASS_PROPERTY'],
    pendingPurchase: { id: 'decision-1', userId: host.userId, spaceId: 'baltic-avenue', spaceIndex: 3, price: 60 } };
  const view = render(<TurnPanel connection={connection} />);
  expect(screen.getByRole('group', { name: 'Property purchase decision' })).toHaveTextContent('Baltic Avenue');
  expect(screen.getByText('Purchase price: $60')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'End Turn' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Buy Property' }));
  fireEvent.click(screen.getByRole('button', { name: 'Pass' }));
  expect(connection.sendMessage).toHaveBeenCalledTimes(1);
  expect(connection.sendMessage).toHaveBeenCalledWith('buyProperty', { userId: host.userId, gameId: 'game-42', turnNumber: 1,
    requestId: 'request-42', expectedRevision: 1, decisionId: 'decision-1', spaceId: 'baltic-avenue' });
  emit('commandResult', { requestId: 'request-42', requestType: 'buyProperty', gameId: 'game-42', userId: host.userId, turnNumber: 1, status: 'ACCEPTED', appliedRevision: 2 });
  expect(screen.getByRole('button', { name: 'Buying…' })).toBeDisabled();
  update(view, { revision: 2, pendingPurchase: null, ownership: { 'baltic-avenue': host.userId }, phase: 'AWAITING_END_TURN', availableActions: ['END_TURN'] });
  expect(screen.getByRole('button', { name: 'End Turn' })).toBeEnabled();
});
test.each(['insufficient', 'observer', 'offline', 'syncing'])('purchase controls respect %s eligibility', scenario => {
  connection.gameState = { ...connection.gameState, phase: 'RESOLVING_SPACE', availableActions: ['PASS_PROPERTY'],
    pendingPurchase: { id: 'decision-1', userId: host.userId, spaceId: 'baltic-avenue', spaceIndex: 3, price: 60 } };
  if (scenario === 'observer') connection.currentUserId = guest.userId;
  if (scenario === 'offline') connection.isConnected = false;
  if (scenario === 'syncing') connection.isGameSynchronized = false;
  render(<TurnPanel connection={connection} />);
  if (scenario === 'observer') {
    expect(screen.queryByRole('button', { name: 'Buy Property' })).not.toBeInTheDocument();
    expect(screen.getByText('Waiting for Alex · Seat 1 to decide.')).toBeInTheDocument();
  } else {
    expect(screen.getByRole('button', { name: 'Buy Property' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Pass' })).toHaveProperty('disabled', scenario !== 'insufficient');
  }
});
test('pending Jail release blocks actions and a confirmed release offers the normal roll', () => {
  connection.gameState={...connection.gameState,phase:'RESOLVING_SPACE',availableActions:[],pendingObligation:{reason:'JAIL_RELEASE',amount:50}};
  const view=render(<TurnPanel connection={connection}/>);
  expect(screen.getByRole('status')).toHaveTextContent('Jail release payment is pending');
  expect(screen.getByRole('button',{name:'Roll Dice'})).toBeDisabled();
  update(view,{phase:'AWAITING_ROLL',availableActions:['ROLL_DICE'],pendingObligation:null,lastJail:{kind:'RELEASED',turnNumber:1}});
  expect(screen.getByRole('status')).toHaveTextContent('Take your normal roll from Just Visiting');
  expect(screen.getByRole('button',{name:'Roll Dice'})).toBeEnabled();
});
