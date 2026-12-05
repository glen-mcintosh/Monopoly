package io.github.glenmcintosh.monopoly;

import com.google.gson.Gson;
import io.github.glenmcintosh.monopoly.game.*;
import org.junit.*;
import static org.junit.Assert.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class DiceCommandTest {
    private final AtomicInteger calls = new AtomicInteger();
    private final GameSession game = FoundationSessions.create(() -> { calls.incrementAndGet(); return new DiceSource.Roll(4, 6); });
    private final LobbyService lobby = new LobbyService(0, false, game);
    private LobbyServiceTest.Client host, guest;
    private void send(LobbyServiceTest.Client c, String type, Object payload) {
        if (Set.of("rollDice", "endTurn").contains(type) && payload instanceof Map<?, ?> map)
            payload = CommandFixtures.fresh(map, lobby.gameState());
        lobby.handle(c, new Gson().toJson(Map.of("type", type, "payload", payload)));
    }
    private LobbyServiceTest.Client join(String id) {
        LobbyServiceTest.Client c = new LobbyServiceTest.Client(); lobby.connect(c); send(c, "joinLobby", Map.of("userId", id)); return c;
    }
    @Before public void start() { host = join("host"); guest = join("guest"); send(host, "startGame", Map.of("userId", "host")); }
    @After public void cleanup() { lobby.close(); }
    private Map<String, Object> command(String id) { return Map.of("userId", id, "gameId", lobby.gameState().gameId(), "turnNumber", lobby.gameState().turnNumber()); }
    private void reject(LobbyServiceTest.Client c, Object payload, String code) {
        GameSession.Snapshot before = lobby.gameState(); int consumed = calls.get(); send(c, "rollDice", payload);
        assertEquals(code, c.last("lobbyError").get("code").getAsString()); assertEquals("rollDice", c.last("lobbyError").get("requestType").getAsString());
        assertEquals(before, lobby.gameState()); assertEquals(consumed, calls.get());
    }
    @Test public void broadcastsDiceAndMovementTogetherAndRejectsARepeatedRoll() {
        Map<String, Object> payload = command("host"); send(host, "rollDice", payload);
        assertEquals(1, calls.get()); assertEquals(10, lobby.gameState().players().get(0).position());
        assertEquals(host.last("gameState"), guest.last("gameState"));
        assertEquals(4, host.last("gameState").getAsJsonObject("lastRoll").get("die1").getAsInt());
        reject(host, payload, "INVALID_TURN_PHASE");
    }
    @Test public void checksBoundIdentityActivePlayerAndTurnBeforeDrawing() {
        reject(guest, command("host"), "IDENTITY_MISMATCH"); reject(guest, command("guest"), "NOT_YOUR_TURN");
        LobbyServiceTest.Client observer = new LobbyServiceTest.Client(); lobby.connect(observer); reject(observer, command("host"), "NOT_JOINED");
        reject(host, Map.of("userId", "host", "gameId", "other", "turnNumber", 1), "WRONG_GAME");
        reject(host, Map.of("userId", "host", "gameId", lobby.gameState().gameId(), "turnNumber", 2), "STALE_TURN");
    }
    @Test public void rejectsClientSuppliedDicePositionsAndMalformedTurnNumbers() {
        for (String field : List.of("die1", "die2", "dice", "total", "origin", "position", "destination", "passedGo", "balance")) {
            Map<String, Object> payload = new HashMap<>(command("host")); payload.put(field, 6); reject(host, payload, "INVALID_MESSAGE");
        }
        for (Object turn : List.of(0, -1, 1.5, "1", true, new java.math.BigInteger("99999999999999999999")))
            reject(host, Map.of("userId", "host", "gameId", lobby.gameState().gameId(), "turnNumber", turn), "INVALID_MESSAGE");
        reject(host, Map.of("userId", "host"), "INVALID_MESSAGE");
    }
    @Test public void sharedTabsCannotConsumeTwoRollsConcurrently() throws Exception {
        LobbyServiceTest.Client tab = join("host"); Map<String, Object> payload = command("host");
        ExecutorService pool = Executors.newFixedThreadPool(2); CountDownLatch gate = new CountDownLatch(1);
        try {
            Future<?> a = pool.submit(() -> { gate.await(); send(host, "rollDice", payload); return null; });
            Future<?> b = pool.submit(() -> { gate.await(); send(tab, "rollDice", payload); return null; });
            gate.countDown(); a.get(3, TimeUnit.SECONDS); b.get(3, TimeUnit.SECONDS);
            assertEquals(1, calls.get()); assertEquals(10, lobby.gameState().players().get(0).position());
            long errors = List.of(host, tab).stream().flatMap(c -> c.messages.stream()).filter(m -> m.get("type").getAsString().equals("lobbyError")).count();
            assertEquals(1, errors); assertEquals(host.last("gameState"), tab.last("gameState"));
        } finally { pool.shutdownNow(); }
    }
    @Test public void reconnectRestoresTheAcceptedRollWithoutApplyingItAgain() {
        send(host, "rollDice", command("host")); GameSession.RollResult rolled = lobby.gameState().lastRoll();
        lobby.disconnect(host); LobbyServiceTest.Client returned = join("host");
        assertEquals(rolled, lobby.gameState().lastRoll()); assertEquals(10, lobby.gameState().players().get(0).position());
        reject(returned, command("host"), "INVALID_TURN_PHASE"); assertEquals(1, calls.get());
    }
}
