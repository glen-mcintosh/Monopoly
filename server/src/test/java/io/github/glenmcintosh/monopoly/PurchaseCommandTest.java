package io.github.glenmcintosh.monopoly;

import com.google.gson.Gson;
import io.github.glenmcintosh.monopoly.game.*;
import org.junit.*;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.Assert.*;

public class PurchaseCommandTest {
    private final LobbyService lobby=new LobbyService(0,false,new GameSession(()->new DiceSource.Roll(1,2)));
    private LobbyServiceTest.Client host,guest,shared;
    private void send(LobbyServiceTest.Client c,String type,Object p){lobby.handle(c,new Gson().toJson(Map.of("type",type,"payload",p)));}
    private LobbyServiceTest.Client join(String id){var c=new LobbyServiceTest.Client();lobby.connect(c);send(c,"joinLobby",Map.of("userId",id));return c;}
    private Map<String,Object> command(String user,String id){var s=lobby.gameState();return new HashMap<>(Map.of("userId",user,"gameId",s.gameId(),"turnNumber",s.turnNumber(),"expectedRevision",s.revision(),"requestId",id));}
    private Map<String,Object> choice(String id){var p=command("host",id);var d=lobby.gameState().pendingPurchase();p.put("decisionId",d.id());p.put("spaceId",d.spaceId());return p;}
    @Before public void start(){host=join("host");guest=join("guest");shared=join("host");send(host,"startGame",Map.of("userId","host"));send(host,"rollDice",command("host","roll"));}
    @After public void close(){lobby.close();}
    @Test public void sharedIdentityConcurrentDuplicateBuysDebitOnceAndReplayOriginalReceipt() throws Exception {
        var p=choice("buy");var pool=Executors.newFixedThreadPool(2);var latch=new CountDownLatch(1);
        try{var a=pool.submit(()->{try{latch.await();}catch(InterruptedException e){throw new RuntimeException(e);}send(host,"buyProperty",p);});
            var b=pool.submit(()->{try{latch.await();}catch(InterruptedException e){throw new RuntimeException(e);}send(shared,"buyProperty",p);});latch.countDown();a.get();b.get();
        }finally{pool.shutdownNow();}
        assertEquals(1440,lobby.gameState().players().get(0).balance());assertEquals(Map.of("baltic-avenue","host"),lobby.gameState().ownership());
        assertTrue(host.last("commandResult").get("replayed").getAsBoolean()||shared.last("commandResult").get("replayed").getAsBoolean());
        long revision=lobby.gameState().revision();send(shared,"buyProperty",p);assertEquals(revision,lobby.gameState().revision());
        assertEquals("host",shared.last("commandResult").getAsJsonObject("ownership").get("baltic-avenue").getAsString());
        for(String field:List.of("decisionId","spaceId")){var changed=new HashMap<>(p);changed.put(field,"different");send(host,"buyProperty",changed);assertEquals("REQUEST_ID_REUSED",host.last("lobbyError").get("code").getAsString());}
        send(host,"passProperty",p);assertEquals("REQUEST_ID_REUSED",host.last("lobbyError").get("code").getAsString());
    }
    @Test public void refreshRestoresDecisionAndOwnershipAndStaleAlternativeCannotStealIt(){
        var decision=lobby.gameState().pendingPurchase();lobby.disconnect(host);lobby.disconnect(shared);host=join("host");
        assertEquals(decision,lobby.gameState().pendingPurchase());assertEquals(decision.id(),host.last("gameState").getAsJsonObject("pendingPurchase").get("id").getAsString());
        var buy=choice("buy-restored");var pass=choice("stale-pass");send(host,"buyProperty",buy);send(host,"passProperty",pass);
        assertEquals("STALE_STATE",host.last("lobbyError").get("code").getAsString());
        lobby.disconnect(host);host=join("host");assertEquals("host",host.last("gameState").getAsJsonObject("ownership").get("baltic-avenue").getAsString());assertEquals(1440,lobby.gameState().players().get(0).balance());
    }
    @Test public void rejectsClientPricesIdentitySpoofingAndWrongDecisionsWithoutCashChanges(){
        var original=lobby.gameState();var p=choice("price");p.put("price",1);send(host,"buyProperty",p);assertEquals("INVALID_MESSAGE",host.last("lobbyError").get("code").getAsString());
        send(guest,"buyProperty",choice("spoof"));assertEquals("IDENTITY_MISMATCH",guest.last("lobbyError").get("code").getAsString());
        var bad=choice("wrong");bad.put("decisionId","wrong");send(host,"buyProperty",bad);assertEquals("STALE_DECISION",host.last("lobbyError").get("code").getAsString());
        assertEquals(original,lobby.gameState());send(host,"passProperty",choice("pass"));assertNull(lobby.gameState().pendingPurchase());assertEquals(1500,lobby.gameState().players().get(0).balance());assertTrue(lobby.gameState().ownership().isEmpty());
    }
}
