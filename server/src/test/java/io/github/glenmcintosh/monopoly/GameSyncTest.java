package io.github.glenmcintosh.monopoly;

import com.google.gson.*;
import io.github.glenmcintosh.monopoly.game.*;
import org.junit.*;
import static org.junit.Assert.*;
import java.util.*;

public class GameSyncTest {
    private final GameSession game = FoundationSessions.create(() -> new DiceSource.Roll(2, 5));
    private final LobbyService lobby = new LobbyService(10000, true, game);
    private LobbyServiceTest.Client host, guest;
    private void send(LobbyServiceTest.Client client, String type, Object payload) { lobby.handle(client, new Gson().toJson(Map.of("type", type, "payload", payload))); }
    private LobbyServiceTest.Client join(String id) { LobbyServiceTest.Client c = new LobbyServiceTest.Client(); lobby.connect(c); send(c, "joinLobby", Map.of("userId", id)); return c; }
    private void sync(LobbyServiceTest.Client c, String user, String request) { send(c, "syncGame", Map.of("userId", user, "requestId", request)); }
    private Map<String, Object> cursor(JsonObject snapshot) {
        Map<String, Object> payload = new LinkedHashMap<>(); payload.put("userId", "host"); payload.put("requestId", "resync");
        payload.put("knownServerInstanceId", snapshot.get("serverInstanceId").getAsString());
        payload.put("knownGameId", snapshot.get("gameId").isJsonNull() ? null : snapshot.get("gameId").getAsString());
        payload.put("knownRevision", snapshot.get("revision").getAsLong()); payload.put("knownStateVersion", snapshot.get("stateVersion").getAsLong()); return payload;
    }
    @Before public void prepare() { host = join("host"); guest = join("guest"); }
    @After public void cleanup() { lobby.close(); }
    private void start() { send(host, "startGame", Map.of("userId", "host")); }
    @Test public void syncIsAReadOnlyCorrelatedFullSnapshotAndDoesNotCreateAnotherRevision() {
        start(); GameSession.Snapshot before = lobby.gameState(); JsonObject published = host.last("gameState"); sync(host, "host", "request-one");
        JsonObject reply = host.last("gameSync"); assertEquals("request-one", reply.get("requestId").getAsString()); assertEquals("host", reply.get("userId").getAsString());
        assertEquals("CURRENT", reply.get("reason").getAsString()); assertEquals(published, reply.get("snapshot")); assertEquals(before, lobby.gameState());
        sync(host, "host", "request-one"); assertEquals(reply, host.last("gameSync"));
    }
    @Test public void boundIdentityIsCheckedBeforeReturningARequestedSnapshot() {
        LobbyServiceTest.Client observer = new LobbyServiceTest.Client(); lobby.connect(observer);
        sync(observer, "host", "one"); assertEquals("NOT_JOINED", observer.last("lobbyError").get("code").getAsString());
        sync(guest, "host", "two"); assertEquals("IDENTITY_MISMATCH", guest.last("lobbyError").get("code").getAsString()); assertEquals("two", guest.last("lobbyError").get("requestId").getAsString());
    }
    @Test public void profileAndConnectivityAreCapturedWithTheSameGameSnapshot() {
        start(); send(guest, "updateProfile", Map.of("userId", "guest", "displayName", "New name")); lobby.disconnect(guest);
        sync(host, "host", "read"); JsonObject snapshot = host.last("gameSync").getAsJsonObject("snapshot");
        JsonObject player = snapshot.getAsJsonArray("players").get(1).getAsJsonObject(), profile = snapshot.getAsJsonArray("lobbyPlayers").get(1).getAsJsonObject();
        assertEquals(player.get("displayName"), profile.get("displayName")); assertEquals(player.get("color"), profile.get("color")); assertFalse(player.get("connected").getAsBoolean()); assertFalse(profile.get("connected").getAsBoolean());
    }
    @Test public void waitingLobbyPublishesDisconnectReadinessBeforeSeatExpiry() {
        long version = host.last("gameState").get("stateVersion").getAsLong(); lobby.disconnect(guest);
        JsonObject next = host.last("gameState"); assertTrue(next.get("stateVersion").getAsLong() > version);
        assertEquals(2, next.getAsJsonArray("lobbyPlayers").size()); assertFalse(next.getAsJsonArray("lobbyPlayers").get(1).getAsJsonObject().get("connected").getAsBoolean());
    }
    @Test public void resetAndNewGameAreExplicitlyDistinguishedFromOldGameRevisions() {
        start(); JsonObject original = host.last("gameState"); send(host, "clearLobby", Map.of()); send(host, "joinLobby", Map.of("userId", "host")); send(guest, "joinLobby", Map.of("userId", "guest"));
        send(host, "syncGame", cursor(original)); JsonObject reset = host.last("gameSync"); assertEquals("GAME_RESET", reset.get("reason").getAsString());
        assertEquals(0, reset.getAsJsonObject("snapshot").get("revision").getAsLong()); start(); send(host, "syncGame", cursor(original));
        JsonObject changed = host.last("gameSync"); assertEquals("GAME_CHANGED", changed.get("reason").getAsString()); assertNotEquals(original.get("gameId"), changed.getAsJsonObject("snapshot").get("gameId"));
        assertTrue(changed.getAsJsonObject("snapshot").get("stateVersion").getAsLong() > original.get("stateVersion").getAsLong());
    }
    @Test public void cursorHintsNeverOverrideServerStateAndAheadCursorsAreReported() {
        start(); Map<String, Object> request = cursor(host.last("gameState")); request.put("knownStateVersion", Long.MAX_VALUE);
        send(host, "syncGame", request); assertEquals("CURSOR_AHEAD", host.last("gameSync").get("reason").getAsString());
        request.put("knownServerInstanceId", "an-old-process"); send(host, "syncGame", request);
        assertEquals("SERVER_RESTART", host.last("gameSync").get("reason").getAsString()); assertEquals(game.snapshot(null).gameId(), host.last("gameSync").getAsJsonObject("snapshot").get("gameId").getAsString());
    }
    @Test public void malformedResyncRequestsPreserveTheGameAndReturnCorrelatedErrors() {
        start(); GameSession.Snapshot before = lobby.gameState();
        for (Object value : List.of(-1, 1.5, "1", true)) {
            Map<String, Object> bad = new LinkedHashMap<>(Map.of("userId", "host", "requestId", "bad", "knownStateVersion", value));
            send(host, "syncGame", bad); assertEquals("INVALID_MESSAGE", host.last("lobbyError").get("code").getAsString()); assertEquals("bad", host.last("lobbyError").get("requestId").getAsString()); assertEquals(before, lobby.gameState());
        }
    }
    @Test public void syncDoesNotConsumeOrOverwriteCompletedTurnReceipts() {
        start(); Map<String, Object> roll = Map.of("userId", "host", "requestId", "shared", "gameId", game.snapshot(null).gameId(), "turnNumber", 1, "expectedRevision", game.snapshot(null).revision());
        send(host, "rollDice", roll); JsonObject result = host.last("commandResult"); sync(host, "host", "shared"); send(host, "rollDice", roll);
        assertEquals(result.get("appliedRevision"), host.last("commandResult").get("appliedRevision")); assertTrue(host.last("commandResult").get("replayed").getAsBoolean());
        assertEquals(7, lobby.gameState().players().get(0).position());
    }
    @Test public void restartingTheServiceExplicitlyReportsLossOfTheOldInMemoryGame() {
        start(); JsonObject old = host.last("gameState");
        try (LobbyService restarted = new LobbyService(1000, false)) {
            LobbyServiceTest.Client newClient = new LobbyServiceTest.Client(); restarted.connect(newClient);
            restarted.handle(newClient, "{\"type\":\"joinLobby\",\"payload\":{\"userId\":\"host\"}}");
            restarted.handle(newClient, new Gson().toJson(Map.of("type", "syncGame", "payload", cursor(old))));
            JsonObject response = newClient.last("gameSync"); assertEquals("SERVER_RESTART", response.get("reason").getAsString());
            assertTrue(response.getAsJsonObject("snapshot").get("gameId").isJsonNull());
            assertNotEquals(old.get("serverInstanceId"), response.getAsJsonObject("snapshot").get("serverInstanceId"));
        }
    }

}
