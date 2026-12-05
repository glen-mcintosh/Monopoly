import { ownableSpaces } from '../board/ownership';
import { isBoardPosition } from '../board/positions';

const validProfile = player => player && typeof player.userId === 'string'
  && typeof player.displayName === 'string' && typeof player.color === 'string';

const kinds = ['SENT_TO_JAIL', 'RENT_PAID', 'RENT_PENDING', 'PURCHASE_PENDING', 'PROPERTY_OWNED', 'PURCHASED', 'PASSED', 'NEUTRAL', 'TAX_PAID', 'PAYMENT_PENDING', 'CARDS_DEFERRED', 'PURCHASES_DEFERRED', 'JAIL_DEFERRED'];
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
  return due == null || (typeof due.id === 'string' && due.id.length > 0 && ((due.creditorType === 'BANK' && due.creditorUserId === null && ['TAX', 'JAIL_RELEASE'].includes(due.reason))
      || (due.creditorType === 'PLAYER' && due.reason === 'RENT' && due.creditorUserId !== due.debtorUserId
        && snapshot.players.some(player => player.userId === due.creditorUserId))) && typeof due.spaceId === 'string'
    && Number.isSafeInteger(due.amount) && due.amount > 0 && snapshot.phase === 'RESOLVING_SPACE'
    && snapshot.players.some(player => player.userId === due.debtorUserId));
};

const validPurchases = snapshot => {
  if (snapshot.ownership === null) return false;
  if (snapshot.ownership != null && (typeof snapshot.ownership !== 'object' || Array.isArray(snapshot.ownership)
      || Object.entries(snapshot.ownership).some(([space, owner]) => !Object.prototype.hasOwnProperty.call(ownableSpaces, space)
        || !snapshot.players.some(player => player.userId === owner)))) return false;
  const decision = snapshot.pendingPurchase;
  return decision == null || (typeof decision.id === 'string' && decision.id.length > 0
    && typeof decision.spaceId === 'string' && Object.prototype.hasOwnProperty.call(ownableSpaces, decision.spaceId)
    && isBoardPosition(decision.spaceIndex) && ownableSpaces[decision.spaceId].index === decision.spaceIndex
    && Number.isSafeInteger(decision.price) && decision.price > 0 && snapshot.phase === 'RESOLVING_SPACE'
    && decision.userId === snapshot.activePlayerId && snapshot.players.some(player => player.userId === decision.userId)
    && !snapshot.ownership?.[decision.spaceId] && !snapshot.pendingObligation);
};

const validRent = snapshot => {
  const rent = snapshot.lastRent;
  if (rent == null) return true;
  return rent.gameId === snapshot.gameId && Number.isSafeInteger(rent.turnNumber) && rent.turnNumber > 0
    && rent.turnNumber <= snapshot.turnNumber && rent.payerUserId !== rent.creditorUserId
    && [rent.payerUserId, rent.creditorUserId].every(id => snapshot.players.some(player => player.userId === id))
    && Object.prototype.hasOwnProperty.call(ownableSpaces, rent.spaceId) && ownableSpaces[rent.spaceId].index === rent.spaceIndex
    && rent.quote && ['STREET_BASE', 'STREET_SET', 'RAILROAD', 'UTILITY'].includes(rent.quote.rule)
    && Number.isSafeInteger(rent.quote.amount) && rent.quote.amount > 0
    && Number.isSafeInteger(rent.quote.ownedCount) && rent.quote.ownedCount >= 1 && rent.quote.ownedCount <= 4
    && Number.isSafeInteger(rent.quote.multiplier) && rent.quote.multiplier > 0
    && Number.isSafeInteger(rent.quote.diceTotal) && (rent.quote.rule === 'UTILITY' ? rent.quote.diceTotal >= 2 && rent.quote.diceTotal <= 12 : rent.quote.diceTotal === 0)
    && (rent.paid === 0 || rent.paid === rent.quote.amount) && nonnegative(rent.creditorBalanceAfter);
};

const validJail = snapshot => {
  const event = snapshot.lastJail;
  if (event == null) return true;
  return event.gameId === snapshot.gameId && Number.isSafeInteger(event.turnNumber) && event.turnNumber > 0
    && event.turnNumber <= snapshot.turnNumber && snapshot.players.some(player => player.userId === event.userId)
    && ['SENT_TO_JAIL', 'RELEASED', 'PAYMENT_PENDING'].includes(event.kind)
    && Number.isSafeInteger(event.feeAmount) && event.feeAmount > 0 && nonnegative(event.balanceAfter)
    && event.feePaid === (event.kind === 'RELEASED' ? event.feeAmount : 0);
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
  && (snapshot.rulesetId == null || snapshot.rulesetId === 'FIRST_PLAYABLE_V1') && validLanding(snapshot) && validObligation(snapshot) && validPurchases(snapshot) && validRent(snapshot) && validJail(snapshot)
  && (snapshot.status === 'WAITING' ? snapshot.gameId === null && snapshot.revision === 0
    : typeof snapshot.gameId === 'string' && snapshot.gameId.length > 0 && snapshot.revision > 0);

export const reconcileGameSnapshot = (previous, incoming, connectionInstance, authoritative = false) => {
  if (!isGameSnapshot(incoming) || (connectionInstance && incoming.serverInstanceId !== connectionInstance)) return previous;
  if (!authoritative && previous?.serverInstanceId === incoming.serverInstanceId && previous.gameId === incoming.gameId
      && incoming.revision < previous.revision) return previous;
  if (!authoritative && previous?.serverInstanceId === incoming.serverInstanceId && incoming.stateVersion <= previous.stateVersion) return previous;
  return incoming;
};
