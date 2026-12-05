import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { boardConfig } from '../board/BoardConfig';
import { rollKey } from './rolls';

export default function useLiveMovement(game, connected, synchronized) {
  const [movement, setMovement] = useState(null);
  const [reduced, setReduced] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false);
  const previous = useRef(null);
  const animation = useRef(null);
  const timer = useRef(null);
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!media) return undefined;
    const change = () => setReduced(media.matches);
    media.addEventListener?.('change', change);
    return () => media.removeEventListener?.('change', change);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    const before = previous.current;
    const key = rollKey(game);
    previous.current = { game, key, ready: connected && synchronized };
    const cancel = () => { clearTimeout(timer.current); animation.current = null; setMovement(null); };
    const rolling = game.players.find(player => player.userId === game.lastRoll?.userId);
    if (!connected || !synchronized || reduced || !key || game.lastLanding?.kind === 'SENT_TO_JAIL' || (before && (before.game.gameId !== game.gameId
        || before.game.serverInstanceId !== game.serverInstanceId))) { cancel(); return; }
    if (before?.key === key) {
      // An authoritative correction, including Jail placement, interrupts visuals.
      if (animation.current && (rolling?.position !== game.lastRoll.destination || rolling.isInJail)) cancel();
      return;
    }
    cancel();
    // First load/recovery is a baseline, never an instruction to replay history.
    if (!before?.ready || game.revision <= before.game.revision
        || rolling?.position !== game.lastRoll.destination || rolling.isInJail
        || before.game.players.find(player => player.userId === rolling.userId)?.position !== game.lastRoll.origin) return;
    const roll = game.lastRoll;
    animation.current = key;
    setMovement({ key, userId: roll.userId, position: roll.origin });
    let step = 0;
    const advance = () => {
      if (animation.current !== key) return;
      step++;
      if (step >= roll.total) { animation.current = null; setMovement(null); return; }
      setMovement({ key, userId: roll.userId, position: (roll.origin + step) % boardConfig.length });
      timer.current = setTimeout(advance, 140);
    };
    timer.current = setTimeout(advance, 140);
  }, [game, connected, synchronized, reduced]);
  // Never mutate the accepted snapshot or use visual positions in commands.
  return game.players.map(player => movement && animation.current === movement.key && player.userId === movement.userId
    ? { ...player, position: movement.position } : player);
}
