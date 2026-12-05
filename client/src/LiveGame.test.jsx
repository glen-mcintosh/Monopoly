import React from 'react';
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import LiveGame from './LiveGame';
jest.mock('./board/GameBoard', () => () => <div data-testid="board">Board</div>);
jest.mock('uuid', () => ({ v4: () => 'layout-test' }));
const player = { userId: 'user-12345678', displayName: 'Alex', color: '#2196f3', number: 1, position: 0, connected: true };
const connection = () => ({ isConnected: true, isGameSynchronized: true, currentUserId: player.userId,
  subscribe: () => () => {}, sendMessage: jest.fn(), resyncGame: jest.fn(),
  gameState: { status: 'STARTED', gameId: 'game', players: [player], activePlayerId: player.userId,
    turnNumber: 1, revision: 1, phase: 'AWAITING_ROLL', availableActions: ['ROLL_DICE'], lastRoll: null } });
test('groups every game panel in the sidebar while leaving the board outside it', () => {
  render(<LiveGame connection={connection()} />);
  const sidebar = screen.getByRole('complementary', { name: 'Game information and controls' });
  expect(sidebar).toContainElement(screen.getByRole('heading', { name: 'Game in progress' }));
  expect(sidebar).toContainElement(screen.getByRole('heading', { name: 'Turn 1' }));
  expect(sidebar).toContainElement(screen.getByRole('heading', { name: 'Dice' }));
  expect(sidebar).toContainElement(screen.getByRole('list', { name: 'Player legend' }));
  expect(sidebar).not.toContainElement(screen.getByTestId('board'));
  expect(within(sidebar).getByRole('button', { name: 'Roll Dice' })).toBeEnabled();
  expect(screen.getByRole('heading', { name: 'Game in progress' })).toHaveFocus();
});
test.each(['disconnected', 'syncing', 'error', 'spectator', 'landing'])('keeps %s feedback and legal action gating in the sidebar', state => {
  const c = connection();
  if (state === 'disconnected') c.isConnected = false;
  if (state === 'syncing') c.isGameSynchronized = false;
  if (state === 'error') { c.isGameSynchronized = false; c.syncError = 'Synchronization failed'; }
  if (state === 'spectator') c.currentUserId = null;
  if (state === 'landing') c.gameState = { ...c.gameState, phase: 'RESOLVING_SPACE', availableActions: [] };
  render(<LiveGame connection={c} />);
  const sidebar = screen.getByRole('complementary');
  expect(within(sidebar).getByRole('button', { name: 'Roll Dice' })).toBeDisabled();
  expect(within(sidebar).getByRole('button', { name: 'End Turn' })).toBeDisabled();
  if (state === 'error') {
    expect(within(sidebar).getByRole('status', { name: 'Game recovery status' })).toHaveTextContent('automatically');
    expect(within(sidebar).queryByRole('button', { name: /synchron/i })).not.toBeInTheDocument();
  }
  if (state === 'spectator') expect(within(sidebar).getByText(/new players cannot join/)).toBeInTheDocument();
});
