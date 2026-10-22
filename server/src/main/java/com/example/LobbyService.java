package com.example;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.util.*;
import java.util.concurrent.*;

/** One authoritative lobby. All state changes and publications share the same lock. */
public final class LobbyService implements AutoCloseable {
    public interface Connection { void send(String message) throws IOException; }
    private static final int CAPACITY = 4;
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
    }

    public LobbyService(long graceMillis, boolean developmentTools) {
        if (graceMillis < 0) throw new IllegalArgumentException("Reconnect grace must be nonnegative");
        this.graceMillis = graceMillis;
        this.developmentTools = developmentTools;
        scheduler = Executors.newSingleThreadScheduledExecutor(task -> {
            Thread thread = new Thread(task, "lobby-seat-expiry");
            thread.setDaemon(true);
            return thread;
        });
    }

    public synchronized List<String> players() { return List.copyOf(seats.keySet()); }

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
        if (seat.tabs.isEmpty()) {
            long generation = ++seat.generation;
            seat.expiry = scheduler.schedule(() -> expire(userId, seat, generation), graceMillis, TimeUnit.MILLISECONDS);
        }
    }

    private synchronized void expire(String userId, Seat seat, long generation) {
        if (seats.get(userId) == seat && seat.generation == generation && seat.tabs.isEmpty()) {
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
                case "joinLobby": join(connection, playerId(payload), false); break;
                case "identifyPlayer": join(connection, playerId(payload), true); break;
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

    private void join(Connection connection, String userId, boolean resumeOnly) {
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
            if (seats.size() >= CAPACITY) {
                error(connection, "LOBBY_FULL", "The lobby is full. Wait for a seat to become available and try again.", "joinLobby");
                return;
            }
            seat = new Seat();
            seats.put(userId, seat);
        }
        seat.generation++;
        if (seat.expiry != null) { seat.expiry.cancel(false); seat.expiry = null; }
        seat.tabs.add(connection);
        connections.put(connection, userId);
        status(connection);
        broadcast();
    }

    private void clear() {
        for (Seat seat : seats.values()) if (seat.expiry != null) seat.expiry.cancel(false);
        seats.clear();
        connections.replaceAll((connection, userId) -> null);
        for (Connection connection : List.copyOf(connections.keySet())) status(connection);
        broadcast();
    }

    private void status(Connection connection) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("userId", connections.get(connection));
        payload.put("developmentTools", developmentTools);
        send(connection, "lobbyStatus", payload);
    }
    private void snapshot(Connection connection) { send(connection, "lobbyUpdate", players()); }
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
    }
}
