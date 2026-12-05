import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { GameProvider } from '../context/GameContext';
import PlayerLegend from './PlayerLegend';
import { boardConfig } from './BoardConfig';
const show = (position, isInJail = false) => render(<GameProvider authoritativePlayers={[
  { id: 1, displayName: 'Alex', color: '#2196f3', position, isInJail },
]}><PlayerLegend /></GameProvider>);
test.each([undefined, null, -1, 40, 1.5, '0'])('renders safely for invalid position %p', position => {
  show(position);
  expect(screen.getByText('Position unavailable')).toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'Alex: Token 1' })).toBeInTheDocument();
});
test.each([0, 39])('preserves valid board label at %p', position => {
  show(position); expect(screen.getByText(boardConfig[position].name)).toBeInTheDocument();
});
test('preserves the Jail label for a valid position', () => {
  show(10, true); expect(screen.getByText('Jail')).toBeInTheDocument();
});

test('live player details use server balance, connectivity and active identity', () => {
  render(<GameProvider authoritativePlayers={[
    { id: 1, userId: 'a', displayName: 'Alex', color: '#2196f3', position: 10, isInJail: true, balance: 1325, connected: false },
    { id: 2, userId: 'b', displayName: 'Alex', color: '#4caf50', position: 0, balance: 1500, connected: true },
  ]}><PlayerLegend showLiveDetails activePlayerId="a" /></GameProvider>);
  expect(screen.getByText('$1,325')).toBeInTheDocument(); expect(screen.getByText('$1,500')).toBeInTheDocument();
  expect(screen.getByText('Disconnected · Active turn')).toBeInTheDocument();
  expect(screen.getByText('Connected')).toBeInTheDocument(); expect(screen.getByText('Jail')).toBeInTheDocument();
});
