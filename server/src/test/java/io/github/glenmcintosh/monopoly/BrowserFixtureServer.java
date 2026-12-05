package io.github.glenmcintosh.monopoly;

import com.google.gson.*;
import com.sun.net.httpserver.*;
import io.github.glenmcintosh.monopoly.game.*;
import org.eclipse.jetty.server.ServerConnector;
import java.lang.reflect.Method;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Browser-only fixture: compiled under test-classes, never included in the executable JAR. */
public final class BrowserFixtureServer implements AutoCloseable {
    private static final Gson JSON = new GsonBuilder().serializeNulls().create();
    private static final class ScriptedDice implements DiceSource {
        private final Deque<Roll> planned = new ArrayDeque<>();
        private boolean failNext;
        private int draws;
        public Roll roll() {
            if (failNext) { failNext = false; throw new IllegalStateException("Fixture dice failure"); }
            draws++;
            return planned.isEmpty() ? new Roll(6, 6) : planned.removeFirst();
        }
    }
    private final ScriptedDice dice = new ScriptedDice();
    private final GameSession game = new GameSession(dice);
    private final LobbyService lobby = new LobbyService(5000, true, game);
    private final org.eclipse.jetty.server.Server socketServer = Server.create(0, lobby);
    private final HttpServer controls;
    private final String key = UUID.randomUUID().toString();
    private final Method broadcast = LobbyService.class.getDeclaredMethod("broadcast");
    private final Method fullSnapshot = LobbyService.class.getDeclaredMethod("fullSnapshot");
    private final LobbyService.Connection observer = message -> {};

    private BrowserFixtureServer() throws Exception {
        // Test code invokes internal publication only after trusted resolver hooks.
        // There is no additional production command or production HTTP endpoint.
        broadcast.setAccessible(true); fullSnapshot.setAccessible(true);
        ((ServerConnector) socketServer.getConnectors()[0]).setHost("127.0.0.1");
        controls = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        controls.createContext("/", this::control);
        lobby.connect(observer);
    }
    private void control(HttpExchange exchange) {
        int status = 200;
        JsonObject result = new JsonObject();
        try {
            if (!key.equals(exchange.getRequestHeaders().getFirst("X-Fixture-Key"))) {
                status = 403; result.addProperty("error", "Fixture key required");
            } else synchronized (lobby) {
                String path = exchange.getRequestURI().getPath();
                if (path.equals("/state") && exchange.getRequestMethod().equals("GET")) {
                    result.add("snapshot", (JsonObject) fullSnapshot.invoke(lobby));
                    result.addProperty("draws", dice.draws);
                } else if (!exchange.getRequestMethod().equals("POST")) {
                    status = 405;
                } else {
                    String raw = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
                    JsonObject body = raw.isBlank() ? new JsonObject() : JsonParser.parseString(raw).getAsJsonObject();
                    switch (path) {
                        case "/dice" -> dice.planned.addLast(new DiceSource.Roll(body.get("die1").getAsInt(), body.get("die2").getAsInt()));
                        case "/fail-dice" -> dice.failNext = true;
                        case "/resolve" -> {
                            GameSession.Snapshot state = lobby.gameState();
                            game.resolveSpace(state.gameId(), state.turnNumber(), state.activePlayerId(), GameSession.SpaceResolution.RESOLVED);
                            broadcast.invoke(lobby);
                        }
                        case "/bump" -> {
                            GameSession.Player active = lobby.gameState().players().stream()
                                .filter(p -> p.userId().equals(lobby.gameState().activePlayerId())).findFirst().orElseThrow();
                            game.rename(active.userId(), active.displayName() + "*");
                            game.rename(active.userId(), active.displayName());
                            broadcast.invoke(lobby);
                        }
                        case "/reset" -> lobby.handle(observer, "{\"type\":\"clearLobby\",\"payload\":{}}");
                        default -> status = 404;
                    }
                    result.addProperty("ok", status == 200);
                }
            }
        } catch (Exception failure) {
            status = 400; result.addProperty("error", failure.toString());
        }
        try {
            byte[] bytes = JSON.toJson(result).getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, bytes.length);
            exchange.getResponseBody().write(bytes);
        } catch (Exception ignored) { /* The runner may have closed a failed request. */ }
        finally { exchange.close(); }
    }
    public void close() throws Exception {
        controls.stop(0);
        try { socketServer.stop(); } finally { lobby.close(); }
    }
    public static void main(String[] args) throws Exception {
        BrowserFixtureServer fixture = new BrowserFixtureServer();
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            try { fixture.close(); } catch (Exception ignored) { }
        }));
        fixture.socketServer.start(); fixture.controls.start();
        System.out.println("BROWSER_FIXTURE " + JSON.toJson(Map.of(
            "wsUrl", "ws://127.0.0.1:" + ((ServerConnector) fixture.socketServer.getConnectors()[0]).getLocalPort() + "/",
            "controlUrl", "http://127.0.0.1:" + fixture.controls.getAddress().getPort(), "key", fixture.key)));
        System.out.flush(); fixture.socketServer.join();
    }
}
