package io.github.glenmcintosh.monopoly.game;

import com.google.gson.*;
import org.junit.Test;
import java.io.*;
import java.util.*;
import static org.junit.Assert.*;

public class RentTest {
    private final BoardCatalog catalog=BoardCatalog.standard();
    private GameSession game(int cash,int ownerCash,int origin,Map<String,String> ownership,DiceSource.Roll dice) {
        var game=new GameSession(()->dice);game.start("a",List.of(new GameSession.Profile("a","Alex","red",1),new GameSession.Profile("b","Alex","blue",2)));
        RentFixtures.setup(game,ownership,cash,ownerCash,origin);return game;
    }
    private GameSession.Snapshot state(GameSession g){return g.snapshot(null);}
    private void roll(GameSession g){var s=state(g);g.rollDice(s.gameId(),s.turnNumber(),s.activePlayerId(),s.revision());}
    @Test public void everyStreetUsesBaseOrCompleteGroupRentAndSplitGroupsStayBase(){
        for(var space:catalog.spaces()) if(space.type()==BoardCatalog.Type.STREET){
            var owned=new HashMap<String,String>();owned.put(space.id(),"b");
            assertEquals(space.baseRent().intValue(),RentResolver.quote(catalog,space,owned,"b",12).amount());
            for(var other:catalog.spaces())if(other.colorGroup()==space.colorGroup())owned.put(other.id(),"b");
            var full=RentResolver.quote(catalog,space,owned,"b",2);assertEquals(space.baseRent()*2,full.amount());assertEquals("STREET_SET",full.rule());
            String other=owned.keySet().stream().filter(id->!id.equals(space.id())).findFirst().orElseThrow();owned.put(other,"a");
            assertEquals(space.baseRent().intValue(),RentResolver.quote(catalog,space,owned,"b",12).amount());
        }
    }
    @Test public void allRailroadCountsAndUtilityCountsUseOwnersAssetsAndAcceptedDice(){
        for(var type:List.of(BoardCatalog.Type.RAILROAD,BoardCatalog.Type.UTILITY)){
            var spaces=catalog.spaces().stream().filter(s->s.type()==type).toList();var owned=new HashMap<String,String>();
            for(var space:spaces)owned.put(space.id(),"a");
            for(int count=1;count<=spaces.size();count++){
                owned.put(spaces.get(count-1).id(),"b");
                for(int dice:List.of(2,7,12)){
                    var quote=RentResolver.quote(catalog,spaces.get(0),owned,"b",dice);
                    assertEquals(count,quote.ownedCount());assertEquals(type==BoardCatalog.Type.RAILROAD?catalog.rules().railroadRents().get(count-1).intValue():dice*catalog.rules().utilityMultipliers().get(count-1),quote.amount());
                }
            }
        }
    }
    @Test public void paidRentAndBothBalancesCommitWithMovementInOneRevisionIncludingExactCash(){
        for(int cash:List.of(4,1500)){
            var g=game(cash,1000,0,Map.of("baltic-avenue","b"),new DiceSource.Roll(1,2));var before=state(g);roll(g);var s=state(g);
            assertEquals(before.revision()+1,s.revision());assertEquals(3,s.players().get(0).position());assertEquals(cash-4,s.players().get(0).balance());assertEquals(1004,s.players().get(1).balance());
            assertEquals(4,s.lastRent().paid());assertEquals("b",s.lastRent().creditorUserId());assertEquals(GameSession.Phase.AWAITING_END_TURN,s.phase());assertNull(s.pendingObligation());
        }
    }
    @Test public void salaryCanFundRentAndSelfOrUnownedLandingsNeverCharge(){
        var g=game(1,1000,38,Map.of("baltic-avenue","b"),new DiceSource.Roll(2,3));roll(g);
        assertEquals(197,state(g).players().get(0).balance());assertEquals(200,state(g).lastLanding().salaryAwarded());assertEquals(4,state(g).lastRent().paid());
        for(var owned:List.of(Map.<String,String>of(),Map.of("baltic-avenue","a"))){
            g=game(100,1000,0,owned,new DiceSource.Roll(1,2));roll(g);assertNull(state(g).lastRent());assertEquals(100,state(g).players().get(0).balance());assertEquals(1000,state(g).players().get(1).balance());
            assertEquals(owned.isEmpty(),state(g).pendingPurchase()!=null);
        }
    }
    @Test public void insufficientCashRecordsFullPlayerDebtAndSurvivesRecoveryWithoutPartialTransfer(){
        var g=game(3,1000,0,Map.of("baltic-avenue","b"),new DiceSource.Roll(1,2));roll(g);var s=state(g);var due=s.pendingObligation();
        assertEquals("PLAYER",due.creditorType());assertEquals("RENT",due.reason());assertEquals("b",due.creditorUserId());assertEquals("a",due.debtorUserId());assertEquals(4,due.amount());assertEquals(0,s.lastRent().paid());
        assertEquals(3,s.players().get(0).balance());assertEquals(1000,s.players().get(1).balance());assertTrue(s.availableActions().isEmpty());
        assertThrows(GameSession.RuleViolation.class,()->g.endTurn(s.gameId(),s.turnNumber(),"a",s.revision()));
        assertThrows(GameSession.RuleViolation.class,()->g.resolveSpace(s.gameId(),s.turnNumber(),"a",GameSession.SpaceResolution.RESOLVED));
        g.rename("b","Owner");g.setConnected("a",false);g.setConnected("a",true);assertEquals(due,state(g).pendingObligation());assertEquals(s.lastRent(),state(g).lastRent());assertEquals(s.ownership(),state(g).ownership());
        g.reset();assertNull(state(g).lastRent());assertNull(state(g).pendingObligation());
    }
    @Test public void creditorAndQuoteOverflowRejectWithoutCommittingAnyMovementOrMoney() throws Exception {
        var g=game(1500,Integer.MAX_VALUE,0,Map.of("baltic-avenue","b"),new DiceSource.Roll(1,2));var before=state(g);
        assertEquals("BALANCE_LIMIT",assertThrows(GameSession.RuleViolation.class,()->roll(g)).code());assertEquals(before,state(g));
        JsonObject json;try(var reader=new InputStreamReader(BoardCatalog.class.getResourceAsStream(BoardCatalog.RESOURCE),java.nio.charset.StandardCharsets.UTF_8)){json=JsonParser.parseReader(reader).getAsJsonObject();}
        json.getAsJsonArray("spaces").get(3).getAsJsonObject().addProperty("baseRent",Integer.MAX_VALUE);
        var huge=BoardCatalog.read(new StringReader(json.toString()));
        assertThrows(ArithmeticException.class,()->RentResolver.quote(huge,huge.at(3),Map.of("baltic-avenue","b","mediterranean-avenue","b"),"b",3));
    }
}
