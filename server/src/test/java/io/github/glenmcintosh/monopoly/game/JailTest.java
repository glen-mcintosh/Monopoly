package io.github.glenmcintosh.monopoly.game;

import org.junit.Test;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.Assert.*;

public class JailTest {
    private final AtomicInteger draws=new AtomicInteger();
    private GameSession game(int cash,int origin,int count){
        var g=new GameSession(()->{draws.incrementAndGet();return new DiceSource.Roll(1,1);});var roster=new ArrayList<GameSession.Profile>();
        for(int i=1;i<=count;i++)roster.add(new GameSession.Profile("p"+i,"Alex","color"+i,i));
        g.start("p1",roster);RentFixtures.setup(g,Map.of(),cash,1500,origin);return g;
    }
    private GameSession.Snapshot state(GameSession g){return g.snapshot(null);}
    private void roll(GameSession g){var s=state(g);g.rollDice(s.gameId(),s.turnNumber(),s.activePlayerId(),s.revision());}
    private void end(GameSession g){var s=state(g);g.endTurn(s.gameId(),s.turnNumber(),s.activePlayerId(),s.revision());}
    @Test public void goToJailCommitsDirectPlacementWithoutSalaryInOneRevision(){
        var g=game(1500,28,2);var before=state(g);roll(g);var s=state(g);
        assertEquals(before.revision()+1,s.revision());assertEquals(30,s.lastRoll().destination());assertEquals(10,s.players().get(0).position());assertTrue(s.players().get(0).isInJail());
        assertEquals(1500,s.players().get(0).balance());assertEquals(0,s.lastLanding().salaryAwarded());assertEquals(LandingResolver.Kind.SENT_TO_JAIL,s.lastLanding().kind());
        assertEquals(GameSession.Phase.AWAITING_END_TURN,s.phase());assertEquals("SENT_TO_JAIL",s.lastJail().kind());assertNull(s.pendingObligation());
        assertThrows(GameSession.RuleViolation.class,()->roll(g));assertEquals(s,state(g));
    }
    @Test public void releaseChargesOnceAtNextTurnAndNeverSkipsPlayersOrDrawsDice(){
        for(int count:List.of(2,3,4)){
            draws.set(0);var g=game(1500,28,count);roll(g);end(g);
            for(int i=2;i<=count;i++){assertEquals("p"+i,state(g).activePlayerId());assertTrue(state(g).players().get(0).isInJail());roll(g);end(g);}
            var s=state(g);assertEquals("p1",s.activePlayerId());assertEquals(count+1,s.turnNumber());assertEquals(count,draws.get());assertEquals(1450,s.players().get(0).balance());
            assertFalse(s.players().get(0).isInJail());assertEquals(10,s.players().get(0).position());assertEquals("RELEASED",s.lastJail().kind());assertEquals(50,s.lastJail().feePaid());assertEquals(List.of(GameSession.Action.ROLL_DICE),s.availableActions());
            g.rename("p1","New");g.setConnected("p1",false);g.setConnected("p1",true);assertEquals(1450,state(g).players().get(0).balance());
            roll(g);assertEquals(10,state(g).lastRoll().origin());assertEquals(12,state(g).players().get(0).position());assertEquals(count+1,draws.get());
        }
    }
    @Test public void exactCashReleasesButInsufficientCashKeepsAStableBankDebt(){
        for(int cash:List.of(50,49)){
            var g=game(cash,28,2);roll(g);end(g);roll(g);long before=state(g).revision();end(g);var s=state(g);
            assertEquals(before+1,s.revision());assertEquals(cash==50?0:49,s.players().get(0).balance());assertEquals(cash!=50,s.players().get(0).isInJail());
            if(cash==50){assertNull(s.pendingObligation());assertEquals(GameSession.Phase.AWAITING_ROLL,s.phase());}
            else{
                var due=s.pendingObligation();assertEquals("JAIL_RELEASE",due.reason());assertEquals("BANK",due.creditorType());assertNull(due.creditorUserId());assertEquals(50,due.amount());assertEquals("just-visiting",due.spaceId());assertEquals("p1",due.debtorUserId());
                assertEquals("PAYMENT_PENDING",s.lastJail().kind());assertTrue(s.availableActions().isEmpty());assertEquals(0,s.lastJail().feePaid());
                assertThrows(GameSession.RuleViolation.class,()->roll(g));assertThrows(GameSession.RuleViolation.class,()->end(g));
                assertThrows(GameSession.RuleViolation.class,()->g.resolveSpace(s.gameId(),s.turnNumber(),"p1",GameSession.SpaceResolution.RESOLVED));
                g.setConnected("p1",false);g.setConnected("p1",true);g.rename("p1","New");assertEquals(due,state(g).pendingObligation());assertEquals(s.lastJail(),state(g).lastJail());
            }
        }
    }
    @Test public void disconnectedNextPlayerKeepsPausedTurnAndPaysOnlyOnReconnection(){
        var g=game(1500,28,2);roll(g);end(g);g.setConnected("p1",false);roll(g);end(g);var paused=state(g);
        assertEquals("p1",paused.activePlayerId());assertTrue(paused.players().get(0).isInJail());assertEquals(1500,paused.players().get(0).balance());assertTrue(paused.availableActions().isEmpty());
        assertThrows(GameSession.RuleViolation.class,()->roll(g));g.setConnected("p2",false);assertEquals(1500,state(g).players().get(0).balance());
        long before=state(g).revision();g.setConnected("p1",true);assertEquals(before+1,state(g).revision());assertEquals(1450,state(g).players().get(0).balance());assertFalse(state(g).players().get(0).isInJail());
        var released=state(g);g.setConnected("p1",true);assertEquals(released,state(g));
    }
    @Test public void ordinaryJustVisitingDoesNotImprisonOrChargeAndResetClearsEvents(){
        var g=game(1500,8,2);roll(g);assertEquals(10,state(g).players().get(0).position());assertFalse(state(g).players().get(0).isInJail());assertNull(state(g).lastJail());
        end(g);roll(g);end(g);assertEquals(1500,state(g).players().get(0).balance());assertEquals(List.of(GameSession.Action.ROLL_DICE),state(g).availableActions());
        g=game(1500,28,2);roll(g);g.reset();assertNull(state(g).lastJail());assertNull(state(g).pendingObligation());
    }
}
