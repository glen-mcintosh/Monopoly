import { useCallback, useEffect, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';

const MAX_ATTEMPTS = 3;
const LIFETIME = 60000;
const recoverCodes = new Set(['STALE_STATE', 'STALE_TURN', 'WRONG_GAME', 'GAME_NOT_STARTED', 'IDENTITY_MISMATCH', 'NOT_JOINED', 'PLAYER_DISCONNECTED', 'REQUEST_ID_REUSED', 'STALE_DECISION']);
const advice = {
  NOT_YOUR_TURN: 'Wait for your turn.', STALE_STATE: 'Synchronize, then choose a new action.',
  STALE_TURN: 'Synchronize, then choose a new action.', WRONG_GAME: 'Synchronize the current game.',
  GAME_NOT_STARTED: 'Return to the lobby and wait for a game.', IDENTITY_MISMATCH: 'Reconnect using your saved player identity.',
  NOT_JOINED: 'Reconnect or join the lobby.', NOT_GAME_PLAYER: 'Only seated players can take turns.',
  INVALID_TURN_PHASE: 'Wait for a legal action from the server.', INVALID_MESSAGE: 'Reload the updated client before trying again.',
  REQUEST_ID_REUSED: 'Synchronize before choosing a new action.', DICE_UNAVAILABLE: 'Try a new roll when dice are available.',
  STALE_DECISION: 'Use the current purchase decision.', INSUFFICIENT_FUNDS: 'You can Pass to continue.',
  PLAYER_DISCONNECTED: 'Reconnect before continuing.',
};

export default function useGameCommand(connection = {}) {
  const { gameState: game, currentUserId, isConnected, isGameSynchronized, sendMessage, subscribe, resyncGame } = connection || {};
  const [command, setCommand] = useState(null);
  const [error, setError] = useState('');
  const [needsSync, setSyncState] = useState(false);
  const syncBlocked = useRef(false);
  const setNeedsSync = useCallback(value => { syncBlocked.current = value; setSyncState(value); }, []);
  const current = useRef(null);
  const context = useRef(null);
  const publish = useCallback(value => { current.current = value; setCommand(value); }, []);
  const synchronize = useCallback(() => { setNeedsSync(true); resyncGame?.(); }, [resyncGame, setNeedsSync]);
  const eligible = type => isConnected && isGameSynchronized === true && !syncBlocked.current && game?.status === 'STARTED'
    && game.activePlayerId === currentUserId && game.players.some(p => p.userId === currentUserId && p.connected === true)
    && (type === 'rollDice' ? game.phase === 'AWAITING_ROLL' && game.availableActions?.includes('ROLL_DICE')
      : type === 'endTurn' ? game.phase === 'AWAITING_END_TURN' && game.availableActions?.includes('END_TURN')
      : ['buyProperty', 'passProperty'].includes(type) && game.phase === 'RESOLVING_SPACE'
        && game.pendingPurchase?.userId === currentUserId
        && game.availableActions?.includes(type === 'buyProperty' ? 'BUY_PROPERTY' : 'PASS_PROPERTY'));

  useEffect(() => {
    if (!subscribe) return undefined;
    const releases = [subscribe('lobbyError', failure => {
      const pending = current.current;
      if (!pending || failure?.requestId !== pending.payload.requestId || failure.requestType !== pending.type
          || (failure.gameId && failure.gameId !== pending.payload.gameId)
          || (failure.userId && failure.userId !== pending.payload.userId)) return;
      publish(null);
      setError([failure.message || 'The server rejected the action.', advice[failure.code]].filter(Boolean).join(' '));
      if (recoverCodes.has(failure.code)) synchronize();
    }), subscribe('commandResult', receipt => {
      const pending = current.current;
      if (!pending || receipt?.requestId !== pending.payload.requestId || receipt.requestType !== pending.type
          || receipt.gameId !== pending.payload.gameId || receipt.userId !== pending.payload.userId
          || receipt.turnNumber !== pending.payload.turnNumber || receipt.status !== 'ACCEPTED'
          || !Number.isSafeInteger(receipt.appliedRevision) || receipt.appliedRevision <= pending.payload.expectedRevision) return;
      if (pending.appliedRevision != null) return; // Duplicate replies do not restart timers.
      publish({ ...pending, status: 'accepted', appliedRevision: receipt.appliedRevision }); setError('');
    }), subscribe('gameSync', () => setNeedsSync(false))];
    return () => releases.forEach(release => release());
  }, [subscribe, publish, synchronize, setNeedsSync]);

  useEffect(() => {
    const pending = current.current;
    const nextContext = game ? JSON.stringify([game.serverInstanceId, game.gameId]) : null;
    const changed = context.current != null && nextContext != null && context.current !== nextContext;
    if (nextContext != null) context.current = nextContext;
    if (changed) {
      publish(null); setNeedsSync(false); setError(pending ? 'The game changed. The previous request has been discarded.' : ''); return;
    }
    if (!pending) return;
    if ((game && (game.gameId !== pending.payload.gameId || game.serverInstanceId !== pending.serverInstanceId))
        || (currentUserId && currentUserId !== pending.payload.userId)) {
      publish(null); setError('The game or player changed. The previous request has been discarded.'); setNeedsSync(false); return;
    }
    if (pending.appliedRevision != null && game?.revision >= pending.appliedRevision) { publish(null); setError(''); }
  }, [game, currentUserId, command, publish, setNeedsSync]);

  useEffect(() => {
    if (isConnected || !current.current) return;
    publish({ ...current.current, status: 'uncertain' }); setNeedsSync(true);
    setError('Connection lost. The action outcome is unknown. Reconnect and synchronize before retrying.');
  }, [isConnected, publish, setNeedsSync]);

  useEffect(() => {
    if (!command || command.status === 'uncertain') return undefined;
    const timer = setTimeout(() => {
      const pending = current.current;
      if (!pending) return;
      publish({ ...pending, status: 'uncertain' });
      setError('No action confirmation received. Synchronize, then retry the same request to check its outcome.'); synchronize();
    }, 10000);
    return () => clearTimeout(timer);
  }, [command, publish, synchronize]);
  useEffect(() => {
    if (!command) return undefined;
    const timer = setTimeout(() => {
      publish(null); setError('The request recovery window expired. Synchronize before choosing a new action.'); synchronize();
    }, Math.max(0, command.createdAt + LIFETIME - Date.now()));
    return () => clearTimeout(timer);
  }, [command, publish, synchronize]);

  const transmit = pending => {
    publish({ ...pending, status: 'sending', attempts: pending.attempts + 1 }); setError('');
    if (!sendMessage(pending.type, pending.payload)) {
      publish({ ...pending, status: 'uncertain', attempts: pending.attempts + 1 });
      setError('Unable to send the action. Synchronize before retrying the same request.'); synchronize();
    }
  };
  const send = type => {
    if (current.current || !eligible(type)) return false;
    transmit({ type, serverInstanceId: game.serverInstanceId, createdAt: Date.now(), attempts: 0,
      payload: Object.freeze({ userId: currentUserId, gameId: game.gameId, turnNumber: game.turnNumber,
        requestId: uuidv4(), expectedRevision: game.revision,
        ...(['buyProperty', 'passProperty'].includes(type) ? { decisionId: game.pendingPurchase.id, spaceId: game.pendingPurchase.spaceId } : {}) }) });
    return true;
  };
  const canRetry = !!command && command.status === 'uncertain' && command.attempts < MAX_ATTEMPTS
    && command.appliedRevision == null && Date.now() < command.createdAt + LIFETIME
    && isConnected && isGameSynchronized === true && !needsSync && currentUserId === command.payload.userId
    && game?.gameId === command.payload.gameId && game.serverInstanceId === command.serverInstanceId;
  const retry = () => {
    if (canRetry && !syncBlocked.current && current.current === command && Date.now() < command.createdAt + LIFETIME) transmit(command);
  };
  const cancel = () => {
    if (!current.current) return;
    publish(null); setError('Stopped waiting locally. The server action was not cancelled. Synchronize before choosing a new action.'); synchronize();
  };
  return { send, retry, cancel, synchronize, canRetry, command, error, needsSync,
    blocked: !!command || needsSync, waiting: !!command && command.status !== 'uncertain',
    canSend: type => !current.current && eligible(type) };
}
