package io.github.glenmcintosh.monopoly;

import com.google.gson.Gson;
import io.github.glenmcintosh.monopoly.game.*;
import org.junit.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.Assert.*;

public class JailCommandTest {
    private final AtomicInteger draws=new AtomicInteger();
    private final GameSession game=new GameSession(()->{draws.incrementAndGet();return new DiceSource.Roll(1,1);});
    private final LobbyService lobby=new LobbyService(0,false,game);
    private LobbyServiceTest.Client host,guest;
    private void send(LobbyServiceTest.Client c,String type,Object p){lobby.handle(c,new Gson().toJson(Map.of("type",type,"payload",p)));}
    private LobbyServiceTest.Client join(String id){var c=new LobbyServiceTest.Client();lobby.connect(c);send(c,"joinLobby",Map.of("userId",id));return c;}
    private Map<String,Object> command(String user,String id){var s=lobby.gameState();return new HashMap<>(Map.of("userId",user,"gameId",s.gameId(),"turnNumber",s.turnNumber(),"expectedRevision",s.revision(),"requestId",id));}
    @Before public void start(){host=join("host");guest=join("guest");send(host,"startGame",Map.of("userId","host"));RentFixtures.setup(game,Map.of(),1500,1500,28);}
    @After public void close(){lobby.close();}
    private void nextHostTurn(){send(host,"endTurn",command("host","host-end"));send(guest,"rollDice",command("guest","guest-roll"));send(guest,"endTurn",command("guest","guest-end"));}
    @Test public void jailAndReleaseReplayAcrossSharedTabsAndRefreshWithoutExtraFeeOrDice(){
        var shared=join("host");var roll=command("host","jail-roll");send(host,"rollDice",roll);send(shared,"rollDice",roll);
        assertEquals(1,draws.get());assertEquals(10,lobby.gameState().players().get(0).position());assertTrue(lobby.gameState().players().get(0).isInJail());
        assertEquals("SENT_TO_JAIL",shared.last("commandResult").getAsJsonObject("lastJail").get("kind").getAsString());nextHostTurn();
        assertEquals(1450,lobby.gameState().players().get(0).balance());assertFalse(lobby.gameState().players().get(0).isInJail());assertEquals(2,draws.get());assertEquals(3,lobby.gameState().turnNumber());
        var receipt=guest.last("commandResult");assertEquals(50,receipt.getAsJsonObject("lastJail").get("feePaid").getAsInt());
        lobby.disconnect(host);lobby.disconnect(shared);host=join("host");assertEquals(1450,host.last("gameState").getAsJsonArray("players").get(0).getAsJsonObject().get("balance").getAsInt());
        var stale=command("guest","guest-end");stale.put("turnNumber",2);stale.put("expectedRevision",receipt.get("appliedRevision").getAsLong()-1);send(guest,"endTurn",stale);
        assertTrue(guest.last("commandResult").get("replayed").getAsBoolean());assertEquals(1450,lobby.gameState().players().get(0).balance());assertEquals(2,draws.get());
        send(host,"rollDice",command("host","normal-roll"));assertEquals(10,lobby.gameState().lastRoll().origin());assertEquals(12,lobby.gameState().players().get(0).position());
    }
    @Test public void insufficientReleaseDebtRestoresAcrossReconnectAndBlocksRollAndEndTurn(){
        RentFixtures.setup(game,Map.of(),49,1500,28);send(host,"rollDice",command("host","jail"));nextHostTurn();var due=lobby.gameState().pendingObligation();
        assertEquals("JAIL_RELEASE",due.reason());assertEquals(50,due.amount());lobby.disconnect(host);host=join("host");assertEquals(due,lobby.gameState().pendingObligation());
        assertEquals(49,lobby.gameState().players().get(0).balance());assertTrue(lobby.gameState().players().get(0).isInJail());assertEquals(2,draws.get());
        send(host,"rollDice",command("host","blocked-roll"));assertEquals("INVALID_TURN_PHASE",host.last("lobbyError").get("code").getAsString());
        send(host,"endTurn",command("host","blocked-end"));assertEquals("INVALID_TURN_PHASE",host.last("lobbyError").get("code").getAsString());assertEquals(2,draws.get());
    }
    @Test public void wrongPlayerAndClientReleaseFlagsCannotChangeJailOrCash(){
        send(host,"rollDice",command("host","jail"));var before=lobby.gameState();
        send(guest,"endTurn",command("guest","wrong-turn"));assertEquals("NOT_YOUR_TURN",guest.last("lobbyError").get("code").getAsString());
        for(String field:List.of("releaseFee","feePaid","isInJail","position")){var p=command("host","forged-"+field);p.put(field,0);send(host,"endTurn",p);assertEquals("INVALID_MESSAGE",host.last("lobbyError").get("code").getAsString());}
        assertEquals(before,lobby.gameState());assertEquals(1,draws.get());
    }
}
