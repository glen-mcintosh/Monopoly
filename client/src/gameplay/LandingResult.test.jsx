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
const rentGame = {
  ...game, players: [...game.players, { userId: 'b', displayName: 'Alex', number: 2 }],
  lastLanding: { ...game.lastLanding, spaceId: 'baltic-avenue', spaceIndex: 3, kind: 'RENT_PAID', taxPaid: 0, balanceAfter: 1492 },
  lastRent: { payerUserId: 'a', creditorUserId: 'b', quote: { amount: 8, rule: 'STREET_SET', ownedCount: 2, multiplier: 2, diceTotal: 0 }, paid: 8, creditorBalanceAfter: 1508 },
};
test('rent names payer and creditor seats and explains complete-group rent', () => {
  render(<LandingResult game={rentGame} />);
  expect(screen.getByLabelText('Rent payment')).toHaveTextContent('Alex · Seat 1 → Alex · Seat 2');
  expect(screen.getByLabelText('Rent payment')).toHaveTextContent('Complete color group: 2× base rent');
  expect(screen.getByLabelText('Rent payment')).toHaveTextContent('Rent paid: $8');
  expect(screen.getByLabelText('Rent payment')).toHaveTextContent('Owner cash after landing: $1,508');
});
test.each([
  ['RAILROAD', 4, 1, 0, '4 railroads owned'], ['UTILITY', 2, 10, 7, 'accepted dice 7 × 10'],
  ['STREET_BASE', 1, 1, 0, 'Unimproved street base rent'],
])('explains %s calculation from accepted state', (rule, ownedCount, multiplier, diceTotal, text) => {
  render(<LandingResult game={{ ...rentGame, lastRent: { ...rentGame.lastRent, quote: { amount: 70, rule, ownedCount, multiplier, diceTotal } } }} />);
  expect(screen.getByLabelText('Rent payment')).toHaveTextContent(text);
});
test('pending rent names the player creditor and never claims a transfer occurred', () => {
  render(<LandingResult game={{ ...rentGame, lastLanding: { ...rentGame.lastLanding, kind: 'RENT_PENDING', balanceAfter: 3 },
    lastRent: { ...rentGame.lastRent, paid: 0, creditorBalanceAfter: 1500 }, pendingObligation: { creditorType: 'PLAYER', creditorUserId: 'b', amount: 8 } }} />);
  expect(screen.getByRole('status')).toHaveTextContent('Amount owed to Alex · Seat 2: $8');
  expect(screen.getByLabelText('Rent payment')).toHaveTextContent('Rent due: $8');
  expect(screen.getByLabelText('Rent payment')).not.toHaveTextContent('Rent paid:');
});
test('a release obligation for the next player is not attached to the previous landing', () => {
  render(<LandingResult game={{...game,pendingObligation:{reason:'JAIL_RELEASE',creditorType:'BANK',amount:50,debtorUserId:'b'}}}/>);
  expect(screen.getByRole('status')).not.toHaveTextContent('Amount owed');
});
