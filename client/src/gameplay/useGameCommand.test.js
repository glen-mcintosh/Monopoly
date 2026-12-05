import { act, renderHook } from '@testing-library/react';
import useGameCommand from './useGameCommand';
import { v4 } from 'uuid';
jest.mock('uuid', () => ({ v4: jest.fn() }));
let c, listeners, sequence;
beforeEach(() => {
  jest.useFakeTimers(); listeners = new Map(); sequence = 0; v4.mockImplementation(() => `request-${++sequence}`);
  c = { isConnected: true, isGameSynchronized: true, currentUserId: 'user-host0001',
    gameState: { serverInstanceId: 'server-a', status: 'STARTED', gameId: 'game', turnNumber: 1, revision: 1,
      activePlayerId: 'user-host0001', players: [{ userId: 'user-host0001', connected: true }], phase: 'AWAITING_ROLL', availableActions: ['ROLL_DICE'] },
    sendMessage: jest.fn(() => true), resyncGame: jest.fn(), subscribe: (type, fn) => { listeners.set(type, fn); return () => listeners.delete(type); } };
});
afterEach(() => jest.useRealTimers());
const mount = () => renderHook(() => useGameCommand(c));
const emit = (type, payload) => act(() => listeners.get(type)(payload));
const timeout = () => act(() => jest.advanceTimersByTime(10000));
const send = (hook, type = 'rollDice') => act(() => hook.result.current.send(type));
const receipt = (hook, patch = {}) => {
  const pending = hook.result.current.command;
  emit('commandResult', { ...pending.payload, requestType: pending.type, status: 'ACCEPTED', appliedRevision: 2, ...patch });
};
const sync = () => emit('gameSync', {});
test.each(['rollDice', 'endTurn'])('%s retries keep the exact request even when the current turn/revision changed', type => {
  if (type === 'endTurn') c.gameState = { ...c.gameState, phase: 'AWAITING_END_TURN', availableActions: ['END_TURN'] };
  const hook = mount(); send(hook, type); const original = c.sendMessage.mock.calls[0];
  timeout(); expect(hook.result.current.canRetry).toBe(false);
  act(() => hook.result.current.retry()); expect(c.sendMessage).toHaveBeenCalledTimes(1);
  c = { ...c, gameState: { ...c.gameState, revision: 8, turnNumber: 3, activePlayerId: 'someone-else' } }; hook.rerender(); sync();
  expect(hook.result.current.canRetry).toBe(true);
  act(() => { hook.result.current.retry(); hook.result.current.retry(); });
  expect(c.sendMessage).toHaveBeenCalledTimes(2);
  expect(c.sendMessage.mock.calls[1]).toEqual(original);
  expect(c.sendMessage.mock.calls[1][1]).toBe(original[1]);
  receipt(hook, { replayed: true }); expect(hook.result.current.command).toBeNull();
});
test('receipt matching checks identity, game, type, turn and revision; snapshots alone never claim success', () => {
  const hook = mount(); send(hook);
  for (const patch of [{ requestId: 'other' }, { userId: 'other' }, { gameId: 'other' }, { requestType: 'endTurn' }, { turnNumber: 9 }, { appliedRevision: 1 }]) receipt(hook, patch);
  expect(hook.result.current.command.appliedRevision).toBeUndefined();
  c = { ...c, gameState: { ...c.gameState, revision: 2, phase: 'RESOLVING_SPACE' } }; hook.rerender();
  expect(hook.result.current.command).not.toBeNull();
  receipt(hook); expect(hook.result.current.command).toBeNull();
});
test('duplicate acknowledgements do not restart the state-confirmation timeout', () => {
  const hook = mount(); send(hook); receipt(hook);
  act(() => jest.advanceTimersByTime(6000)); receipt(hook, { replayed: true });
  act(() => jest.advanceTimersByTime(4000));
  expect(hook.result.current.command.status).toBe('uncertain');
  expect(c.resyncGame).toHaveBeenCalledTimes(1);
  expect(hook.result.current.canRetry).toBe(false); // Accepted: wait for state rather than resend.
});
test('stale rejection blocks fresh actions until resync; the next action has a new ID and current revision', () => {
  const hook = mount(); send(hook);
  emit('lobbyError', { requestId: 'request-1', requestType: 'rollDice', code: 'STALE_STATE', message: 'State changed.' });
  expect(hook.result.current.needsSync).toBe(true); send(hook); expect(c.sendMessage).toHaveBeenCalledTimes(1);
  c = { ...c, gameState: { ...c.gameState, revision: 4 } }; hook.rerender(); sync(); send(hook);
  expect(c.sendMessage.mock.calls[1][1]).toMatchObject({ requestId: 'request-2', expectedRevision: 4 });
});
test('dice failure is a completed rejection: a new attempt gets a new ID', () => {
  const hook = mount(); send(hook);
  emit('lobbyError', { requestId: 'request-1', requestType: 'rollDice', code: 'DICE_UNAVAILABLE', message: 'Dice unavailable.' });
  expect(hook.result.current.error).toContain('Try a new roll'); send(hook);
  expect(c.sendMessage.mock.calls[1][1].requestId).toBe('request-2');
});
test('disconnect keeps the request, waits for confirmed identity and resync, and never automatically resends', () => {
  const hook = mount(); send(hook); const original = c.sendMessage.mock.calls[0];
  c = { ...c, isConnected: false, isGameSynchronized: false, currentUserId: null }; hook.rerender();
  expect(hook.result.current.command.status).toBe('uncertain');
  c = { ...c, isConnected: true, isGameSynchronized: true, currentUserId: 'user-host0001' }; hook.rerender();
  expect(hook.result.current.canRetry).toBe(false); sync();
  expect(c.sendMessage).toHaveBeenCalledTimes(1); act(() => hook.result.current.retry());
  expect(c.sendMessage.mock.calls[1]).toEqual(original);
});
test.each(['game', 'server', 'player'])('a changed %s discards the old command and ignores delayed replies', change => {
  const hook = mount(); send(hook); const old = { ...hook.result.current.command.payload, requestType: 'rollDice', status: 'ACCEPTED', appliedRevision: 2 };
  c = { ...c, currentUserId: change === 'player' ? 'user-other001' : c.currentUserId,
    gameState: { ...c.gameState, gameId: change === 'game' ? 'replacement' : 'game', serverInstanceId: change === 'server' ? 'server-b' : 'server-a' } }; hook.rerender();
  expect(hook.result.current.command).toBeNull(); emit('commandResult', old); expect(hook.result.current.command).toBeNull();
});
test('cancel is local-only and requires synchronization before another action', () => {
  const hook = mount(); send(hook); act(() => hook.result.current.cancel());
  expect(hook.result.current.error).toContain('server action was not cancelled');
  send(hook); expect(c.sendMessage).toHaveBeenCalledTimes(1); sync(); send(hook);
  expect(c.sendMessage.mock.calls[1][1].requestId).toBe('request-2');
});
test('retry count and lifetime are bounded and unmount clears subscriptions/timers', () => {
  const hook = mount(); send(hook);
  for (let i = 0; i < 2; i++) { timeout(); sync(); act(() => hook.result.current.retry()); }
  timeout(); sync(); expect(hook.result.current.canRetry).toBe(false);
  expect(c.sendMessage).toHaveBeenCalledTimes(3);
  act(() => jest.advanceTimersByTime(30000));
  expect(hook.result.current.command).toBeNull(); expect(hook.result.current.needsSync).toBe(true);
  hook.unmount(); expect(listeners.size).toBe(0); expect(jest.getTimerCount()).toBe(0);
});
test('a failed send retains the original immutable payload for a manual retry', () => {
  c.sendMessage.mockReturnValueOnce(false); const hook = mount(); send(hook);
  const original = c.sendMessage.mock.calls[0]; expect(Object.isFrozen(original[1])).toBe(true);
  expect(hook.result.current.command.status).toBe('uncertain'); sync(); act(() => hook.result.current.retry());
  expect(c.sendMessage.mock.calls[1]).toEqual(original);
});
