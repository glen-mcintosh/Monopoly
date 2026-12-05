package io.github.glenmcintosh.monopoly;

import com.google.gson.*;
import io.github.glenmcintosh.monopoly.game.*;
import org.junit.*;
import static org.junit.Assert.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class CommandValidationTest {
    private final AtomicInteger draws = new AtomicInteger();
    private final AtomicBoolean unavailable = new AtomicBoolean();
    private final GameSession game = FoundationSessions.create(() -> {
        draws.incrementAndGet(); if (unavailable.get()) throw new IllegalStateException(); return new DiceSource.Roll(1, 2);
    });
    private final LobbyService lobby = new LobbyService(0, true, game);
    private LobbyServiceTest.Client host, guest;
    private void send(LobbyServiceTest.Client c, String type, Object payload) { lobby.handle(c, new Gson().toJson(Map.of("type", type, "payload", payload))); }
    private LobbyServiceTest.Client join(String id) {
        LobbyServiceTest.Client c = new LobbyServiceTest.Client(); lobby.connect(c); send(c, "joinLobby", Map.of("userId", id)); return c;
    }
    @Before public void start() { host = join("host"); guest = join("guest"); send(host, "startGame", Map.of("userId", "host")); }
    @After public void cleanup() { lobby.close(); }
    private Map<String, Object> command(String user, String request) {
        return new LinkedHashMap<>(Map.of("userId", user, "requestId", request, "gameId", lobby.gameState().gameId(),
            "turnNumber", lobby.gameState().turnNumber(), "expectedRevision", lobby.gameState().revision()));
    }
    private void reject(LobbyServiceTest.Client c, String type, Object payload, String code) {
        GameSession.Snapshot before = lobby.gameState(); int consumed = draws.get(); send(c, type, payload);
        assertEquals(code, c.last("lobbyError").get("code").getAsString()); assertEquals(before, lobby.gameState()); assertEquals(consumed, draws.get());
    }
    private void resolve() { GameSession.Snapshot s = lobby.gameState(); game.resolveSpace(s.gameId(), s.turnNumber(), s.activePlayerId(), GameSession.SpaceResolution.RESOLVED); }
    @Test public void exactRetryReplaysTheOriginalReceiptAndDoesNotConsumeAnotherRoll() {
        Map<String, Object> payload = command("host", "one"); send(host, "rollDice", payload);
        JsonObject receipt = host.last("commandResult"); assertEquals("ACCEPTED", receipt.get("status").getAsString());
        assertEquals("one", receipt.get("requestId").getAsString()); assertFalse(receipt.get("replayed").getAsBoolean());
        GameSession.Snapshot after = lobby.gameState(); send(host, "rollDice", payload);
        assertTrue(host.last("commandResult").get("replayed").getAsBoolean());
        assertEquals(receipt.get("appliedRevision"), host.last("commandResult").get("appliedRevision"));
        assertEquals(receipt.get("lastRoll"), host.last("commandResult").get("lastRoll")); assertEquals(after, lobby.gameState()); assertEquals(1, draws.get());
    }
    @Test public void retriesAfterReconnectUseTheSameReceiptButReceiveTheCurrentSnapshot() {
        Map<String, Object> payload = command("host", "one"); send(host, "rollDice", payload);
        long applied = host.last("commandResult").get("appliedRevision").getAsLong(); lobby.disconnect(host);
        LobbyServiceTest.Client returned = join("host"); GameSession.Snapshot before = lobby.gameState(); send(returned, "rollDice", payload);
        assertTrue(returned.last("commandResult").get("replayed").getAsBoolean()); assertEquals(applied, returned.last("commandResult").get("appliedRevision").getAsLong());
        assertTrue(returned.last("gameState").get("revision").getAsLong() > applied); assertEquals(before, lobby.gameState()); assertEquals(1, draws.get());
    }
    @Test public void replayCannotRepeatAnOldRollAfterAnExtraRollWasGranted() {
        Map<String, Object> first = command("host", "one"); send(host, "rollDice", first); JsonObject original = host.last("commandResult").deepCopy();
        game.resolveSpace(lobby.gameState().gameId(), 1, "host", GameSession.SpaceResolution.EXTRA_ROLL);
        Map<String, Object> next = command("host", "two"); send(host, "rollDice", next);
        GameSession.Snapshot before = lobby.gameState(); send(host, "rollDice", first);
        assertEquals(original.get("lastRoll"), host.last("commandResult").get("lastRoll")); assertEquals(before, lobby.gameState()); assertEquals(2, draws.get());
    }
    @Test public void changedPayloadOrCommandTypeCannotReuseAnAcceptedRequestId() {
        Map<String, Object> first = command("host", "one"); send(host, "rollDice", first);
        reject(host, "endTurn", command("host", "one"), "REQUEST_ID_REUSED");
        Map<String, Object> changed = new LinkedHashMap<>(first); changed.put("turnNumber", 2);
        reject(host, "rollDice", changed, "REQUEST_ID_REUSED");
        send(host, "rollDice", first); assertTrue(host.last("commandResult").get("replayed").getAsBoolean()); assertEquals(1, draws.get());
    }
    @Test public void idsAreIndependentForDifferentPlayersAndSpoofingCannotReadAnotherReceipt() {
        Map<String, Object> first = command("host", "shared"); send(host, "rollDice", first);
        reject(guest, "rollDice", first, "IDENTITY_MISMATCH"); resolve(); send(host, "endTurn", command("host", "end"));
        send(guest, "rollDice", command("guest", "shared")); assertEquals("guest", guest.last("commandResult").get("userId").getAsString()); assertEquals(2, draws.get());
    }
    @Test public void errorsAreCorrelatedAndExactRetriesReplayTheSameRejection() {
        Map<String, Object> early = command("host", "early"); reject(host, "endTurn", early, "INVALID_TURN_PHASE");
        assertEquals("early", host.last("lobbyError").get("requestId").getAsString());
        send(host, "rollDice", command("host", "roll")); resolve(); reject(host, "endTurn", early, "INVALID_TURN_PHASE");
        assertTrue(host.last("lobbyError").get("replayed").getAsBoolean()); send(host, "endTurn", command("host", "fresh-end"));
        assertEquals("guest", lobby.gameState().activePlayerId());
    }
    @Test public void staleRevisionsDoNotConsumeDiceAndANewCurrentCommandCanSucceed() {
        Map<String, Object> old = command("host", "old");
        send(guest, "updateProfile", Map.of("userId", "guest", "displayName", "Renamed"));
        reject(host, "rollDice", old, "STALE_STATE"); assertEquals(lobby.gameState().revision(), host.last("lobbyError").get("currentRevision").getAsLong());
        reject(host, "rollDice", command("host", "old"), "REQUEST_ID_REUSED"); send(host, "rollDice", command("host", "fresh")); assertEquals(1, draws.get());
    }
    @Test public void evictedReceiptStillCannotApplyTheOriginalRevisionAgain() {
        Map<String, Object> first = command("host", "first"); send(host, "rollDice", first);
        for (int i = 0; i < CommandJournal.CAPACITY; i++) send(guest, "rollDice", command("guest", "rejected-" + i));
        reject(host, "rollDice", first, "STALE_STATE"); assertFalse(host.last("lobbyError").get("replayed").getAsBoolean()); assertEquals(1, draws.get());
    }
    @Test public void resetClearsReceiptsAndOldGameCommandsCannotAffectANewGame() {
        Map<String, Object> first = command("host", "same"); send(host, "rollDice", first);
        send(host, "clearLobby", Map.of()); send(host, "joinLobby", Map.of("userId", "host")); send(guest, "joinLobby", Map.of("userId", "guest")); send(host, "startGame", Map.of("userId", "host"));
        reject(host, "rollDice", first, "WRONG_GAME"); send(host, "rollDice", command("host", "same")); assertEquals(2, draws.get()); assertFalse(host.last("commandResult").get("replayed").getAsBoolean());
    }
    @Test public void unavailableDiceAreNotRetriedUnderTheSameCompletedRequestId() {
        unavailable.set(true); Map<String, Object> first = command("host", "one");
        GameSession.Snapshot before = lobby.gameState(); send(host, "rollDice", first);
        assertEquals("DICE_UNAVAILABLE", host.last("lobbyError").get("code").getAsString()); assertEquals(before, lobby.gameState());
        unavailable.set(false); reject(host, "rollDice", first, "DICE_UNAVAILABLE"); assertEquals(1, draws.get());
        send(host, "rollDice", command("host", "fresh")); assertEquals(2, draws.get());
    }
    @Test public void missingMalformedAndExtraFieldsAreRejectedWithoutApplyingAnything() {
        for (String field : List.of("requestId", "expectedRevision", "gameId", "turnNumber", "userId")) {
            Map<String, Object> invalid = command("host", "valid"); invalid.remove(field); reject(host, "rollDice", invalid, "INVALID_MESSAGE");
        }
        for (Object id : List.of("", "bad id", "x".repeat(65), 4, true)) {
            Map<String, Object> invalid = command("host", "valid"); invalid.put("requestId", id); reject(host, "rollDice", invalid, "INVALID_MESSAGE");
        }
        for (Object revision : List.of(0, -1, 1.5, "1", true, new java.math.BigInteger("99999999999999999999"))) {
            Map<String, Object> invalid = command("host", "valid"); invalid.put("expectedRevision", revision); reject(host, "endTurn", invalid, "INVALID_MESSAGE");
        }
        Map<String, Object> invalid = command("host", "valid"); invalid.put("position", 39); reject(host, "endTurn", invalid, "INVALID_MESSAGE");
        send(host, "rollDice", command("host", "valid")); assertEquals(1, draws.get());
    }
    @Test public void concurrentIdenticalRequestsReturnTwoReceiptsButOnlyOneApplication() throws Exception {
        LobbyServiceTest.Client tab = join("host"); Map<String, Object> payload = command("host", "one");
        ExecutorService pool = Executors.newFixedThreadPool(2); CountDownLatch gate = new CountDownLatch(1);
        try {
            Future<?> a = pool.submit(() -> { gate.await(); send(host, "rollDice", payload); return null; });
            Future<?> b = pool.submit(() -> { gate.await(); send(tab, "rollDice", payload); return null; });
            gate.countDown(); a.get(3, TimeUnit.SECONDS); b.get(3, TimeUnit.SECONDS);
            assertEquals(1, draws.get()); assertNotEquals(host.last("commandResult").get("replayed"), tab.last("commandResult").get("replayed"));
            assertEquals(host.last("commandResult").get("appliedRevision"), tab.last("commandResult").get("appliedRevision"));
        } finally { pool.shutdownNow(); }
    }
    @Test public void acceptedEndTurnCanBeRetriedAfterTheNextPlayerBecomesActive() {
        send(host, "rollDice", command("host", "roll")); resolve(); Map<String, Object> end = command("host", "end"); send(host, "endTurn", end);
        GameSession.Snapshot after = lobby.gameState(); send(host, "endTurn", end); assertEquals(after, lobby.gameState());
        assertTrue(host.last("commandResult").get("replayed").getAsBoolean()); assertEquals(2, lobby.gameState().turnNumber());
    }
    @Test public void aLostSuccessReplyIsRememberedBeforeTheSocketIsDisconnected() {
        AtomicBoolean fail = new AtomicBoolean(true);
        LobbyServiceTest.Client flaky = new LobbyServiceTest.Client() {
            @Override public void send(String text) throws java.io.IOException {
                if (JsonParser.parseString(text).getAsJsonObject().get("type").getAsString().equals("commandResult") && fail.getAndSet(false))
                    throw new java.io.IOException("Lost reply");
                super.send(text);
            }
        };
        lobby.connect(flaky); send(flaky, "identifyPlayer", Map.of("userId", "host"));
        Map<String, Object> payload = command("host", "lost-reply"); send(flaky, "rollDice", payload);
        send(host, "rollDice", payload); assertTrue(host.last("commandResult").get("replayed").getAsBoolean()); assertEquals(1, draws.get());
    }
    @Test public void differentConcurrentActionsUsingOneRevisionHaveExactlyOneWinner() throws Exception {
        LobbyServiceTest.Client tab = join("host"); Map<String, Object> first = command("host", "one"), second = command("host", "two");
        ExecutorService pool = Executors.newFixedThreadPool(2); CountDownLatch gate = new CountDownLatch(1);
        try {
            Future<?> a = pool.submit(() -> { gate.await(); send(host, "rollDice", first); return null; });
            Future<?> b = pool.submit(() -> { gate.await(); send(tab, "rollDice", second); return null; });
            gate.countDown(); a.get(3, TimeUnit.SECONDS); b.get(3, TimeUnit.SECONDS); assertEquals(1, draws.get());
            List<JsonObject> errors = List.of(host, tab).stream().flatMap(c -> c.messages.stream()).filter(m -> m.get("type").getAsString().equals("lobbyError")).toList();
            assertEquals(1, errors.size()); assertEquals("STALE_STATE", errors.get(0).getAsJsonObject("payload").get("code").getAsString());
        } finally { pool.shutdownNow(); }
    }

}
