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

test('invalid landing amounts or obligation state cannot poison the accepted cache', () => {
  const before = { ...state, turnNumber: 1, players: [player] };
  const landing = { gameId: 'game', turnNumber: 1, userId: player.userId, spaceId: 'income-tax', spaceIndex: 4,
    kind: 'TAX_PAID', salaryAwarded: 0, taxPaid: 200, balanceBefore: 1500, balanceAfter: 1300 };
  expect(isGameSnapshot({ ...before, lastLanding: landing })).toBe(true);
  for (const patch of [{ balanceAfter: -1 }, { taxPaid: '200' }, { spaceIndex: 40 }, { gameId: 'old-game' }, { userId: 'unknown' }]) {
    const invalid = { ...before, stateVersion: 6, lastLanding: { ...landing, ...patch } };
    expect(reconcileGameSnapshot(before, invalid, 'server')).toBe(before);
  }
  expect(isGameSnapshot({ ...before, pendingObligation: { id: 'due', debtorUserId: player.userId, creditorType: 'BANK', creditorUserId: null, reason: 'TAX', spaceId: 'income-tax', amount: 200 }, phase: 'AWAITING_END_TURN' })).toBe(false);
});
test('purchase decisions and ownership reject invalid context without replacing accepted state', () => {
  const base = { ...state, players: [{ userId: 'a', displayName: 'Alex', color: 'red', position: 3 }] };
  const incoming = { ...base, phase: 'RESOLVING_SPACE', activePlayerId: base.players[0].userId, ownership: {},
    pendingPurchase: { id: 'decision-1', userId: base.players[0].userId, spaceId: 'baltic-avenue', spaceIndex: 3, price: 60 } };
  expect(reconcileGameSnapshot(null,incoming)).toBe(incoming);
  for(const patch of [{price:-1},{spaceIndex:5},{userId:'unknown'},{id:''},{spaceId:'go'}, {spaceId:'unknown',spaceIndex:undefined}]) {
    expect(reconcileGameSnapshot(base,{...incoming,pendingPurchase:{...incoming.pendingPurchase,...patch}})).toBe(base);
  }
  expect(reconcileGameSnapshot(base,{...incoming,ownership:null})).toBe(base);
  expect(reconcileGameSnapshot(base,{...incoming,ownership:{'baltic-avenue':base.players[0].userId}})).toBe(base);
});
test('rent facts and player-creditor obligations restore and reject malformed money or identities', () => {
  const before={...state,turnNumber:1,players:[{...player,userId:'a'},{...player,userId:'b'}]};
  const rent={gameId:'game',turnNumber:1,payerUserId:'a',creditorUserId:'b',spaceId:'baltic-avenue',spaceIndex:3,
    quote:{amount:4,rule:'STREET_BASE',ownedCount:1,multiplier:1,diceTotal:0},paid:4,creditorBalanceAfter:1504};
  expect(isGameSnapshot({...before,lastRent:rent})).toBe(true);
  for(const patch of [{paid:-1},{paid:2},{creditorUserId:'a'},{creditorBalanceAfter:-1},{gameId:'wrong'},{spaceIndex:5},{quote:{...rent.quote,amount:'4'}}])
    expect(reconcileGameSnapshot(before,{...before,stateVersion:6,lastRent:{...rent,...patch}})).toBe(before);
  const due={id:'rent-debt',debtorUserId:'a',creditorType:'PLAYER',creditorUserId:'b',reason:'RENT',spaceId:'baltic-avenue',amount:4};
  const pending={...before,phase:'RESOLVING_SPACE',lastRent:{...rent,paid:0,creditorBalanceAfter:1500},pendingObligation:due};
  expect(isGameSnapshot(pending)).toBe(true);
  for(const patch of [{creditorUserId:'unknown'},{creditorUserId:'a'},{amount:-1},{reason:'TAX'}])
    expect(isGameSnapshot({...pending,pendingObligation:{...due,...patch}})).toBe(false);
});
test('Jail events and bank release obligations restore without accepting malformed fees', () => {
  const before={...state,turnNumber:3,players:[player]};
  const event={gameId:'game',turnNumber:3,userId:player.userId,kind:'RELEASED',feeAmount:50,feePaid:50,balanceAfter:1450};
  expect(isGameSnapshot({...before,lastJail:event})).toBe(true);
  for(const patch of [{feePaid:100},{feePaid:0},{feeAmount:-1},{gameId:'wrong'},{userId:'unknown'},{kind:'OTHER'}])
    expect(reconcileGameSnapshot(before,{...before,stateVersion:6,lastJail:{...event,...patch}})).toBe(before);
  const due={id:'release',debtorUserId:player.userId,creditorType:'BANK',creditorUserId:null,reason:'JAIL_RELEASE',spaceId:'just-visiting',amount:50};
  expect(isGameSnapshot({...before,phase:'RESOLVING_SPACE',pendingObligation:due,lastJail:{...event,kind:'PAYMENT_PENDING',feePaid:0}})).toBe(true);
});
