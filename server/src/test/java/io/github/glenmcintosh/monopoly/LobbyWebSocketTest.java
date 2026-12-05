package io.github.glenmcintosh.monopoly;

import io.github.glenmcintosh.monopoly.game.FoundationSessions;

import com.google.gson.*;
import io.github.glenmcintosh.monopoly.game.GameSession;
import io.github.glenmcintosh.monopoly.game.DiceSource;
import org.eclipse.jetty.server.NetworkConnector;
import org.junit.*;
import static org.junit.Assert.*;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Predicate;

/** Real HTTP upgrades and WebSocket traffic; each test binds an available port. */
public class LobbyWebSocketTest {
    private LobbyService lobby;
    private GameSession game;
    private org.eclipse.jetty.server.Server server;
    private URI endpoint;
    private final List<Peer> peers = new ArrayList<>();
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final HttpClient http = HttpClient.newBuilder().executor(executor).connectTimeout(Duration.ofSeconds(3)).build();

    private void start(boolean dev, long grace) throws Exception {
        start(dev, grace, FoundationSessions.create());
    }
    private void start(boolean dev, long grace, GameSession session) throws Exception {
        game = session;
        lobby = new LobbyService(grace, dev, game);
        server = Server.create(0, lobby);
        server.start();
        endpoint = URI.create("ws://localhost:" + ((NetworkConnector) server.getConnectors()[0]).getLocalPort() + "/");
    }
    private Peer peer() throws Exception {
        Peer peer = new Peer(); peers.add(peer);
        peer.socket = http.newWebSocketBuilder().buildAsync(endpoint, peer).get(3, TimeUnit.SECONDS);
        peer.initialStatus = peer.await("lobbyStatus", value -> true);
        peer.initialRoster = peer.await("lobbyUpdate", value -> true);
        return peer;
    }
    @After public void cleanup() throws Exception {
        for (Peer peer : peers) if (peer.socket != null) peer.socket.abort();
        if (server != null) server.stop();
        if (lobby != null) lobby.close();
        executor.shutdownNow();
    }
    private static class Peer implements WebSocket.Listener {
        WebSocket socket;
        JsonElement initialStatus, initialRoster;
        final BlockingQueue<JsonObject> messages = new LinkedBlockingQueue<>();
        final CountDownLatch closed = new CountDownLatch(1);
        final StringBuilder fragments = new StringBuilder();
        public void onOpen(WebSocket socket) { socket.request(Long.MAX_VALUE); }
        public CompletionStage<?> onText(WebSocket socket, CharSequence text, boolean last) {
            fragments.append(text);
            if (last) { messages.add(JsonParser.parseString(fragments.toString()).getAsJsonObject()); fragments.setLength(0); }
            return CompletableFuture.completedFuture(null);
        }
        public CompletionStage<?> onClose(WebSocket socket, int code, String reason) { closed.countDown(); return CompletableFuture.completedFuture(null); }
        void send(String type, String id) { raw(new Gson().toJson(Map.of("type", type, "payload", Map.of("userId", id)))); }
        void raw(String message) { socket.sendText(message, true).join(); }
        JsonElement await(String type, Predicate<JsonElement> matches) throws Exception {
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(4);
            while (System.nanoTime() < deadline) {
                JsonObject message = messages.poll(Math.max(1, deadline - System.nanoTime()), TimeUnit.NANOSECONDS);
                if (message != null && message.get("type").getAsString().equals(type) && matches.test(message.get("payload"))) return message.get("payload");
            }
            throw new AssertionError("Timed out waiting for " + type);
        }
        void profile(String type, String id, String name) {
            raw(new Gson().toJson(Map.of("type", type, "payload", Map.of("userId", id, "displayName", name))));
        }
        JsonArray profiles(int count) throws Exception { return await("lobbyProfiles", value -> value.getAsJsonArray().size() == count).getAsJsonArray(); }
        void roster(int count) throws Exception { await("lobbyUpdate", value -> value.getAsJsonArray().size() == count); }
        void joined(String id) throws Exception { await("lobbyStatus", value -> !value.getAsJsonObject().get("userId").isJsonNull() && value.getAsJsonObject().get("userId").getAsString().equals(id)); }
        void close() throws Exception { socket.sendClose(1000, "refresh").join(); assertTrue(closed.await(3, TimeUnit.SECONDS)); }
    }

    @Test public void initialSnapshotJoinAndBroadcast() throws Exception {
        start(false, 1000);
        Peer a = peer(); Peer observer = peer();
        assertEquals(0, a.initialRoster.getAsJsonArray().size());
        a.send("joinLobby", "player-a"); a.joined("player-a"); a.roster(1); observer.roster(1);
        assertEquals(List.of("player-a"), lobby.players());
    }
    @Test public void refreshReceivesRosterAndReclaimsItsSeat() throws Exception {
        start(false, 2000);
        Peer a = peer(); a.send("joinLobby", "saved"); a.joined("saved"); a.roster(1); a.close();
        Peer refreshed = peer(); assertEquals("saved", refreshed.initialRoster.getAsJsonArray().get(0).getAsString());
        refreshed.send("identifyPlayer", "saved"); refreshed.joined("saved"); refreshed.roster(1);
        refreshed.send("joinLobby", "saved"); refreshed.joined("saved"); refreshed.roster(1);
        assertEquals(List.of("saved"), lobby.players());
    }
    @Test public void fifthPlayerGetsAnErrorWhileDuplicateTabsShareASeat() throws Exception {
        start(false, 1000);
        for (int i = 0; i < 4; i++) { Peer peer = peer(); peer.send("joinLobby", "p" + i); peer.joined("p" + i); }
        Peer fifth = peer(); fifth.send("joinLobby", "p4");
        assertEquals("LOBBY_FULL", fifth.await("lobbyError", value -> true).getAsJsonObject().get("code").getAsString());
        fifth.send("identifyPlayer", "p0"); fifth.joined("p0"); fifth.roster(4);
        assertEquals(List.of("p0", "p1", "p2", "p3"), lobby.players());
    }
    @Test public void abandonedSeatExpiryIsBroadcast() throws Exception {
        start(false, 150);
        Peer observer = peer(); Peer a = peer();
        a.send("joinLobby", "leaving"); a.joined("leaving"); observer.roster(1);
        a.close(); observer.roster(0);
        assertTrue(lobby.players().isEmpty());
    }
    @Test public void malformedMessagesAndDisabledResetReturnErrorsWithoutDroppingTheConnection() throws Exception {
        start(false, 1000);
        Peer a = peer(); a.raw("{");
        assertEquals("INVALID_MESSAGE", a.await("lobbyError", value -> true).getAsJsonObject().get("code").getAsString());
        a.send("unknown", "a");
        assertEquals("UNKNOWN_MESSAGE", a.await("lobbyError", value -> true).getAsJsonObject().get("code").getAsString());
        a.send("clearLobby", "a");
        assertEquals("DEV_TOOLS_DISABLED", a.await("lobbyError", value -> true).getAsJsonObject().get("code").getAsString());
        a.send("joinLobby", "a"); a.joined("a"); a.roster(1);
    }
    @Test public void developmentResetClearsMembershipAndAllowsRejoin() throws Exception {
        start(true, 1000);
        Peer a = peer(); Peer observer = peer();
        assertTrue(a.initialStatus.getAsJsonObject().get("developmentTools").getAsBoolean());
        a.send("joinLobby", "a"); a.joined("a"); a.roster(1); observer.roster(1);
        a.send("clearLobby", "a");
        a.await("lobbyStatus", value -> value.getAsJsonObject().get("userId").isJsonNull());
        a.roster(0); observer.roster(0);
        a.send("joinLobby", "a"); a.joined("a"); a.roster(1);
    }

    @Test public void namesAndCanonicalColorsBroadcastOverRealSockets() throws Exception {
        start(false, 1000);
        Peer a = peer(); Peer observer = peer();
        a.profile("joinLobby", "generated-a", "Alice"); a.joined("generated-a");
        JsonObject first = observer.profiles(1).get(0).getAsJsonObject();
        String color = first.get("color").getAsString();
        assertTrue(LobbyService.COLORS.contains(color));
        a.profile("updateProfile", "generated-a", "Renamed"); a.joined("generated-a");
        JsonObject changed = observer.await("lobbyProfiles", value -> value.getAsJsonArray().get(0).getAsJsonObject().get("displayName").getAsString().equals("Renamed")).getAsJsonArray().get(0).getAsJsonObject();
        assertEquals("generated-a", changed.get("userId").getAsString());
        assertEquals(color, changed.get("color").getAsString());
    }
    @Test public void refreshRestoresTheChosenNameAndAssignedColor() throws Exception {
        start(false, 1000);
        Peer a = peer(); a.profile("joinLobby", "saved", "Alice");
        JsonObject joined = a.await("lobbyStatus", value -> !value.getAsJsonObject().get("userId").isJsonNull()).getAsJsonObject();
        String color = joined.getAsJsonObject("profile").get("color").getAsString();
        a.close();
        Peer refreshed = peer(); refreshed.send("identifyPlayer", "saved");
        JsonObject status = refreshed.await("lobbyStatus", value -> !value.getAsJsonObject().get("userId").isJsonNull()).getAsJsonObject();
        assertEquals("Alice", status.getAsJsonObject("profile").get("displayName").getAsString());
        assertEquals(color, status.getAsJsonObject("profile").get("color").getAsString());
    }
    @Test public void blankNameJoinsWithGeneratedId() throws Exception {
        start(false, 1000);
        Peer a = peer(); a.profile("joinLobby", "saved", " ");
        JsonObject status = a.await("lobbyStatus", value -> !value.getAsJsonObject().get("userId").isJsonNull()).getAsJsonObject();
        assertEquals("saved", status.getAsJsonObject("profile").get("displayName").getAsString());
    }
    @Test public void gameStartPublishesIdenticalInitializedStateAndRejectsUnauthorizedCommands() throws Exception {
        start(false, 1000);
        Peer host = peer(), guest = peer(), observer = peer();
        host.profile("joinLobby", "host", "Alice"); host.joined("host"); host.roster(1);
        guest.profile("joinLobby", "guest", "Bob"); guest.joined("guest"); guest.roster(2);
        guest.send("startGame", "host");
        assertEquals("IDENTITY_MISMATCH", guest.await("lobbyError", value -> true).getAsJsonObject().get("code").getAsString());
        guest.send("startGame", "guest");
        assertEquals("NOT_HOST", guest.await("lobbyError", value -> true).getAsJsonObject().get("code").getAsString());
        host.send("startGame", "host");
        Predicate<JsonElement> started = value -> value.getAsJsonObject().get("status").getAsString().equals("STARTED");
        JsonObject state = host.await("gameState", started).getAsJsonObject();
        assertEquals(state, guest.await("gameState", started));
        assertEquals(state, observer.await("gameState", started));
        assertEquals("host", state.get("activePlayerId").getAsString());
        assertEquals("Alice", state.getAsJsonArray("players").get(0).getAsJsonObject().get("displayName").getAsString());
        for (JsonElement value : state.getAsJsonArray("players")) {
            assertEquals(0, value.getAsJsonObject().get("position").getAsInt());
            assertFalse(value.getAsJsonObject().get("isInJail").getAsBoolean());
            assertEquals(1500, value.getAsJsonObject().get("balance").getAsInt());
        }
        observer.send("joinLobby", "outsider");
        assertEquals("GAME_IN_PROGRESS", observer.await("lobbyError", value -> true).getAsJsonObject().get("code").getAsString());
        host.send("startGame", "host");
        assertEquals("GAME_ALREADY_STARTED", host.await("lobbyError", value -> true).getAsJsonObject().get("code").getAsString());
    }

    @Test public void gameRosterSurvivesDisconnectAndResetAllowsAnotherGame() throws Exception {
        start(true, 0);
        Peer host = peer(), guest = peer();
        host.send("joinLobby", "host"); host.joined("host"); host.roster(1);
        guest.send("joinLobby", "guest"); guest.joined("guest"); guest.roster(2);
        host.send("startGame", "host");
        Predicate<JsonElement> started = value -> value.getAsJsonObject().get("status").getAsString().equals("STARTED");
        JsonObject state = host.await("gameState", started).getAsJsonObject();
        guest.await("gameState", started); guest.close();
        Peer refreshed = peer(); refreshed.send("identifyPlayer", "guest"); refreshed.joined("guest");
        JsonObject restored = refreshed.await("gameState", started).getAsJsonObject();
        assertEquals(state.get("gameId"), restored.get("gameId"));
        assertEquals(state.get("players"), restored.get("players"));
        assertEquals(state.get("turnOrder"), restored.get("turnOrder"));
        assertEquals(state.get("turnNumber"), restored.get("turnNumber"));
        assertTrue(restored.get("revision").getAsLong() > state.get("revision").getAsLong());
        host.send("clearLobby", "host");
        JsonObject reset = refreshed.await("gameState", value -> value.getAsJsonObject().get("status").getAsString().equals("WAITING")).getAsJsonObject();
        assertTrue(reset.get("gameId").isJsonNull()); assertEquals(0, reset.getAsJsonArray("players").size());
        host.send("joinLobby", "new-host"); host.joined("new-host"); host.roster(1);
        refreshed.send("joinLobby", "new-guest"); refreshed.joined("new-guest"); refreshed.roster(2);
        host.send("startGame", "new-host");
        JsonObject next = host.await("gameState", value -> started.test(value) && !value.getAsJsonObject().get("gameId").equals(state.get("gameId"))).getAsJsonObject();
        assertEquals("new-host", next.get("hostUserId").getAsString());
        assertEquals(next, refreshed.await("gameState", value -> started.test(value) && value.getAsJsonObject().get("gameId").equals(next.get("gameId"))));
    }

    private void resolveCurrentTurn() {
        GameSession.Snapshot s = lobby.gameState();
        game.beginRoll(s.gameId(), s.turnNumber(), s.activePlayerId());
        game.movementCompleted(s.gameId(), s.turnNumber(), s.activePlayerId());
        game.resolveSpace(s.gameId(), s.turnNumber(), s.activePlayerId(), GameSession.SpaceResolution.RESOLVED);
    }
    private String endCommand(String userId, String gameId, long turn) {
        return new Gson().toJson(Map.of("type", "endTurn", "payload", CommandFixtures.fresh(Map.of("userId", userId, "gameId", gameId, "turnNumber", turn), lobby.gameState())));
    }
    @Test public void realEndTurnRejectsPrematureActionsThenBroadcastsAndWraps() throws Exception {
        start(false, 1000); Peer host = peer(), guest = peer();
        host.send("joinLobby", "host"); host.joined("host");
        guest.send("joinLobby", "guest"); guest.joined("guest");
        host.send("startGame", "host");
        JsonObject initial = host.await("gameState", v -> v.getAsJsonObject().get("status").getAsString().equals("STARTED")).getAsJsonObject();
        String id = initial.get("gameId").getAsString(); String first = endCommand("host", id, 1);
        assertEquals("AWAITING_ROLL", initial.get("phase").getAsString()); assertEquals(1, initial.get("turnNumber").getAsLong());
        host.raw(first); assertEquals("INVALID_TURN_PHASE", host.await("lobbyError", v -> true).getAsJsonObject().get("code").getAsString());
        guest.raw(endCommand("guest", id, 1)); assertEquals("NOT_YOUR_TURN", guest.await("lobbyError", v -> true).getAsJsonObject().get("code").getAsString());
        host.send("resolveSpace", "host"); assertEquals("UNKNOWN_MESSAGE", host.await("lobbyError", v -> true).getAsJsonObject().get("code").getAsString());
        resolveCurrentTurn(); host.raw(endCommand("host", id, 1));
        Predicate<JsonElement> secondTurn = v -> v.getAsJsonObject().get("turnNumber").getAsLong() == 2;
        JsonObject second = host.await("gameState", secondTurn).getAsJsonObject(); assertEquals(second, guest.await("gameState", secondTurn));
        assertEquals("guest", second.get("activePlayerId").getAsString());
        host.raw(endCommand("host", id, 1)); assertEquals("STALE_TURN", host.await("lobbyError", v -> true).getAsJsonObject().get("code").getAsString());
        resolveCurrentTurn(); guest.raw(endCommand("guest", id, 2));
        JsonObject third = host.await("gameState", v -> v.getAsJsonObject().get("turnNumber").getAsLong() == 3).getAsJsonObject();
        assertEquals("host", third.get("activePlayerId").getAsString()); assertEquals("AWAITING_ROLL", third.get("phase").getAsString());
    }
    @Test public void disconnectedActiveTurnIsPublishedAndResumedWithoutSkipping() throws Exception {
        start(false, 0); Peer host = peer(), guest = peer();
        host.send("joinLobby", "host"); host.joined("host"); guest.send("joinLobby", "guest"); guest.joined("guest");
        host.send("startGame", "host"); host.await("gameState", v -> v.getAsJsonObject().get("status").getAsString().equals("STARTED"));
        resolveCurrentTurn(); String id = lobby.gameState().gameId(); host.close();
        JsonObject paused = guest.await("gameState", v -> v.getAsJsonObject().get("status").getAsString().equals("STARTED")
            && !v.getAsJsonObject().getAsJsonArray("players").get(0).getAsJsonObject().get("connected").getAsBoolean()).getAsJsonObject();
        assertEquals("host", paused.get("activePlayerId").getAsString()); assertEquals("AWAITING_END_TURN", paused.get("phase").getAsString());
        assertEquals(0, paused.getAsJsonArray("availableActions").size());
        Peer returned = peer(); returned.send("identifyPlayer", "host"); returned.joined("host");
        JsonObject resumed = returned.await("gameState", v -> v.getAsJsonObject().getAsJsonArray("availableActions").contains(new JsonPrimitive("END_TURN"))).getAsJsonObject();
        assertEquals(id, resumed.get("gameId").getAsString()); assertEquals(1, resumed.get("turnNumber").getAsLong());
        returned.raw(endCommand("host", id, 1));
        JsonObject next = guest.await("gameState", v -> v.getAsJsonObject().get("turnNumber").getAsLong() == 2).getAsJsonObject();
        assertEquals("guest", next.get("activePlayerId").getAsString());
    }

    private String rollCommand(String userId, String gameId, long turn) {
        return new Gson().toJson(Map.of("type", "rollDice", "payload", CommandFixtures.fresh(Map.of("userId", userId, "gameId", gameId, "turnNumber", turn), lobby.gameState())));
    }
    @Test public void diceAndMovementBroadcastTogetherAndRefreshRetainsTheAcceptedRoll() throws Exception {
        start(false, 0, FoundationSessions.create(() -> new DiceSource.Roll(2, 5)));
        Peer host = peer(), guest = peer();
        host.send("joinLobby", "host"); host.joined("host"); guest.send("joinLobby", "guest"); guest.joined("guest");
        host.send("startGame", "host"); host.await("gameState", v -> v.getAsJsonObject().get("status").getAsString().equals("STARTED"));
        String id = lobby.gameState().gameId();
        guest.raw(rollCommand("guest", id, 1)); assertEquals("NOT_YOUR_TURN", guest.await("lobbyError", v -> true).getAsJsonObject().get("code").getAsString());
        host.raw(new Gson().toJson(Map.of("type", "rollDice", "payload", Map.of("userId", "host", "gameId", id, "turnNumber", 1, "die1", 6))));
        assertEquals("INVALID_MESSAGE", host.await("lobbyError", v -> true).getAsJsonObject().get("code").getAsString());
        host.raw(rollCommand("host", id, 1));
        Predicate<JsonElement> rolled = v -> !v.getAsJsonObject().get("lastRoll").isJsonNull();
        JsonObject result = host.await("gameState", rolled).getAsJsonObject(); assertEquals(result, guest.await("gameState", rolled));
        JsonObject dice = result.getAsJsonObject("lastRoll");
        assertEquals(2, dice.get("die1").getAsInt()); assertEquals(5, dice.get("die2").getAsInt()); assertEquals(7, dice.get("total").getAsInt());
        assertEquals(0, dice.get("origin").getAsInt()); assertEquals(7, dice.get("destination").getAsInt()); assertFalse(dice.get("passedGo").getAsBoolean());
        assertEquals(7, result.getAsJsonArray("players").get(0).getAsJsonObject().get("position").getAsInt());
        assertEquals("RESOLVING_SPACE", result.get("phase").getAsString()); assertEquals(0, result.getAsJsonArray("availableActions").size());
        host.raw(rollCommand("host", id, 1)); assertEquals("INVALID_TURN_PHASE", host.await("lobbyError", v -> true).getAsJsonObject().get("code").getAsString());
        host.raw(endCommand("host", id, 1)); assertEquals("INVALID_TURN_PHASE", host.await("lobbyError", v -> true).getAsJsonObject().get("code").getAsString());
        host.close(); Peer returned = peer(); returned.send("identifyPlayer", "host"); returned.joined("host");
        JsonObject restored = returned.await("gameState", rolled).getAsJsonObject(); assertEquals(dice, restored.get("lastRoll"));
        assertEquals(result.get("players"), restored.get("players")); assertEquals(id, restored.get("gameId").getAsString());
    }
    @Test public void serverMovementWrapsAcrossGoOverSuccessiveRealSocketTurns() throws Exception {
        start(false, 1000, FoundationSessions.create(() -> new DiceSource.Roll(6, 6)));
        Peer host = peer(), guest = peer();
        host.send("joinLobby", "host"); host.joined("host"); guest.send("joinLobby", "guest"); guest.joined("guest");
        host.send("startGame", "host"); host.await("gameState", v -> v.getAsJsonObject().get("status").getAsString().equals("STARTED"));
        String id = lobby.gameState().gameId(); JsonObject latest = null;
        for (long turn = 1; turn <= 7; turn++) {
            Peer active = turn % 2 == 1 ? host : guest; String user = turn % 2 == 1 ? "host" : "guest"; final long expected = turn;
            active.raw(rollCommand(user, id, turn));
            latest = active.await("gameState", v -> !v.getAsJsonObject().get("lastRoll").isJsonNull()
                && v.getAsJsonObject().getAsJsonObject("lastRoll").get("turnNumber").getAsLong() == expected).getAsJsonObject();
            if (turn < 7) {
                // This fixture supplies an explicit server landing resolution; production has no bypass.
                game.resolveSpace(id, turn, user, GameSession.SpaceResolution.RESOLVED);
                active.raw(endCommand(user, id, turn));
                active.await("gameState", v -> v.getAsJsonObject().get("turnNumber").getAsLong() == expected + 1);
            }
        }
        JsonObject result = latest.getAsJsonObject("lastRoll");
        assertEquals(36, result.get("origin").getAsInt()); assertEquals(8, result.get("destination").getAsInt()); assertTrue(result.get("passedGo").getAsBoolean());
        assertEquals(1500, latest.getAsJsonArray("players").get(0).getAsJsonObject().get("balance").getAsInt());
        assertEquals("RESOLVING_SPACE", latest.get("phase").getAsString());
    }

    private Map<String, Object> validatedPayload(String user, String request) {
        GameSession.Snapshot state = lobby.gameState();
        return Map.of("userId", user, "gameId", state.gameId(), "turnNumber", state.turnNumber(), "expectedRevision", state.revision(), "requestId", request);
    }
    private void validated(Peer peer, String type, Map<String, Object> payload) {
        peer.raw(new Gson().toJson(Map.of("type", type, "payload", payload)));
    }
    @Test public void exactRollRetryOverRealSocketsReplaysWithoutMovingAgain() throws Exception {
        java.util.concurrent.atomic.AtomicInteger draws = new java.util.concurrent.atomic.AtomicInteger();
        start(false, 0, FoundationSessions.create(() -> { draws.incrementAndGet(); return new DiceSource.Roll(2, 3); }));
        Peer host = peer(), guest = peer(); host.send("joinLobby", "host"); host.joined("host"); guest.send("joinLobby", "guest"); guest.joined("guest");
        host.send("startGame", "host"); host.await("gameState", v -> v.getAsJsonObject().get("status").getAsString().equals("STARTED"));
        Map<String, Object> command = validatedPayload("host", "same-request"); validated(host, "rollDice", command);
        JsonObject receipt = host.await("commandResult", v -> true).getAsJsonObject(); assertFalse(receipt.get("replayed").getAsBoolean());
        host.await("gameState", v -> !v.getAsJsonObject().get("lastRoll").isJsonNull()); host.close();
        Peer returned = peer(); returned.send("identifyPlayer", "host"); returned.joined("host"); validated(returned, "rollDice", command);
        JsonObject replay = returned.await("commandResult", v -> true).getAsJsonObject(); assertTrue(replay.get("replayed").getAsBoolean());
        assertEquals(receipt.get("appliedRevision"), replay.get("appliedRevision")); assertEquals(receipt.get("lastRoll"), replay.get("lastRoll"));
        JsonObject state = returned.await("gameState", v -> !v.getAsJsonObject().get("lastRoll").isJsonNull()).getAsJsonObject();
        assertEquals(5, state.getAsJsonArray("players").get(0).getAsJsonObject().get("position").getAsInt()); assertEquals(1, draws.get());
        Map<String, Object> conflict = new LinkedHashMap<>(command); conflict.put("expectedRevision", lobby.gameState().revision());
        validated(returned, "rollDice", conflict); JsonObject error = returned.await("lobbyError", v -> true).getAsJsonObject();
        assertEquals("REQUEST_ID_REUSED", error.get("code").getAsString()); assertEquals("same-request", error.get("requestId").getAsString());
    }
    @Test public void staleStateErrorOverSocketsIncludesTheRequestIdAndAFreshSnapshot() throws Exception {
        start(false, 1000); Peer host = peer(), guest = peer();
        host.send("joinLobby", "host"); host.joined("host"); guest.send("joinLobby", "guest"); guest.joined("guest");
        host.send("startGame", "host"); host.await("gameState", v -> v.getAsJsonObject().get("status").getAsString().equals("STARTED"));
        Map<String, Object> old = validatedPayload("host", "stale-request");
        guest.profile("updateProfile", "guest", "New name"); guest.joined("guest");
        validated(host, "rollDice", old); JsonObject error = host.await("lobbyError", v -> true).getAsJsonObject();
        assertEquals("STALE_STATE", error.get("code").getAsString()); assertEquals("stale-request", error.get("requestId").getAsString());
        JsonObject current = host.await("gameState", v -> v.getAsJsonObject().get("revision").getAsLong() == lobby.gameState().revision()).getAsJsonObject();
        assertTrue(current.get("lastRoll").isJsonNull());
        validated(host, "rollDice", validatedPayload("host", "fresh-request")); host.await("commandResult", v -> !v.getAsJsonObject().get("replayed").getAsBoolean());
    }
    @Test public void acceptedEndTurnIsReplayableAfterTheActivePlayerChanges() throws Exception {
        start(false, 1000); Peer host = peer(), guest = peer();
        host.send("joinLobby", "host"); host.joined("host"); guest.send("joinLobby", "guest"); guest.joined("guest");
        host.send("startGame", "host"); host.await("gameState", v -> v.getAsJsonObject().get("status").getAsString().equals("STARTED"));
        resolveCurrentTurn(); Map<String, Object> command = validatedPayload("host", "end-once"); validated(host, "endTurn", command);
        JsonObject first = host.await("commandResult", v -> true).getAsJsonObject(); host.await("gameState", v -> v.getAsJsonObject().get("turnNumber").getAsLong() == 2);
        validated(host, "endTurn", command); JsonObject replay = host.await("commandResult", v -> true).getAsJsonObject();
        assertTrue(replay.get("replayed").getAsBoolean()); assertEquals(first.get("appliedRevision"), replay.get("appliedRevision"));
        assertEquals(2, lobby.gameState().turnNumber()); assertEquals("guest", lobby.gameState().activePlayerId());
    }

    private JsonObject resync(Peer peer, String user, String request, JsonObject previous) throws Exception {
        Map<String, Object> payload = new LinkedHashMap<>(); payload.put("userId", user); payload.put("requestId", request);
        if (previous != null) {
            payload.put("knownServerInstanceId", previous.get("serverInstanceId").getAsString());
            payload.put("knownGameId", previous.get("gameId").isJsonNull() ? null : previous.get("gameId").getAsString());
            payload.put("knownStateVersion", previous.get("stateVersion").getAsLong()); payload.put("knownRevision", previous.get("revision").getAsLong());
        }
        validated(peer, "syncGame", payload);
        return peer.await("gameSync", value -> value.getAsJsonObject().get("requestId").getAsString().equals(request)).getAsJsonObject();
    }
    @Test public void fullResyncConvergesMultipleClientsAfterTheyMissBroadcasts() throws Exception {
        start(false, 1000, FoundationSessions.create(() -> new DiceSource.Roll(2, 5)));
        Peer host = peer(), guest = peer(); host.send("joinLobby", "host"); host.joined("host"); guest.send("joinLobby", "guest"); guest.joined("guest");
        host.send("startGame", "host"); JsonObject initial = host.await("gameState", v -> v.getAsJsonObject().get("status").getAsString().equals("STARTED")).getAsJsonObject();
        validated(host, "rollDice", validatedPayload("host", "roll-for-resync")); host.await("commandResult", v -> true);
        guest.profile("updateProfile", "guest", "Bob"); guest.joined("guest");
        JsonObject a = resync(host, "host", "sync-host", initial).getAsJsonObject("snapshot");
        JsonObject b = resync(guest, "guest", "sync-guest", initial).getAsJsonObject("snapshot");
        assertEquals(a, b); assertEquals(7, a.getAsJsonArray("players").get(0).getAsJsonObject().get("position").getAsInt());
        assertEquals("Bob", a.getAsJsonArray("players").get(1).getAsJsonObject().get("displayName").getAsString());
        assertEquals("RESOLVING_SPACE", a.get("phase").getAsString()); assertEquals(7, a.getAsJsonObject("lastRoll").get("total").getAsInt());
        assertTrue(a.get("stateVersion").getAsLong() > initial.get("stateVersion").getAsLong());
    }
    @Test public void refreshedClientResynchronizesTheSameGameAndUnresolvedTurn() throws Exception {
        start(false, 0, FoundationSessions.create(() -> new DiceSource.Roll(4, 5)));
        Peer host = peer(), guest = peer(); host.send("joinLobby", "host"); host.joined("host"); guest.send("joinLobby", "guest"); guest.joined("guest");
        host.send("startGame", "host"); host.await("gameState", v -> v.getAsJsonObject().get("status").getAsString().equals("STARTED"));
        validated(host, "rollDice", validatedPayload("host", "roll-before-refresh")); host.await("commandResult", v -> true);
        JsonObject before = resync(host, "host", "before-refresh", null).getAsJsonObject("snapshot"); host.close();
        Peer refreshed = peer(); refreshed.send("identifyPlayer", "host"); refreshed.joined("host");
        JsonObject response = resync(refreshed, "host", "after-refresh", before), after = response.getAsJsonObject("snapshot");
        assertEquals("CURRENT", response.get("reason").getAsString()); assertEquals(before.get("gameId"), after.get("gameId"));
        assertEquals(before.get("players"), after.get("players")); assertEquals(before.get("lastRoll"), after.get("lastRoll"));
        assertEquals(before.get("phase"), after.get("phase")); assertEquals(before.get("activePlayerId"), after.get("activePlayerId"));
        assertTrue(after.get("stateVersion").getAsLong() > before.get("stateVersion").getAsLong());
    }
    @Test public void resetIsVersionedAndExplicitWhenAPlayerRejoinsAndResyncs() throws Exception {
        start(true, 1000); Peer host = peer(), guest = peer();
        host.send("joinLobby", "host"); host.joined("host"); guest.send("joinLobby", "guest"); guest.joined("guest");
        host.send("startGame", "host"); JsonObject before = host.await("gameState", v -> v.getAsJsonObject().get("status").getAsString().equals("STARTED")).getAsJsonObject();
        host.send("clearLobby", "host"); host.roster(0); host.send("joinLobby", "host"); host.joined("host");
        JsonObject response = resync(host, "host", "after-reset", before), reset = response.getAsJsonObject("snapshot");
        assertEquals("GAME_RESET", response.get("reason").getAsString()); assertEquals(before.get("serverInstanceId"), reset.get("serverInstanceId"));
        assertTrue(reset.get("gameId").isJsonNull()); assertEquals(0, reset.get("revision").getAsLong());
        assertTrue(reset.get("stateVersion").getAsLong() > before.get("stateVersion").getAsLong());
        assertTrue(reset.get("lobbyGeneration").getAsLong() > before.get("lobbyGeneration").getAsLong());
    }

}
