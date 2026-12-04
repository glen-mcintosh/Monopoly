import { isGameSnapshot, reconcileGameSnapshot } from './gameSnapshots';
const state = { status: 'STARTED', gameId: 'game', serverInstanceId: 'server', stateVersion: 5,
  revision: 3, lobbyGeneration: 1, players: [], lobbyPlayers: [] };
test('rejects invalid snapshot cursors instead of accepting unordered state', () => {
  expect(isGameSnapshot(state)).toBe(true);
  for (const patch of [{ stateVersion: 0 }, { stateVersion: 1.5 }, { revision: -1 }, { serverInstanceId: null }, { lobbyPlayers: null }]) {
    expect(isGameSnapshot({ ...state, ...patch })).toBe(false);
    expect(reconcileGameSnapshot(state, { ...state, ...patch }, 'server')).toBe(state);
  }
});
test('ignores old/duplicate snapshots and accepts full state over version gaps', () => {
  expect(reconcileGameSnapshot(state, { ...state, stateVersion: 4 }, 'server')).toBe(state);
  expect(reconcileGameSnapshot(state, { ...state }, 'server')).toBe(state);
  const next = { ...state, stateVersion: 9 }; expect(reconcileGameSnapshot(state, next, 'server')).toBe(next);
});
test('orders reset and replacement games by stream version rather than game revision', () => {
  const reset = { ...state, status: 'WAITING', gameId: null, revision: 0, stateVersion: 6, lobbyGeneration: 2 };
  expect(reconcileGameSnapshot(state, reset, 'server')).toBe(reset);
  expect(reconcileGameSnapshot(reset, { ...state, revision: 100 }, 'server')).toBe(reset);
});
test('only a new connection may accept a different server instance', () => {
  const restart = { ...state, serverInstanceId: 'new-server', stateVersion: 1 };
  expect(reconcileGameSnapshot(state, restart, 'server')).toBe(state);
  expect(reconcileGameSnapshot(state, restart, null)).toBe(restart);
});

test('a higher stream version cannot regress the same game revision without explicit cursor recovery', () => {
  const olderGame = { ...state, stateVersion: 9, revision: 2 };
  expect(reconcileGameSnapshot(state, olderGame, 'server')).toBe(state);
  expect(reconcileGameSnapshot(state, olderGame, 'server', true)).toBe(olderGame);
});

const player = { userId: 'user-12345678', displayName: 'Alex', color: '#2196f3', position: 0 };
test.each([undefined, null, -1, 40, 1.5, '0', NaN, Infinity])('rejects position %p without replacing the last good snapshot', position => {
  const previous = { ...state, players: [player] };
  const malformed = { ...previous, stateVersion: 6, revision: 4, players: [{ ...player, position }] };
  expect(isGameSnapshot(malformed)).toBe(false);
  expect(reconcileGameSnapshot(previous, malformed, 'server')).toBe(previous);
  expect(reconcileGameSnapshot(previous, malformed, 'server', true)).toBe(previous);
  expect(reconcileGameSnapshot(null, malformed, 'server')).toBeNull();
});
test.each([0, 39])('accepts valid boundary position %p', position => {
  expect(isGameSnapshot({ ...state, players: [{ ...player, position }] })).toBe(true);
});
