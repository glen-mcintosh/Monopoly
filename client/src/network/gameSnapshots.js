import { isBoardPosition } from '../board/positions';

const validProfile = player => player && typeof player.userId === 'string'
  && typeof player.displayName === 'string' && typeof player.color === 'string';

// Full snapshots are ordered across games/resets within one server instance.
export const isGameSnapshot = snapshot => !!snapshot
  && ['WAITING', 'STARTED'].includes(snapshot.status)
  && typeof snapshot.serverInstanceId === 'string' && snapshot.serverInstanceId.length > 0
  && Number.isSafeInteger(snapshot.stateVersion) && snapshot.stateVersion > 0
  && Number.isSafeInteger(snapshot.revision) && snapshot.revision >= 0
  && Number.isSafeInteger(snapshot.lobbyGeneration) && snapshot.lobbyGeneration > 0
  && Array.isArray(snapshot.players) && snapshot.players.every(player => validProfile(player) && isBoardPosition(player.position))
  && Array.isArray(snapshot.lobbyPlayers) && snapshot.lobbyPlayers.every(validProfile)
  && (snapshot.status === 'WAITING' ? snapshot.gameId === null && snapshot.revision === 0
    : typeof snapshot.gameId === 'string' && snapshot.gameId.length > 0 && snapshot.revision > 0);

export const reconcileGameSnapshot = (previous, incoming, connectionInstance, authoritative = false) => {
  if (!isGameSnapshot(incoming) || (connectionInstance && incoming.serverInstanceId !== connectionInstance)) return previous;
  if (!authoritative && previous?.serverInstanceId === incoming.serverInstanceId && previous.gameId === incoming.gameId
      && incoming.revision < previous.revision) return previous;
  if (!authoritative && previous?.serverInstanceId === incoming.serverInstanceId && incoming.stateVersion <= previous.stateVersion) return previous;
  return incoming;
};
