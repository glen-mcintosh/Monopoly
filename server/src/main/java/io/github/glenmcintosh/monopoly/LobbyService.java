package io.github.glenmcintosh.monopoly;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import io.github.glenmcintosh.monopoly.game.GameSession;
import java.util.*;
import java.util.concurrent.*;

/** One authoritative lobby. All state changes and publications share the same lock. */
public final class LobbyService implements AutoCloseable {
    public interface Connection { void send(String message) throws IOException; }
    private static final int CAPACITY = 4;
    public static final List<String> COLORS = List.of("#f44336", "#2196f3", "#4caf50", "#ffeb3b");
    private final GameSession game;
    private final Gson gson = new GsonBuilder().serializeNulls().create();
    private final LinkedHashMap<String, Seat> seats = new LinkedHashMap<>();
    private final Map<Connection, String> connections = new HashMap<>();
    private final ScheduledExecutorService scheduler;
    private final long graceMillis;
    private final boolean developmentTools;

    private static final class Seat {
        final Set<Connection> tabs = new HashSet<>();
        ScheduledFuture<?> expiry;
        long generation;
        String displayName;
        String color;
        int number;
    }

    public LobbyService(long graceMillis, boolean developmentTools) {
        this(graceMillis, developmentTools, new GameSession());
    }

    LobbyService(long graceMillis, boolean developmentTools, GameSession game) {
        this.game = Objects.requireNonNull(game);
        if (graceMillis < 0) throw new IllegalArgumentException("Reconnect grace must be nonnegative");
        this.graceMillis = graceMillis;
        this.developmentTools = developmentTools;
        scheduler = Executors.newSingleThreadScheduledExecutor(task -> {
            Thread thread = new Thread(task, "lobby-seat-expiry");
            thread.setDaemon(true);
            return thread;
        });
    }

    private String hostUserId() { return seats.isEmpty() ? null : seats.keySet().iterator().next(); }

    public synchronized GameSession.Snapshot gameState() { return game.snapshot(hostUserId()); }

    public synchronized List<String> players() { return List.copyOf(seats.keySet()); }

    public synchronized List<Map<String, Object>> profiles() {
        List<Map<String, Object>> result = new ArrayList<>();
        seats.forEach((userId, seat) -> result.add(profile(userId, seat)));
        return result;
    }

    private Map<String, Object> profile(String userId, Seat seat) {
        return Map.of("userId", userId, "displayName", seat.displayName, "color", seat.color, "number", seat.number);
    }

    public synchronized void connect(Connection connection) {
        if (connections.containsKey(connection)) return;
        connections.put(connection, null);
        status(connection);
        snapshot(connection);
    }

    public synchronized void disconnect(Connection connection) {
        String userId = connections.remove(connection);
        if (userId == null) return;
        Seat seat = seats.get(userId);
        if (seat == null) return;
        seat.tabs.remove(connection);
        if (seat.tabs.isEmpty() && game.hasStarted()) {
            game.setConnected(userId, false);
            broadcast();
        }
        if (seat.tabs.isEmpty() && !game.hasStarted()) {
            long generation = ++seat.generation;
            seat.expiry = scheduler.schedule(() -> expire(userId, seat, generation), graceMillis, TimeUnit.MILLISECONDS);
        }
    }

    private synchronized void expire(String userId, Seat seat, long generation) {
        if (!game.hasStarted() && seats.get(userId) == seat && seat.generation == generation && seat.tabs.isEmpty()) {
            seats.remove(userId);
            broadcast();
        }
    }

    public synchronized void handle(Connection connection, String message) {
        if (!connections.containsKey(connection)) return;
        String type = null;
        try {
            if (message == null || message.length() > 4096) throw new IllegalArgumentException();
            JsonObject envelope = JsonParser.parseString(message).getAsJsonObject();
            type = string(envelope.get("type"));
            JsonElement rawPayload = envelope.get("payload");
            if (rawPayload == null || !rawPayload.isJsonObject()) throw new IllegalArgumentException();
            JsonObject payload = rawPayload.getAsJsonObject();
            switch (type) {
                case "joinLobby": join(connection, playerId(payload), false, payload); break;
                case "identifyPlayer": join(connection, playerId(payload), true, payload); break;
                case "updateProfile": updateProfile(connection, playerId(payload), payload); break;
                case "startGame": startGame(connection, playerId(payload)); break;
                case "endTurn": turnCommand(connection, payload, "endTurn"); break;
                case "rollDice": turnCommand(connection, payload, "rollDice"); break;
                case "clearLobby":
                    if (!developmentTools) error(connection, "DEV_TOOLS_DISABLED", "Lobby reset is disabled on this server.", type);
                    else clear();
                    break;
                default: error(connection, "UNKNOWN_MESSAGE", "Unsupported lobby message type.", type);
            }
        } catch (RuntimeException invalid) {
            error(connection, "INVALID_MESSAGE", "Send a JSON message with a supported type and valid payload.", type);
        }
    }

    private String string(JsonElement value) {
        if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isString()) throw new IllegalArgumentException();
        return value.getAsString();
    }

    private String playerId(JsonObject payload) {
        String id = string(payload.get("userId"));
        if (!id.matches("[A-Za-z0-9_-]{1,64}")) throw new IllegalArgumentException();
        return id;
    }

    private void join(Connection connection, String userId, boolean resumeOnly, JsonObject payload) {
        String previous = connections.get(connection);
        if (previous != null && !previous.equals(userId)) {
            error(connection, "ALREADY_JOINED", "This connection already belongs to another player.", resumeOnly ? "identifyPlayer" : "joinLobby");
            return;
        }
        Seat seat = seats.get(userId);
        if (seat == null && resumeOnly) {
            status(connection);
            snapshot(connection);
            return;
        }
        if (seat == null) {
            if (game.hasStarted()) {
                error(connection, "GAME_IN_PROGRESS", "New players cannot join a game in progress.", "joinLobby");
                return;
            }
            if (seats.size() >= CAPACITY) {
                error(connection, "LOBBY_FULL", "The lobby is full. Wait for a seat to become available and try again.", "joinLobby");
                return;
            }
            int number = 1;
            Set<Integer> usedNumbers = new HashSet<>();
            for (Seat occupied : seats.values()) usedNumbers.add(occupied.number);
            while (usedNumbers.contains(number)) number++;
            String displayName = payload.has("displayName") ? optionalString(payload, "displayName") : userId;
            if (!validateName(connection, displayName, "joinLobby")) return;
            seat = new Seat();
            seat.displayName = displayName.strip().isEmpty() ? userId : displayName.strip();
            List<String> availableColors = new ArrayList<>(COLORS);
            for (Seat occupied : seats.values()) availableColors.remove(occupied.color);
            seat.color = availableColors.get(ThreadLocalRandom.current().nextInt(availableColors.size()));
            seat.number = number;
            seats.put(userId, seat);
        }
        seat.generation++;
        if (seat.expiry != null) { seat.expiry.cancel(false); seat.expiry = null; }
        seat.tabs.add(connection);
        game.setConnected(userId, true);
        connections.put(connection, userId);
        status(connection);
        broadcast();
    }

    private String optionalString(JsonObject payload, String key) {
        JsonElement value = payload.get(key);
        return value != null && value.isJsonPrimitive() && value.getAsJsonPrimitive().isString() ? value.getAsString() : null;
    }

    private boolean validateName(Connection connection, String name, String requestType) {
        if (name == null || name.strip().codePointCount(0, name.strip().length()) > 24
                || name.codePoints().anyMatch(Character::isISOControl)) {
            error(connection, "INVALID_NAME", "Use a display name of up to 24 characters without control characters.", requestType);
            return false;
        }
        return true;
    }

    private void updateProfile(Connection connection, String userId, JsonObject payload) {
        if (!userId.equals(connections.get(connection)) || !seats.containsKey(userId)) {
            error(connection, "NOT_JOINED", "Join the lobby before editing your profile.", "updateProfile");
            return;
        }
        String name = payload.has("displayName") ? optionalString(payload, "displayName") : userId;
        if (!validateName(connection, name, "updateProfile")) return;
        Seat seat = seats.get(userId);
        seat.displayName = name.strip().isEmpty() ? userId : name.strip();
        game.rename(userId, seat.displayName);
        // Every tab for this identity adopts the same server-confirmed profile.
        for (Connection tab : List.copyOf(seat.tabs)) status(tab);
        broadcast();
    }

    private void startGame(Connection connection, String userId) {
        String boundId = connections.get(connection);
        if (boundId == null || !seats.containsKey(boundId)) {
            error(connection, "NOT_JOINED", "Join the lobby before starting a game.", "startGame");
            return;
        }
        if (!boundId.equals(userId)) {
            error(connection, "IDENTITY_MISMATCH", "Start the game using this connection's player identity.", "startGame");
            return;
        }
        if (!boundId.equals(hostUserId())) {
            error(connection, "NOT_HOST", "Only the first seated player can start the game.", "startGame");
            return;
        }
        if (game.hasStarted()) {
            error(connection, "GAME_ALREADY_STARTED", "The game has already started.", "startGame");
            return;
        }
        if (seats.size() < 2) {
            error(connection, "NOT_ENOUGH_PLAYERS", "At least two players must join before starting.", "startGame");
            return;
        }
        if (seats.values().stream().anyMatch(seat -> seat.tabs.isEmpty())) {
            error(connection, "PLAYERS_DISCONNECTED", "All seated players must reconnect before starting.", "startGame");
            return;
        }
        List<GameSession.Profile> roster = new ArrayList<>();
        seats.forEach((id, seat) -> roster.add(new GameSession.Profile(id, seat.displayName, seat.color, seat.number)));
        try { game.start(boundId, roster); }
        catch (GameSession.RuleViolation violation) {
            error(connection, violation.code(), violation.getMessage(), "startGame");
            return;
        }
        for (Seat seat : seats.values()) {
            seat.generation++;
            if (seat.expiry != null) { seat.expiry.cancel(false); seat.expiry = null; }
        }
        broadcast();
    }

    private void turnCommand(Connection connection, JsonObject payload, String type) {
        if (type.equals("rollDice") && !payload.keySet().equals(Set.of("userId", "gameId", "turnNumber")))
            throw new IllegalArgumentException();
        String userId = playerId(payload);
        String gameId = string(payload.get("gameId"));
        JsonElement rawTurn = payload.get("turnNumber");
        if (rawTurn == null || !rawTurn.isJsonPrimitive() || !rawTurn.getAsJsonPrimitive().isNumber())
            throw new IllegalArgumentException();
        long turnNumber = rawTurn.getAsBigDecimal().longValueExact();
        if (turnNumber < 1 || gameId.isBlank()) throw new IllegalArgumentException();
        String boundId = connections.get(connection);
        if (boundId == null) {
            error(connection, "NOT_JOINED", "Join the lobby before taking a turn.", type);
            return;
        }
        if (!boundId.equals(userId)) {
            error(connection, "IDENTITY_MISMATCH", "Use this connection's player identity.", type);
            return;
        }
        try {
            if (type.equals("rollDice")) game.rollDice(gameId, turnNumber, boundId);
            else game.endTurn(gameId, turnNumber, boundId);
        }
        catch (GameSession.RuleViolation violation) {
            error(connection, violation.code(), violation.getMessage(), type);
            return;
        }
        broadcast();
    }

    private void clear() {
        for (Seat seat : seats.values()) if (seat.expiry != null) seat.expiry.cancel(false);
        seats.clear();
        game.reset();
        connections.replaceAll((connection, userId) -> null);
        for (Connection connection : List.copyOf(connections.keySet())) status(connection);
        broadcast();
    }

    private void status(Connection connection) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("userId", connections.get(connection));
        payload.put("developmentTools", developmentTools);
        payload.put("hostUserId", hostUserId());
        String userId = connections.get(connection);
        payload.put("profile", userId == null ? null : profile(userId, seats.get(userId)));
        send(connection, "lobbyStatus", payload);
    }
    private void snapshot(Connection connection) {
        // Publish names and colors before the ID roster to avoid a raw-ID flash.
        send(connection, "lobbyProfiles", profiles());
        send(connection, "lobbyUpdate", players());
        send(connection, "gameState", gameState());
    }
    private void broadcast() {
        for (Connection connection : List.copyOf(connections.keySet())) snapshot(connection);
    }
    private void error(Connection connection, String code, String message, String requestType) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("code", code);
        payload.put("message", message);
        payload.put("requestType", requestType);
        send(connection, "lobbyError", payload);
    }
    private void send(Connection connection, String type, Object payload) {
        if (!connections.containsKey(connection)) return;
        try {
            connection.send(gson.toJson(Map.of("type", type, "payload", payload)));
        } catch (IOException | RuntimeException failure) {
            disconnect(connection);
        }
    }
    @Override public synchronized void close() {
        scheduler.shutdownNow();
        connections.clear();
        seats.clear();
        game.reset();
    }
}
