import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import JailStatus from './JailStatus';
const player={userId:'a',displayName:'Alex',number:1,isInJail:true,connected:true};
const base={gameId:'g',turnNumber:3,activePlayerId:'b',phase:'AWAITING_ROLL',players:[player]};
const event={gameId:'g',turnNumber:1,userId:'a',kind:'SENT_TO_JAIL',feeAmount:50,feePaid:0,balanceAfter:1500};
test('names the imprisoned player and explains the limited next-turn fee',()=>{
  render(<JailStatus game={{...base,lastJail:event}}/>);
  expect(screen.getByRole('status')).toHaveTextContent('Alex · Seat 1 is in Jail. Release is resolved on their next connected active turn.');
  expect(screen.getByRole('status')).toHaveTextContent('No GO salary was awarded');
  expect(screen.getByRole('status')).toHaveTextContent('Release fee on the next turn: $50');
  expect(screen.getByText(/Three-attempt choices/)).toBeInTheDocument();
});
test('released status distinguishes payment from a movement or extra roll',()=>{
  render(<JailStatus game={{...base,players:[{...player,isInJail:false}],lastJail:{...event,kind:'RELEASED',feePaid:50,turnNumber:3}}}/>);
  expect(screen.getByRole('status')).toHaveTextContent('paid $50 to the bank and left Jail on Turn 3');
  expect(screen.getByRole('status')).toHaveTextContent('No movement was added');
});
test('unaffordable release shows full bank debt and no claimed payment',()=>{
  render(<JailStatus game={{...base,activePlayerId:'a',phase:'RESOLVING_SPACE',lastJail:{...event,kind:'PAYMENT_PENDING',turnNumber:3,balanceAfter:49}}}/>);
  expect(screen.getByRole('status')).toHaveTextContent('Release payment is pending; rolling is unavailable.');
  expect(screen.getByRole('status')).toHaveTextContent('Release fee owed to bank: $50. No fee has been paid.');
});
test('disconnected jailed active player stays paused',()=>{
  render(<JailStatus game={{...base,activePlayerId:'a',players:[{...player,connected:false}],lastJail:event}}/>);
  expect(screen.getByRole('status')).toHaveTextContent('Their turn is paused until reconnection');
});
