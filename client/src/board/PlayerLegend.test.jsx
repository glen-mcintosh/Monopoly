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
