package io.github.glenmcintosh.monopoly.game;

import java.lang.reflect.Field;
import java.util.Map;

/** Test-only setup for economic edge cases. Never included in the executable JAR. */
public final class RentFixtures {
    private RentFixtures() {}
    public static void setup(GameSession game, Map<String,String> ownership, int payerCash, int creditorCash, int origin) {
        var s=game.snapshot(null); String payer=s.activePlayerId();
        var players=s.players().stream().map(p->new GameSession.Player(p.userId(),p.displayName(),p.color(),p.number(),
            p.userId().equals(payer)?origin:p.position(),false,p.userId().equals(payer)?payerCash:creditorCash,p.connected())).toList();
        var seeded=new GameSession.Snapshot(s.gameId(),s.status(),s.hostUserId(),players,s.turnOrder(),payer,s.revision(),
            GameSession.Phase.AWAITING_ROLL,s.turnNumber(),s.availableActions(),null,s.rulesetId(),null,null,ownership,null,null,null);
        try { Field field=GameSession.class.getDeclaredField("state");field.setAccessible(true);field.set(game,seeded); }
        catch(ReflectiveOperationException failure){throw new AssertionError(failure);}
    }
}
