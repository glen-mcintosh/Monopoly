package io.github.glenmcintosh.monopoly;

import com.google.gson.*;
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
    private org.eclipse.jetty.server.Server server;
    private URI endpoint;
    private final List<Peer> peers = new ArrayList<>();
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final HttpClient http = HttpClient.newBuilder().executor(executor).connectTimeout(Duration.ofSeconds(3)).build();

    private void start(boolean dev, long grace) throws Exception {
        lobby = new LobbyService(grace, dev);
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
        assertEquals(state, refreshed.await("gameState", started));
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

}
