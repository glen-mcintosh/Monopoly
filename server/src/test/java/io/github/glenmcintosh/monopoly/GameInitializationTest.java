package io.github.glenmcintosh.monopoly;

import com.google.gson.*;
import io.github.glenmcintosh.monopoly.game.GameSession;
import org.junit.*;
import static org.junit.Assert.*;
import java.util.*;
import java.util.concurrent.*;

public class GameInitializationTest {
    private LobbyService lobby;
    private LobbyServiceTest.Client client() {
        LobbyServiceTest.Client c = new LobbyServiceTest.Client(); lobby.connect(c); return c;
    }
    private void send(LobbyServiceTest.Client c, String type, String id) {
        lobby.handle(c, new Gson().toJson(Map.of("type", type, "payload", Map.of("userId", id))));
    }
    private LobbyServiceTest.Client join(String id) {
        LobbyServiceTest.Client c = client(); send(c, "joinLobby", id); return c;
    }
    private void error(LobbyServiceTest.Client c, String type, String id, String code) {
        GameSession.Snapshot before = lobby.gameState(); send(c, type, id);
        assertEquals(code, c.last("lobbyError").get("code").getAsString());
        assertEquals(type, c.last("lobbyError").get("requestType").getAsString()); assertEquals(before, lobby.gameState());
    }
    @After public void cleanup() { if (lobby != null) lobby.close(); }
    @Test public void rejectsUnjoinedSpoofedAndNonHostStartsWithoutChangingState() {
        lobby = new LobbyService(1000, false);
        LobbyServiceTest.Client host = join("host"), guest = join("guest"), observer = client();
        error(observer, "startGame", "host", "NOT_JOINED"); error(guest, "startGame", "host", "IDENTITY_MISMATCH");
        error(guest, "startGame", "guest", "NOT_HOST"); send(host, "startGame", "host");
        assertEquals(GameSession.Status.STARTED, lobby.gameState().status());
        assertEquals(host.last("gameState"), guest.last("gameState")); assertEquals(host.last("gameState"), observer.last("gameState"));
    }
    @Test public void requiresTwoDistinctIdentitiesAndEverySeatedPlayerConnected() {
        lobby = new LobbyService(10000, false);
        LobbyServiceTest.Client host = join("host"); join("host"); error(host, "startGame", "host", "NOT_ENOUGH_PLAYERS");
        LobbyServiceTest.Client guest = join("guest"); lobby.disconnect(guest); error(host, "startGame", "host", "PLAYERS_DISCONNECTED");
        LobbyServiceTest.Client returned = client(); send(returned, "identifyPlayer", "guest");
        send(host, "startGame", "host"); assertEquals(2, lobby.gameState().players().size());
    }
    @Test public void supportsFourPlayersAndRejectsRepeatedStartAndNewPlayers() {
        lobby = new LobbyService(1000, false);
        LobbyServiceTest.Client host = join("host"); join("b"); join("c"); join("d"); send(host, "startGame", "host");
        assertEquals(4, lobby.gameState().players().size()); error(host, "startGame", "host", "GAME_ALREADY_STARTED");
        error(client(), "joinLobby", "outsider", "GAME_IN_PROGRESS"); assertEquals(4, lobby.players().size());
    }
    @Test public void concurrentStartsCommitExactlyOneGame() throws Exception {
        lobby = new LobbyService(1000, false);
        LobbyServiceTest.Client first = join("host"), second = join("host"); join("guest");
        ExecutorService pool = Executors.newFixedThreadPool(2); CountDownLatch start = new CountDownLatch(1);
        try {
            Future<?> a = pool.submit(() -> { start.await(); send(first, "startGame", "host"); return null; });
            Future<?> b = pool.submit(() -> { start.await(); send(second, "startGame", "host"); return null; });
            start.countDown(); a.get(3, TimeUnit.SECONDS); b.get(3, TimeUnit.SECONDS);
            long errors = List.of(first, second).stream().flatMap(c -> c.messages.stream())
                .filter(m -> m.get("type").getAsString().equals("lobbyError")).count();
            assertEquals(1, errors); assertEquals(1, lobby.gameState().revision()); assertEquals(first.last("gameState"), second.last("gameState"));
        } finally { pool.shutdownNow(); }
    }
    @Test public void disconnectWithZeroLobbyGraceStillAllowsGameRejoin() {
        lobby = new LobbyService(0, false);
        LobbyServiceTest.Client host = join("host"), guest = join("guest"); send(host, "startGame", "host");
        GameSession.Snapshot before = lobby.gameState(); lobby.disconnect(host); lobby.disconnect(guest);
        LobbyServiceTest.Client returned = client(); send(returned, "identifyPlayer", "host");
        assertEquals("host", returned.last("lobbyStatus").get("userId").getAsString());
        assertEquals(before.gameId(), lobby.gameState().gameId());
        assertEquals(before.turnOrder(), lobby.gameState().turnOrder());
        assertEquals(before.phase(), lobby.gameState().phase());
        assertEquals(before.turnNumber(), lobby.gameState().turnNumber());
        assertTrue(lobby.gameState().players().get(0).connected());
        assertFalse(lobby.gameState().players().get(1).connected());
        assertEquals(before.revision() + 3, lobby.gameState().revision());
        assertEquals(List.of("host", "guest"), lobby.players());
    }
    @Test public void confirmedRenameKeepsGameAndLobbyMetadataConsistent() {
        lobby = new LobbyService(1000, false);
        LobbyServiceTest.Client host = join("host"); join("guest"); send(host, "startGame", "host");
        GameSession.Snapshot before = lobby.gameState();
        lobby.handle(host, "{\"type\":\"updateProfile\",\"payload\":{\"userId\":\"host\",\"displayName\":\"Renamed\"}}");
        assertEquals("Renamed", lobby.gameState().players().get(0).displayName());
        assertEquals(before.gameId(), lobby.gameState().gameId());
        assertEquals(before.players().get(0).color(), lobby.gameState().players().get(0).color()); assertEquals("Renamed", lobby.profiles().get(0).get("displayName"));
    }
    @Test public void developmentResetClearsGameAndAllowsANewRoster() {
        lobby = new LobbyService(0, true);
        LobbyServiceTest.Client host = join("host"); join("guest"); send(host, "startGame", "host"); String firstId = lobby.gameState().gameId();
        lobby.handle(host, "{\"type\":\"clearLobby\",\"payload\":{}}");
        assertEquals(GameSession.Status.WAITING, lobby.gameState().status()); assertNull(lobby.gameState().gameId()); assertTrue(lobby.players().isEmpty());
        send(host, "joinLobby", "new-host"); join("new-guest"); send(host, "startGame", "new-host");
        assertNotEquals(firstId, lobby.gameState().gameId()); assertEquals(List.of("new-host", "new-guest"), lobby.gameState().turnOrder());
    }
    @Test public void productionResetCannotDiscardAnActiveGame() {
        lobby = new LobbyService(1000, false);
        LobbyServiceTest.Client host = join("host"); join("guest"); send(host, "startGame", "host"); error(host, "clearLobby", "host", "DEV_TOOLS_DISABLED");
    }
    @Test public void expiredHostIsReplacedByJoinOrderWhileTurnsUseSeatOrder() throws Exception {
        lobby = new LobbyService(0, false);
        LobbyServiceTest.Client original = join("old-host"), nextHost = join("next-host");
        lobby.disconnect(original);
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(3);
        while (lobby.players().contains("old-host") && System.nanoTime() < deadline) Thread.sleep(5);
        assertEquals(List.of("next-host"), lobby.players());
        join("new-player"); // Reuses seat 1 while next-host retains seat 2.
        send(nextHost, "startGame", "next-host");
        assertEquals("next-host", lobby.gameState().hostUserId());
        assertEquals(List.of("new-player", "next-host"), lobby.gameState().turnOrder());
        assertEquals("new-player", lobby.gameState().activePlayerId());
    }

}
