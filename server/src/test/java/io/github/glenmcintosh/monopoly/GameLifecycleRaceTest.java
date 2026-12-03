package io.github.glenmcintosh.monopoly;

import com.google.gson.*;
import org.junit.*;
import static org.junit.Assert.*;
import java.util.*;
import java.util.concurrent.*;

public class GameLifecycleRaceTest {
    private GameTestServer server;
    private GameTestServer.Peer host, guest;
    @Before public void prepare() throws Exception {
        server = new GameTestServer(GameTestServer.ScriptedDice.repeat(3, 4, 8), true);
        List<GameTestServer.Peer> players = server.joinPlayers(2); host = players.get(0); guest = players.get(1);
    }
    @After public void cleanup() throws Exception { if (server != null) server.close(); }
    private GameTestServer.Peer tab() throws Exception { GameTestServer.Peer tab = server.connect(host.identity); tab.join(); return tab; }
    @FunctionalInterface private interface Send { void run() throws Exception; }
    private void race(Send first, Send second) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2); CountDownLatch gate = new CountDownLatch(1);
        try {
            Future<?> a = pool.submit(() -> { gate.await(); first.run(); return null; });
            Future<?> b = pool.submit(() -> { gate.await(); second.run(); return null; });
            gate.countDown(); a.get(10, TimeUnit.SECONDS); b.get(10, TimeUnit.SECONDS);
        } finally { pool.shutdownNow(); }
    }
    private JsonObject outcome(GameTestServer.Peer peer, String request) throws Exception {
        return peer.message(message -> Set.of("commandResult", "lobbyError").contains(message.get("type").getAsString())
            && new JsonPrimitive(request).equals(message.getAsJsonObject("payload").get("requestId")));
    }
    @Test public void simultaneousStartsFromSharedHostTabsCreateOnlyOneGame() throws Exception {
        GameTestServer.Peer tab = tab(); Map<String, Object> request = Map.of("userId", host.identity.userId());
        race(() -> host.send("startGame", request), () -> tab.send("startGame", request));
        JsonObject state = server.converged(List.of(host, tab, guest));
        long errors = java.util.stream.Stream.concat(host.buffered("lobbyError").stream(), tab.buffered("lobbyError").stream())
            .filter(message -> message.getAsJsonObject("payload").get("code").getAsString().equals("GAME_ALREADY_STARTED")).count();
        assertEquals(1, errors); assertEquals(2, state.getAsJsonArray("players").size()); assertEquals(1, state.get("revision").getAsLong());
        assertEquals(1, state.get("turnNumber").getAsLong()); assertEquals(0, server.dice.draws());
    }
    @Test public void duplicateAndConflictingRollRacesConsumeExactlyOnePairPerAcceptedAction() throws Exception {
        GameTestServer.Peer tab = tab(); host.start(); List<GameTestServer.Peer> all = List.of(host, tab, guest);
        JsonObject initial = server.converged(all); String sharedId = server.requestId(); Map<String, Object> shared = host.command(initial, sharedId);
        race(() -> host.send("rollDice", shared), () -> tab.send("rollDice", shared));
        JsonObject first = host.receipt(sharedId), duplicate = tab.receipt(sharedId);
        assertNotEquals(first.get("replayed"), duplicate.get("replayed")); assertEquals(first.get("appliedRevision"), duplicate.get("appliedRevision"));
        assertEquals(1, server.dice.draws()); server.converged(all);
        server.grantExtraRollForTest(); JsonObject next = host.sync(); String a = server.requestId(), b = server.requestId();
        Map<String, Object> actionA = host.command(next, a), actionB = tab.command(next, b);
        race(() -> host.send("rollDice", actionA), () -> tab.send("rollDice", actionB));
        List<JsonObject> outcomes = List.of(outcome(host, a), outcome(tab, b));
        assertEquals(1, outcomes.stream().filter(v -> v.get("type").getAsString().equals("commandResult")).count());
        JsonObject rejection = outcomes.stream().filter(v -> v.get("type").getAsString().equals("lobbyError")).findFirst().orElseThrow();
        assertEquals("STALE_STATE", rejection.getAsJsonObject("payload").get("code").getAsString()); assertEquals(2, server.dice.draws());
        JsonObject beforeReplay = server.converged(all); host.send("rollDice", shared);
        JsonObject replay = host.receipt(sharedId); assertTrue(replay.get("replayed").getAsBoolean()); assertEquals(first.get("lastRoll"), replay.get("lastRoll"));
        assertEquals(beforeReplay, server.converged(all)); assertEquals(14, beforeReplay.getAsJsonArray("players").get(0).getAsJsonObject().get("position").getAsInt());
        assertEquals(2, server.dice.draws());
    }
    @Test public void aConcurrentEndTurnRetryCannotEndAStillLaterTurnAfterWraparound() throws Exception {
        GameTestServer.Peer tab = tab(); host.start(); List<GameTestServer.Peer> all = List.of(host, tab, guest);
        host.act("rollDice", server.converged(all)); server.resolveLandingForTest(); JsonObject ready = host.sync();
        String request = server.requestId(); Map<String, Object> command = host.command(ready, request);
        race(() -> host.send("endTurn", command), () -> tab.send("endTurn", command));
        JsonObject first = host.receipt(request), duplicate = tab.receipt(request); assertNotEquals(first.get("replayed"), duplicate.get("replayed"));
        JsonObject second = server.converged(all); assertEquals(guest.identity.userId(), second.get("activePlayerId").getAsString()); assertEquals(2, second.get("turnNumber").getAsLong());
        guest.act("rollDice", second); server.resolveLandingForTest(); guest.act("endTurn", guest.sync());
        JsonObject third = server.converged(all); assertEquals(host.identity.userId(), third.get("activePlayerId").getAsString()); assertEquals(3, third.get("turnNumber").getAsLong());
        host.send("endTurn", command); JsonObject replay = host.receipt(request); assertTrue(replay.get("replayed").getAsBoolean()); assertEquals(first.get("appliedRevision"), replay.get("appliedRevision"));
        assertEquals(third, server.converged(all)); assertEquals(2, server.dice.draws());
    }
    @Test public void anUnobservedRollReplyCanBeRecoveredAfterThePlayerClosesTheirConnection() throws Exception {
        host.start(); JsonObject initial = server.converged(List.of(host, guest)); String request = server.requestId(); Map<String, Object> command = host.command(initial, request);
        host.send("rollDice", command); host.closeSocket(); // Deliberately do not read the success receipt.
        JsonObject offline = guest.snapshot(state -> !state.getAsJsonArray("players").get(0).getAsJsonObject().get("connected").getAsBoolean());
        assertFalse(offline.get("lastRoll").isJsonNull());
        GameTestServer.Peer returned = server.connect(host.identity); returned.identify(); returned.send("rollDice", command);
        JsonObject receipt = returned.receipt(request); assertTrue(receipt.get("replayed").getAsBoolean()); assertEquals(7, receipt.getAsJsonObject("lastRoll").get("destination").getAsInt());
        JsonObject restored = server.converged(List.of(returned, guest)); assertEquals(initial.get("gameId"), restored.get("gameId"));
        assertEquals(7, restored.getAsJsonArray("players").get(0).getAsJsonObject().get("position").getAsInt()); assertEquals(1, server.dice.draws());
    }
}
