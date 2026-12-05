import React from 'react';
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import useLiveMovement from './useLiveMovement';
import DiceResult from './DiceResult';
import { rollKey } from './rolls';
const player = { userId: 'user-12345678', displayName: 'Alex', number: 1, position: 0, isInJail: false };
const base = (position = 0) => ({ gameId: 'game', serverInstanceId: 'server', revision: 1, turnNumber: 1,
  players: [{ ...player, position }, { ...player, userId: 'user-87654321', number: 2, position: 0 }], lastRoll: null });
const rolled = (game, die1 = 2, die2 = 3) => {
  const origin = game.players[0].position, total = die1 + die2, destination = (origin + total) % 40;
  return { ...game, revision: game.revision + 1, players: game.players.map((p, index) => index ? p : { ...p, position: destination }),
    lastRoll: { gameId: game.gameId, turnNumber: game.turnNumber, userId: player.userId, origin, destination, die1, die2, total, passedGo: origin + total >= 40 } };
};
function Harness({ game, connected = true, synced = true }) {
  const players = useLiveMovement(game, connected, synced);
  return <><pre data-testid="positions">{JSON.stringify(players.map(p => p.position))}</pre><DiceResult game={game} /></>;
}
const positions = () => JSON.parse(screen.getByTestId('positions').textContent);
let media, change;
beforeEach(() => { jest.useFakeTimers(); media = { matches: false, addEventListener: jest.fn((_, callback) => { change = callback; }), removeEventListener: jest.fn() }; window.matchMedia = jest.fn(() => media); });
afterEach(() => { jest.useRealTimers(); delete window.matchMedia; });
const tick = steps => { for (let i = 0; i < steps; i++) act(() => jest.advanceTimersByTime(140)); };
test('one accepted roll displays both dice, animates once and never mutates server positions', () => {
  const initial = base(), result = rolled(initial); const view = render(<Harness game={initial} />);
  view.rerender(<Harness game={result} />);
  expect(screen.getByRole('status', { name: 'Dice result' })).toHaveTextContent('2 + 3 = 5');
  expect(screen.getByRole('status')).toHaveTextContent('Alex · Seat 1 rolled');
  expect(positions()).toEqual([0, 0]); tick(2); expect(positions()).toEqual([2, 0]);
  expect(result.players[0].position).toBe(5);
  const metadata = { ...result, revision: 3, players: result.players.map(p => ({ ...p, displayName: 'Renamed' })) };
  view.rerender(<Harness game={metadata} />); tick(3); expect(positions()).toEqual([5, 0]);
  view.rerender(<Harness game={{ ...metadata, revision: 4 }} />); tick(5); expect(positions()).toEqual([5, 0]);
});
test.each([35, 38])('handles exact or crossed GO from %p', origin => {
  const initial = base(origin), result = rolled(initial); const view = render(<Harness game={initial} />);
  view.rerender(<Harness game={result} />); tick(2); expect(positions()[0]).toBe((origin + 2) % 40);
  tick(3); expect(positions()[0]).toBe(result.lastRoll.destination);
  expect(screen.getByText('Crossed GO')).toBeInTheDocument();
});
test('refresh/shared-ID mounts show the current server result without historical movement', () => {
  const result = rolled(base()); const view = render(<Harness game={result} />);
  expect(positions()[0]).toBe(5); tick(8); expect(positions()[0]).toBe(5);
  view.unmount(); render(<Harness game={result} />); expect(positions()[0]).toBe(5);
});
test('disconnect/recovery interrupts animation and does not replay the last roll', () => {
  const initial = base(), result = rolled(initial); const view = render(<Harness game={initial} />);
  view.rerender(<Harness game={result} />); tick(1); expect(positions()[0]).toBe(1);
  view.rerender(<Harness game={result} connected={false} synced={false} />); expect(positions()[0]).toBe(5);
  view.rerender(<Harness game={result} />); tick(8); expect(positions()[0]).toBe(5);
});
test('reduced motion on load or during movement snaps to the accepted result', () => {
  const initial = base(), result = rolled(initial); media.matches = true;
  const view = render(<Harness game={initial} />); view.rerender(<Harness game={result} />); expect(positions()[0]).toBe(5);
  media.matches = false; act(() => change());
  const next = rolled(result); view.rerender(<Harness game={next} />); tick(1); expect(positions()[0]).toBe(6);
  media.matches = true; act(() => change()); expect(positions()[0]).toBe(10); tick(8); expect(positions()[0]).toBe(10);
});
test('new snapshots interrupt old timers and authoritative Jail placement wins', () => {
  const initial = base(), result = rolled(initial); const view = render(<Harness game={initial} />);
  view.rerender(<Harness game={result} />); tick(1);
  const corrected = { ...result, revision: 3, players: [{ ...player, position: 10, isInJail: true }, result.players[1]] };
  view.rerender(<Harness game={corrected} />); tick(8); expect(positions()[0]).toBe(10);
});
test('a newer roll cancels the old path, and overlapping markers retain independent identity', () => {
  const initial = base(), result = rolled(initial), next = rolled(result, 3, 2);
  const view = render(<Harness game={initial} />); view.rerender(<Harness game={result} />); tick(1);
  view.rerender(<Harness game={next} />); expect(positions()[0]).toBe(5); tick(5); expect(positions()).toEqual([10, 0]);
});
test('invalid dice results do not animate or display invented outcomes', () => {
  const initial = base(), result = rolled(initial); const invalid = { ...result, lastRoll: { ...result.lastRoll, die1: 7 } };
  expect(rollKey(invalid)).toBeNull(); const view = render(<Harness game={initial} />);
  view.rerender(<Harness game={invalid} />); expect(positions()[0]).toBe(5);
  expect(screen.getByText('No server roll yet.')).toBeInTheDocument();
});

test('same-tile destinations retain both players and resize does not restart movement', () => {
  const initial = base(); initial.players[1].position = 5;
  const result = rolled(initial); const view = render(<Harness game={initial} />);
  view.rerender(<Harness game={result} />); tick(2);
  act(() => window.dispatchEvent(new Event('resize'))); expect(positions()).toEqual([2, 5]);
  tick(3); expect(positions()).toEqual([5, 5]);
});
test('game replacement cancels pending steps and unmount clears the timer', () => {
  const initial = base(), result = rolled(initial); const view = render(<Harness game={initial} />);
  view.rerender(<Harness game={result} />); tick(1);
  view.rerender(<Harness game={{ ...base(), gameId: 'replacement' }} />); tick(8); expect(positions()[0]).toBe(0);
  view.rerender(<Harness game={result} />); view.unmount(); expect(jest.getTimerCount()).toBe(0);
});
test('Go To Jail snaps to the authoritative Jail region and never animates through GO', () => {
  const initial=base(28), result=rolled(initial,1,1);
  result.players[0]={...result.players[0],position:10,isInJail:true};
  result.lastLanding={kind:'SENT_TO_JAIL'};
  const view=render(<Harness game={initial}/>);view.rerender(<Harness game={result}/>);
  expect(positions()[0]).toBe(10);expect(jest.getTimerCount()).toBe(0);tick(40);expect(positions()[0]).toBe(10);
  expect(screen.getByRole('status')).toHaveTextContent('Go To Jail → Jail. Direct transfer; no GO salary.');
  expect(screen.queryByText('Crossed GO')).not.toBeInTheDocument();
  view.unmount();render(<Harness game={result}/>);expect(positions()[0]).toBe(10);expect(jest.getTimerCount()).toBe(0);
});
