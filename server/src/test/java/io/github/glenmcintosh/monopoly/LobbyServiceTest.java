package io.github.glenmcintosh.monopoly;

import com.google.gson.*;
import org.junit.*;
import static org.junit.Assert.*;
import java.io.IOException;
import java.util.*;
import java.util.concurrent.*;

public class LobbyServiceTest {
    private LobbyService lobby;
    static class Client implements LobbyService.Connection {
        final List<JsonObject> messages = new CopyOnWriteArrayList<>();
        public void send(String text) throws IOException { messages.add(JsonParser.parseString(text).getAsJsonObject()); }
        JsonObject last(String type) {
            return messages.stream().filter(message -> message.get("type").getAsString().equals(type))
                .reduce((first, second) -> second).orElseThrow().getAsJsonObject("payload");
        }
    }
    private Client client() { Client client = new Client(); lobby.connect(client); return client; }
    private void message(Client client, String type, String id) {
        lobby.handle(client, new Gson().toJson(Map.of("type", type, "payload", Map.of("userId", id))));
    }
    private void join(Client client, String id) { message(client, "joinLobby", id); }
    private void awaitCount(int count) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(3);
        while (lobby.players().size() != count && System.nanoTime() < deadline) Thread.sleep(5);
        assertEquals(count, lobby.players().size());
    }
    @After public void cleanup() { if (lobby != null) lobby.close(); }

    @Test public void initialStatusAndStableSeatOrder() {
        lobby = new LobbyService(1000, false);
        Client a = client();
        assertTrue(a.last("lobbyStatus").get("userId").isJsonNull());
        assertFalse(a.last("lobbyStatus").get("developmentTools").getAsBoolean());
        join(a, "player-z"); join(client(), "player-a");
        assertEquals(List.of("player-z", "player-a"), lobby.players());
    }
    @Test public void duplicateJoinAndRefreshPreserveOneSeat() {
        lobby = new LobbyService(1000, false);
        Client original = client(); join(original, "saved-player"); join(original, "saved-player");
        lobby.disconnect(original);
        Client refreshed = client(); message(refreshed, "identifyPlayer", "saved-player");
        assertEquals("saved-player", refreshed.last("lobbyStatus").get("userId").getAsString());
        assertEquals(List.of("saved-player"), lobby.players());
    }
    @Test public void capacityAndUnknownIdentityAreExplicit() {
        lobby = new LobbyService(1000, false);
        for (int i = 0; i < 4; i++) join(client(), "p" + i);
        Client fifth = client(); message(fifth, "identifyPlayer", "p4");
        assertTrue(fifth.last("lobbyStatus").get("userId").isJsonNull());
        join(fifth, "p4");
        assertEquals("LOBBY_FULL", fifth.last("lobbyError").get("code").getAsString());
        assertEquals(4, lobby.players().size());
    }
    @Test public void concurrentJoinsCannotExceedCapacity() throws Exception {
        lobby = new LobbyService(1000, false);
        ExecutorService pool = Executors.newFixedThreadPool(12);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<?>> tasks = new ArrayList<>();
        try {
            for (int i = 0; i < 12; i++) {
                Client client = client(); String id = "player-" + i;
                tasks.add(pool.submit(() -> { start.await(); join(client, id); return null; }));
            }
            start.countDown();
            for (Future<?> task : tasks) task.get(3, TimeUnit.SECONDS);
            assertEquals(4, lobby.players().size());
            assertEquals(4, new HashSet<>(lobby.players()).size());
        } finally { pool.shutdownNow(); }
    }
    @Test public void closingOneTabDoesNotExpireAnotherActiveTab() throws Exception {
        lobby = new LobbyService(20, false);
        Client a = client(); Client b = client();
        join(a, "same"); join(b, "same"); lobby.disconnect(a);
        Thread.sleep(80);
        assertEquals(List.of("same"), lobby.players());
        lobby.disconnect(b); awaitCount(0);
    }
    @Test public void reconnectCancelsExpiryAndAbandonedSeatsAreReleased() throws Exception {
        lobby = new LobbyService(200, false);
        Client a = client(); join(a, "saved"); lobby.disconnect(a);
        Client b = client(); message(b, "identifyPlayer", "saved");
        Thread.sleep(260);
        assertEquals(List.of("saved"), lobby.players());
        lobby.disconnect(b); awaitCount(0);
    }
    @Test public void resetClearsMembershipAndAllowsJoiningAgain() {
        lobby = new LobbyService(1000, true);
        Client a = client(); join(a, "saved");
        lobby.handle(a, "{\"type\":\"clearLobby\",\"payload\":{}}");
        assertTrue(lobby.players().isEmpty());
        assertTrue(a.last("lobbyStatus").get("userId").isJsonNull());
        join(a, "new-id"); assertEquals(List.of("new-id"), lobby.players());
    }
    @Test public void productionResetIsRejectedAndMalformedMessagesDoNotChangeState() {
        lobby = new LobbyService(1000, false);
        Client a = client(); join(a, "saved");
        lobby.handle(a, "{\"type\":\"clearLobby\",\"payload\":{}}");
        assertEquals("DEV_TOOLS_DISABLED", a.last("lobbyError").get("code").getAsString());
        for (String invalid : List.of("not json", "[]", "{}", "{\"type\":7,\"payload\":{}}", "{\"type\":\"joinLobby\",\"payload\":{\"userId\":123}}")) {
            lobby.handle(a, invalid);
            assertEquals("INVALID_MESSAGE", a.last("lobbyError").get("code").getAsString());
        }
        message(a, "unknown", "saved");
        assertEquals("UNKNOWN_MESSAGE", a.last("lobbyError").get("code").getAsString());
        assertEquals(List.of("saved"), lobby.players());
    }
    @Test public void aConnectionCannotSilentlyChangePlayers() {
        lobby = new LobbyService(1000, false);
        Client a = client(); join(a, "first"); join(a, "second");
        assertEquals("ALREADY_JOINED", a.last("lobbyError").get("code").getAsString());
        assertEquals(List.of("first"), lobby.players());
    }

    private void profile(Client client, String type, String id, String name) {
        lobby.handle(client, new Gson().toJson(Map.of("type", type, "payload", Map.of("userId", id, "displayName", name))));
    }
    @Test public void colorsAreAssignedFromTheExistingPaletteWithoutDuplicates() {
        lobby = new LobbyService(1000, false);
        for (int i = 0; i < 4; i++) profile(client(), "joinLobby", "id-" + i, "Alex");
        Set<Object> colors = new HashSet<>();
        for (Map<String, Object> player : lobby.profiles()) {
            assertTrue(LobbyService.COLORS.contains(player.get("color")));
            assertFalse(player.containsKey("tokenId"));
            colors.add(player.get("color"));
        }
        assertEquals(4, colors.size());
    }
    @Test public void renamingPreservesGeneratedIdentityAndColor() {
        lobby = new LobbyService(1000, false);
        Client a = client(); profile(a, "joinLobby", "generated-a", " Alice ");
        Object color = lobby.profiles().get(0).get("color");
        profile(a, "updateProfile", "generated-a", "Renamed");
        assertEquals(List.of("generated-a"), lobby.players());
        assertEquals("Renamed", lobby.profiles().get(0).get("displayName"));
        assertEquals(color, lobby.profiles().get(0).get("color"));
    }
    @Test public void omittedOrBlankNamesUseGeneratedId() {
        lobby = new LobbyService(1000, false);
        Client a = client(); join(a, "generated-a");
        assertEquals("generated-a", lobby.profiles().get(0).get("displayName"));
        profile(a, "updateProfile", "generated-a", " ");
        assertEquals("generated-a", lobby.profiles().get(0).get("displayName"));
    }
    @Test public void invalidNamesNeverCreatePartialSeats() {
        lobby = new LobbyService(1000, false);
        Client a = client();
        for (String name : List.of("x".repeat(25), "bad\nname")) {
            profile(a, "joinLobby", "a", name);
            assertEquals("INVALID_NAME", a.last("lobbyError").get("code").getAsString());
            assertTrue(lobby.players().isEmpty());
        }
    }
    @Test public void refreshAndSharedTabsRetainCanonicalColor() throws Exception {
        lobby = new LobbyService(20, false);
        Client a = client(); Client tab = client(); profile(a, "joinLobby", "saved", "Alice");
        Object color = lobby.profiles().get(0).get("color");
        message(tab, "identifyPlayer", "saved");
        assertEquals(color, tab.last("lobbyStatus").getAsJsonObject("profile").get("color").getAsString());
        lobby.disconnect(a); Thread.sleep(80);
        assertEquals(1, lobby.players().size());
        assertEquals(color, lobby.profiles().get(0).get("color"));
        lobby.disconnect(tab); awaitCount(0);
    }
    @Test public void clientsCannotOverrideTheAssignedColor() {
        lobby = new LobbyService(1000, false);
        Client a = client(); join(a, "saved");
        Object color = lobby.profiles().get(0).get("color");
        lobby.handle(a, "{\"type\":\"updateProfile\",\"payload\":{\"userId\":\"saved\",\"displayName\":\"Alice\",\"color\":\"#000000\"}}");
        assertEquals(color, lobby.profiles().get(0).get("color"));
    }
}
