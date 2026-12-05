package io.github.glenmcintosh.monopoly.game;

import com.google.gson.*;
import org.junit.Test;
import java.io.*;
import java.util.*;
import static org.junit.Assert.*;

public class PurchaseTest {
    private GameSession game(int cash, DiceSource dice) throws Exception {
        JsonObject json;
        try (var reader = new InputStreamReader(BoardCatalog.class.getResourceAsStream(BoardCatalog.RESOURCE), java.nio.charset.StandardCharsets.UTF_8)) {
            json = JsonParser.parseReader(reader).getAsJsonObject();
        }
        json.getAsJsonObject("rules").addProperty("startingBalance", cash);
        GameSession game = new GameSession(dice, BoardCatalog.read(new StringReader(json.toString())), LandingResolver.ordinary());
        game.start("a", List.of(new GameSession.Profile("a", "Alex", "red", 1), new GameSession.Profile("b", "Alex", "blue", 2)));
        return game;
    }
    private GameSession.Snapshot state(GameSession g) { return g.snapshot(null); }
    private void roll(GameSession g) { var s = state(g); g.rollDice(s.gameId(), s.turnNumber(), s.activePlayerId(), s.revision()); }
    private void decide(GameSession g, boolean buy) { var s=state(g); var d=s.pendingPurchase(); g.decidePurchase(s.gameId(), s.turnNumber(), s.activePlayerId(), s.revision(), d.id(), d.spaceId(), buy); }
    private void end(GameSession g) { var s=state(g); g.endTurn(s.gameId(), s.turnNumber(), s.activePlayerId(), s.revision()); }
    @Test public void streetsRailroadsUtilitiesOfferCanonicalPricesAndAtomicPurchase() throws Exception {
        for (int total : List.of(3, 5, 12)) {
            GameSession g=game(1500, () -> new DiceSource.Roll(total == 12 ? 6 : 1, total == 12 ? 6 : total-1));
            roll(g); var before=state(g); var d=before.pendingPurchase(); var space=BoardCatalog.standard().at(total);
            assertEquals(space.purchasePrice().intValue(), d.price()); assertEquals(space.id(), d.spaceId());
            assertEquals(List.of(GameSession.Action.BUY_PROPERTY, GameSession.Action.PASS_PROPERTY), before.availableActions());
            assertThrows(GameSession.RuleViolation.class, () -> end(g));
            assertThrows(GameSession.RuleViolation.class, () -> g.resolveSpace(before.gameId(), 1, "a", GameSession.SpaceResolution.RESOLVED));
            decide(g,true); var after=state(g);
            assertEquals(before.revision()+1,after.revision()); assertEquals(1500-d.price(),after.players().get(0).balance());
            assertEquals(Map.of(d.spaceId(),"a"),after.ownership()); assertNull(after.pendingPurchase());
            assertEquals(GameSession.Phase.AWAITING_END_TURN,after.phase()); assertEquals(LandingResolver.Kind.PURCHASED,after.lastLanding().kind());
            assertThrows(UnsupportedOperationException.class,()->after.ownership().put("x","b"));
        }
    }
    @Test public void insufficientFundsRetainsDecisionAndAllowsPassIncludingExactCashPurchase() throws Exception {
        for(int cash:List.of(59,60)) {
            GameSession g=game(cash,()->new DiceSource.Roll(1,2));roll(g);var before=state(g);
            if(cash==59) {
                assertEquals(List.of(GameSession.Action.PASS_PROPERTY),before.availableActions());
                assertEquals("INSUFFICIENT_FUNDS",assertThrows(GameSession.RuleViolation.class,()->decide(g,true)).code());
                assertEquals(before,state(g));decide(g,false);assertEquals(59,state(g).players().get(0).balance());assertTrue(state(g).ownership().isEmpty());
            } else {decide(g,true);assertEquals(0,state(g).players().get(0).balance());}
        }
    }
    @Test public void decisionsSurviveProfileAndConnectionChangesButStaleContextCannotMutateThem() throws Exception {
        GameSession g=game(1500,()->new DiceSource.Roll(1,2));roll(g);var original=state(g);var d=original.pendingPurchase();
        g.rename("a","New name");g.setConnected("a",false);assertTrue(state(g).availableActions().isEmpty());g.setConnected("a",true);
        assertEquals(d,state(g).pendingPurchase());var s=state(g);
        assertEquals("STALE_STATE",assertThrows(GameSession.RuleViolation.class,()->g.decidePurchase(s.gameId(),1,"a",original.revision(),d.id(),d.spaceId(),true)).code());
        assertEquals("NOT_YOUR_TURN",assertThrows(GameSession.RuleViolation.class,()->g.decidePurchase(s.gameId(),1,"b",s.revision(),d.id(),d.spaceId(),true)).code());
        for(String[] bad:List.of(new String[]{"wrong",d.spaceId()},new String[]{d.id(),"reading-railroad"}))
            assertEquals("STALE_DECISION",assertThrows(GameSession.RuleViolation.class,()->g.decidePurchase(s.gameId(),1,"a",s.revision(),bad[0],bad[1],true)).code());
        assertEquals(s,state(g));decide(g,false);assertEquals(LandingResolver.Kind.PASSED,state(g).lastLanding().kind());
        g.reset();assertTrue(state(g).ownership().isEmpty());assertNull(state(g).pendingPurchase());
    }
    @Test public void ownedLandingsNeverRepurchaseOrChargeRentAndOwnershipPersists() throws Exception {
        Deque<DiceSource.Roll> dice=new ArrayDeque<>(List.of(new DiceSource.Roll(1,2),new DiceSource.Roll(1,2),new DiceSource.Roll(6,6),new DiceSource.Roll(6,6),new DiceSource.Roll(6,6),new DiceSource.Roll(6,6),new DiceSource.Roll(6,6),new DiceSource.Roll(6,6),new DiceSource.Roll(2,2)));
        GameSession g=game(1500,dice::removeFirst);roll(g);decide(g,true);end(g);roll(g);
        assertNull(state(g).pendingPurchase());assertEquals(1500,state(g).players().get(1).balance());assertEquals(LandingResolver.Kind.PROPERTY_OWNED,state(g).lastLanding().kind());end(g);
        for(int i=0;i<6;i++){roll(g);if(state(g).pendingPurchase()!=null)decide(g,false);end(g);}
        roll(g);assertEquals(3,state(g).players().get(0).position());assertNull(state(g).pendingPurchase());assertEquals(1640,state(g).players().get(0).balance());assertEquals(Map.of("baltic-avenue","a"),state(g).ownership());
    }
}
