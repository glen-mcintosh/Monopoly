import { isBoardPosition } from '../board/positions';

const validProfile = player => player && typeof player.userId === 'string'
  && typeof player.displayName === 'string' && typeof player.color === 'string';

const kinds = ['NEUTRAL', 'TAX_PAID', 'PAYMENT_PENDING', 'CARDS_DEFERRED', 'PURCHASES_DEFERRED', 'JAIL_DEFERRED'];
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const validLanding = snapshot => {
  const landing = snapshot.lastLanding;
  if (landing == null) return true;
  return landing.gameId === snapshot.gameId && Number.isSafeInteger(landing.turnNumber) && landing.turnNumber > 0
    && landing.turnNumber <= snapshot.turnNumber && snapshot.players.some(player => player.userId === landing.userId)
    && typeof landing.spaceId === 'string' && isBoardPosition(landing.spaceIndex) && kinds.includes(landing.kind)
    && [landing.salaryAwarded, landing.taxPaid, landing.balanceBefore, landing.balanceAfter].every(nonnegative);
};
const validObligation = snapshot => {
  const due = snapshot.pendingObligation;
  return due == null || (typeof due.id === 'string' && due.id.length > 0 && due.creditorType === 'BANK'
    && due.creditorUserId === null && due.reason === 'TAX' && typeof due.spaceId === 'string'
    && Number.isSafeInteger(due.amount) && due.amount > 0 && snapshot.phase === 'RESOLVING_SPACE'
    && snapshot.players.some(player => player.userId === due.debtorUserId));
};

// Full snapshots are ordered across games/resets within one server instance.
export const isGameSnapshot = snapshot => !!snapshot
  && ['WAITING', 'STARTED'].includes(snapshot.status)
  && typeof snapshot.serverInstanceId === 'string' && snapshot.serverInstanceId.length > 0
  && Number.isSafeInteger(snapshot.stateVersion) && snapshot.stateVersion > 0
  && Number.isSafeInteger(snapshot.revision) && snapshot.revision >= 0
  && Number.isSafeInteger(snapshot.lobbyGeneration) && snapshot.lobbyGeneration > 0
  && Array.isArray(snapshot.players) && snapshot.players.every(player => validProfile(player) && isBoardPosition(player.position))
  && Array.isArray(snapshot.lobbyPlayers) && snapshot.lobbyPlayers.every(validProfile)
  && (snapshot.rulesetId == null || snapshot.rulesetId === 'FIRST_PLAYABLE_V1') && validLanding(snapshot) && validObligation(snapshot)
  && (snapshot.status === 'WAITING' ? snapshot.gameId === null && snapshot.revision === 0
    : typeof snapshot.gameId === 'string' && snapshot.gameId.length > 0 && snapshot.revision > 0);

export const reconcileGameSnapshot = (previous, incoming, connectionInstance, authoritative = false) => {
  if (!isGameSnapshot(incoming) || (connectionInstance && incoming.serverInstanceId !== connectionInstance)) return previous;
  if (!authoritative && previous?.serverInstanceId === incoming.serverInstanceId && previous.gameId === incoming.gameId
      && incoming.revision < previous.revision) return previous;
  if (!authoritative && previous?.serverInstanceId === incoming.serverInstanceId && incoming.stateVersion <= previous.stateVersion) return previous;
  return incoming;
};
