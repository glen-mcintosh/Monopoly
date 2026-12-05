package io.github.glenmcintosh.monopoly;

import com.google.gson.Gson;
import io.github.glenmcintosh.monopoly.game.*;
import org.junit.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.Assert.*;

public class RentCommandTest {
    private final AtomicInteger draws=new AtomicInteger();
    private final GameSession game=new GameSession(()->{draws.incrementAndGet();return new DiceSource.Roll(1,2);});
    private final LobbyService lobby=new LobbyService(0,false,game);
    private LobbyServiceTest.Client host,guest;
    private void send(LobbyServiceTest.Client c,String type,Object p){lobby.handle(c,new Gson().toJson(Map.of("type",type,"payload",p)));}
    private LobbyServiceTest.Client join(String id){var c=new LobbyServiceTest.Client();lobby.connect(c);send(c,"joinLobby",Map.of("userId",id));return c;}
    private Map<String,Object> command(String id){var s=lobby.gameState();return new HashMap<>(Map.of("userId","host","gameId",s.gameId(),"turnNumber",s.turnNumber(),"expectedRevision",s.revision(),"requestId",id));}
    @Before public void start(){host=join("host");guest=join("guest");send(host,"startGame",Map.of("userId","host"));RentFixtures.setup(game,Map.of("baltic-avenue","guest"),1500,1500,0);}
    @After public void close(){lobby.close();}
    @Test public void sharedIdentityReplayAndReorderedRollAfterEndCannotRepeatTheTransfer(){
        var shared=join("host");var p=command("rent");send(host,"rollDice",p);var accepted=lobby.gameState();var receipt=host.last("commandResult");
        assertEquals(1496,accepted.players().get(0).balance());assertEquals(1504,accepted.players().get(1).balance());assertEquals(4,receipt.getAsJsonObject("lastRent").get("paid").getAsInt());
        send(shared,"rollDice",p);assertTrue(shared.last("commandResult").get("replayed").getAsBoolean());assertEquals(accepted,lobby.gameState());
        send(host,"endTurn",command("end"));var ended=lobby.gameState();send(shared,"rollDice",p);assertEquals(ended,lobby.gameState());assertEquals(1,draws.get());
        assertEquals(receipt.get("lastRent"),shared.last("commandResult").get("lastRent"));
        var changed=new HashMap<>(p);changed.put("requestId","new-stale");send(shared,"rollDice",changed);assertEquals(ended,lobby.gameState());assertEquals("STALE_TURN",shared.last("lobbyError").get("code").getAsString());
    }
    @Test public void pendingPlayerDebtAndReceiptRestoreOnReconnectWithoutPayingOrDrawingAgain(){
        RentFixtures.setup(game,Map.of("baltic-avenue","guest"),3,1500,0);var p=command("unaffordable");send(host,"rollDice",p);var debt=lobby.gameState().pendingObligation();var receipt=host.last("commandResult");
        lobby.disconnect(host);host=join("host");send(host,"rollDice",p);
        assertEquals(debt,lobby.gameState().pendingObligation());assertEquals("guest",host.last("gameState").getAsJsonObject("pendingObligation").get("creditorUserId").getAsString());
        assertEquals(receipt.get("lastRent"),host.last("commandResult").get("lastRent"));assertEquals(3,lobby.gameState().players().get(0).balance());assertEquals(1500,lobby.gameState().players().get(1).balance());assertEquals(1,draws.get());
        send(host,"endTurn",command("blocked"));assertEquals("INVALID_TURN_PHASE",host.last("lobbyError").get("code").getAsString());
    }
    @Test public void clientRentCountsDiceAndCreditorFieldsAreRejectedAndOfflineOwnerStillReceivesRent(){
        for(String field:List.of("rent","amount","ownedCount","diceTotal","creditorUserId")){
            var p=command("forged-"+field);p.put(field,999);send(host,"rollDice",p);assertEquals("INVALID_MESSAGE",host.last("lobbyError").get("code").getAsString());
        }
        assertEquals(0,draws.get());lobby.disconnect(guest);send(host,"rollDice",command("offline-owner"));assertEquals(1504,lobby.gameState().players().get(1).balance());assertEquals(1,draws.get());
    }
}
