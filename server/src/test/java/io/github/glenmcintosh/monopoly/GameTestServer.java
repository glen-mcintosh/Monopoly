package io.github.glenmcintosh.monopoly;

import com.google.gson.*;
import io.github.glenmcintosh.monopoly.game.*;
import org.eclipse.jetty.server.NetworkConnector;
import java.net.URI;
import java.net.http.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Predicate;
import static org.junit.Assert.*;

/** Real ephemeral server + isolated clients. No production endpoints bypass landing rules. */
final class GameTestServer implements AutoCloseable {
    record Identity(String userId, String displayName) {}
    static final List<Identity> IDENTITIES = List.of(
        new Identity("user-00000001", "Alex"), new Identity("user-00000002", "Alex"),
        new Identity("user-00000003", "Casey"), new Identity("user-00000004", "Drew"));
    static final class ScriptedDice implements DiceSource {
        private final Deque<Roll> script;
        private int draws;
        ScriptedDice(List<Roll> script) { this.script = new ArrayDeque<>(script); }
        static ScriptedDice repeat(int first, int second, int count) {
            return new ScriptedDice(Collections.nCopies(count, new Roll(first, second)));
        }
        public synchronized Roll roll() {
            draws++; Roll result = script.pollFirst();
            if (result == null) throw new IllegalStateException("Deterministic dice script exhausted");
            return result;
        }
        synchronized int draws() { return draws; }
    }
    private static final Gson GSON = new GsonBuilder().serializeNulls().create();
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final HttpClient http = HttpClient.newBuilder().executor(executor).connectTimeout(java.time.Duration.ofSeconds(5)).build();
    private final List<Peer> peers = new ArrayList<>();
    private final AtomicLong requests = new AtomicLong();
    private final org.eclipse.jetty.server.Server server;
    private final GameSession game;
    final LobbyService lobby;
    final ScriptedDice dice;
    final URI endpoint;

    GameTestServer(ScriptedDice dice, boolean developmentTools) throws Exception {
        this.dice = dice; game = FoundationSessions.create(dice); lobby = new LobbyService(5000, developmentTools, game);
        server = Server.create(0, lobby);
        try {
            server.start(); endpoint = URI.create("ws://127.0.0.1:" + ((NetworkConnector) server.getConnectors()[0]).getLocalPort() + "/");
        } catch (Exception failure) {
            try { close(); } catch (Exception cleanup) { failure.addSuppressed(cleanup); }
            throw failure;
        }
    }
    Peer connect(Identity identity) throws Exception {
        Peer peer = new Peer(identity); peers.add(peer);
        peer.socket = http.newWebSocketBuilder().buildAsync(endpoint, peer).get(5, TimeUnit.SECONDS);
        peer.await("lobbyStatus", value -> value.getAsJsonObject().get("userId").isJsonNull());
        peer.snapshot(value -> true); return peer;
    }
    List<Peer> joinPlayers(int count) throws Exception {
        List<Peer> players = new ArrayList<>();
        for (Identity identity : IDENTITIES.subList(0, count)) { Peer peer = connect(identity); peer.join(); players.add(peer); }
        return players;
    }
    JsonObject converged(List<Peer> players) throws Exception {
        JsonObject expected = players.get(0).sync();
        for (Peer player : players) assertEquals("All clients must converge on the full snapshot", expected, player.sync());
        return expected;
    }
    void resolveLandingForTest() {
        // An explicit trusted fixture, not a client command or an implementation of landing effects.
        synchronized (lobby) {
            GameSession.Snapshot state = lobby.gameState();
            game.resolveSpace(state.gameId(), state.turnNumber(), state.activePlayerId(), GameSession.SpaceResolution.RESOLVED);
        }
    }
    void grantExtraRollForTest() {
        synchronized (lobby) {
            GameSession.Snapshot state = lobby.gameState();
            game.resolveSpace(state.gameId(), state.turnNumber(), state.activePlayerId(), GameSession.SpaceResolution.EXTRA_ROLL);
        }
    }
    String requestId() { return "fixture-" + requests.incrementAndGet(); }

    final class Peer implements WebSocket.Listener {
        final Identity identity;
        private final List<JsonObject> inbox = new ArrayList<>();
        private final StringBuilder fragments = new StringBuilder();
        private final CountDownLatch closed = new CountDownLatch(1);
        private Throwable failure;
        private WebSocket socket;
        JsonObject latest;
        Peer(Identity identity) { this.identity = identity; }
        public void onOpen(WebSocket socket) { socket.request(Long.MAX_VALUE); }
        public CompletionStage<?> onText(WebSocket socket, CharSequence text, boolean last) {
            fragments.append(text);
            if (last) {
                JsonObject message = JsonParser.parseString(fragments.toString()).getAsJsonObject(); fragments.setLength(0);
                synchronized (inbox) { inbox.add(message); inbox.notifyAll(); }
            }
            return CompletableFuture.completedFuture(null);
        }
        public CompletionStage<?> onClose(WebSocket socket, int code, String reason) {
            closed.countDown(); synchronized (inbox) { inbox.notifyAll(); } return CompletableFuture.completedFuture(null);
        }
        public void onError(WebSocket socket, Throwable error) { synchronized (inbox) { failure = error; inbox.notifyAll(); } }
        JsonObject message(Predicate<JsonObject> matches) throws Exception {
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
            synchronized (inbox) {
                while (true) {
                    for (Iterator<JsonObject> i = inbox.iterator(); i.hasNext();) {
                        JsonObject value = i.next(); if (matches.test(value)) { i.remove(); return value; }
                    }
                    if (failure != null) throw new AssertionError("WebSocket failed", failure);
                    long remaining = deadline - System.nanoTime();
                    if (remaining <= 0 || closed.getCount() == 0) throw new AssertionError("Missing expected message; buffered types: " + inbox.stream().map(v -> v.get("type").getAsString()).distinct().toList());
                    TimeUnit.NANOSECONDS.timedWait(inbox, remaining);
                }
            }
        }
        JsonElement await(String type, Predicate<JsonElement> matches) throws Exception {
            return message(value -> value.get("type").getAsString().equals(type) && matches.test(value.get("payload"))).get("payload");
        }
        JsonObject snapshot(Predicate<JsonObject> matches) throws Exception {
            JsonObject baseline = latest;
            latest = await("gameState", value -> {
                JsonObject candidate = value.getAsJsonObject();
                if (baseline != null && candidate.get("serverInstanceId").equals(baseline.get("serverInstanceId"))
                        && candidate.get("stateVersion").getAsLong() < baseline.get("stateVersion").getAsLong()) return false;
                return matches.test(candidate);
            }).getAsJsonObject();
            return latest.deepCopy();
        }
        void send(String type, Object payload) throws Exception {
            socket.sendText(GSON.toJson(Map.of("type", type, "payload", payload)), true).get(5, TimeUnit.SECONDS);
        }
        JsonObject sync() throws Exception {
            String request = requestId(); Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("userId", identity.userId()); payload.put("requestId", request);
            if (latest != null) {
                payload.put("knownServerInstanceId", latest.get("serverInstanceId").getAsString());
                payload.put("knownGameId", latest.get("gameId").isJsonNull() ? null : latest.get("gameId").getAsString());
                payload.put("knownStateVersion", latest.get("stateVersion").getAsLong()); payload.put("knownRevision", latest.get("revision").getAsLong());
            }
            send("syncGame", payload);
            JsonObject reply = await("gameSync", value -> value.getAsJsonObject().get("requestId").getAsString().equals(request)).getAsJsonObject();
            assertEquals(identity.userId(), reply.get("userId").getAsString()); latest = reply.getAsJsonObject("snapshot"); return latest.deepCopy();
        }
        JsonObject join() throws Exception {
            send("joinLobby", Map.of("userId", identity.userId(), "displayName", identity.displayName()));
            await("lobbyStatus", value -> new JsonPrimitive(identity.userId()).equals(value.getAsJsonObject().get("userId"))); return sync();
        }
        JsonObject identify() throws Exception {
            send("identifyPlayer", Map.of("userId", identity.userId()));
            await("lobbyStatus", value -> new JsonPrimitive(identity.userId()).equals(value.getAsJsonObject().get("userId"))); return sync();
        }
        JsonObject start() throws Exception {
            JsonObject before = sync(); send("startGame", Map.of("userId", identity.userId()));
            snapshot(value -> value.get("status").getAsString().equals("STARTED") && value.get("stateVersion").getAsLong() > before.get("stateVersion").getAsLong());
            return sync();
        }
        Map<String, Object> command(JsonObject state, String request) {
            return new LinkedHashMap<>(Map.of("userId", identity.userId(), "requestId", request, "gameId", state.get("gameId").getAsString(),
                "turnNumber", state.get("turnNumber").getAsLong(), "expectedRevision", state.get("revision").getAsLong()));
        }
        JsonObject receipt(String request) throws Exception {
            return await("commandResult", value -> value.getAsJsonObject().get("requestId").getAsString().equals(request)).getAsJsonObject();
        }
        JsonObject act(String type, JsonObject state) throws Exception {
            String request = requestId(); send(type, command(state, request)); assertEquals("ACCEPTED", receipt(request).get("status").getAsString()); return sync();
        }
        JsonObject rejected(String type, Map<String, Object> payload, String code) throws Exception {
            send(type, payload); String request = (String) payload.get("requestId");
            JsonObject error = await("lobbyError", value -> request == null || new JsonPrimitive(request).equals(value.getAsJsonObject().get("requestId"))).getAsJsonObject();
            assertEquals(code, error.get("code").getAsString()); return error;
        }
        List<JsonObject> buffered(String type) {
            synchronized (inbox) { return inbox.stream().filter(v -> v.get("type").getAsString().equals(type)).map(JsonObject::deepCopy).toList(); }
        }
        void closeSocket() throws Exception {
            socket.sendClose(1000, "refresh fixture").get(5, TimeUnit.SECONDS); assertTrue("Socket close must be acknowledged", closed.await(5, TimeUnit.SECONDS));
        }
    }
    @Override public void close() throws Exception {
        for (Peer peer : peers) if (peer.socket != null) peer.socket.abort();
        try { server.stop(); } finally { lobby.close(); executor.shutdownNow(); }
    }
}
