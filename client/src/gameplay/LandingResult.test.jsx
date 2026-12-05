import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import LandingResult from './LandingResult';
const game = {
  rulesetId: 'FIRST_PLAYABLE_V1', players: [{ userId: 'a', displayName: 'Alex', number: 1 }],
  lastLanding: { gameId: 'g', turnNumber: 1, userId: 'a', spaceId: 'income-tax', spaceIndex: 4, kind: 'TAX_PAID', salaryAwarded: 0, taxPaid: 200, balanceBefore: 1500, balanceAfter: 1300 },
};
test('shows the accepted tax and resulting cash with player/seat identity', () => {
  render(<LandingResult game={game} />);
  expect(screen.getByRole('status')).toHaveTextContent('Tax paid: −$200');
  expect(screen.getByRole('status')).toHaveTextContent('Cash after landing: $1,300');
  expect(screen.getByRole('status')).toHaveTextContent('Alex · Seat 1');
});
test('reports GO salary and tax separately even when the net balance did not change', () => {
  render(<LandingResult game={{ ...game, lastLanding: { ...game.lastLanding, salaryAwarded: 200, balanceAfter: 1500 } }} />);
  expect(screen.getByRole('status')).toHaveTextContent('GO salary: +$200'); expect(screen.getByRole('status')).toHaveTextContent('Tax paid: −$200');
});
test('pending tax states the full amount owed and does not claim it was paid', () => {
  render(<LandingResult game={{ ...game, lastLanding: { ...game.lastLanding, kind: 'PAYMENT_PENDING', taxPaid: 0, balanceAfter: 100 }, pendingObligation: { amount: 200 } }} />);
  expect(screen.getByRole('status')).toHaveTextContent('Amount owed to bank: $200');
  expect(screen.getByRole('status')).toHaveTextContent('End Turn is unavailable');
  expect(screen.getByRole('status')).not.toHaveTextContent('Tax paid:');
});
test.each([
  ['CARDS_DEFERRED', 'No card is drawn'], ['PURCHASES_DEFERRED', 'Property purchases and rent are not implemented'],
  ['JAIL_DEFERRED', 'Jail release are not implemented'], ['NEUTRAL', 'No payment or decision is required'],
])('explains %s without implying unsupported mechanics were applied', (kind, text) => {
  render(<LandingResult game={{ ...game, lastLanding: { ...game.lastLanding, kind, taxPaid: 0 } }} />);
  expect(screen.getByRole('status')).toHaveTextContent(text);
});
