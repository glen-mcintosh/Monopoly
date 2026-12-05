package io.github.glenmcintosh.monopoly;

import io.github.glenmcintosh.monopoly.game.FoundationSessions;

import com.google.gson.Gson;
import io.github.glenmcintosh.monopoly.game.GameSession;
import org.junit.*;
import static org.junit.Assert.*;
import java.util.*;
import java.util.concurrent.*;

public class TurnCommandTest {
    private final GameSession game = FoundationSessions.create();
    private final LobbyService lobby = new LobbyService(0, false, game);
    private LobbyServiceTest.Client host, guest;
    private void send(LobbyServiceTest.Client c, String type, Object payload) {
        if (Set.of("rollDice", "endTurn").contains(type) && payload instanceof Map<?, ?> map)
            payload = CommandFixtures.fresh(map, lobby.gameState());
        lobby.handle(c, new Gson().toJson(Map.of("type", type, "payload", payload)));
    }
    private LobbyServiceTest.Client joined(String id) {
        LobbyServiceTest.Client c = new LobbyServiceTest.Client(); lobby.connect(c); send(c, "joinLobby", Map.of("userId", id)); return c;
    }
    @Before public void start() { host = joined("host"); guest = joined("guest"); send(host, "startGame", Map.of("userId", "host")); }
    @After public void cleanup() { lobby.close(); }
    private Map<String, Object> command(String userId) {
        return Map.of("userId", userId, "gameId", lobby.gameState().gameId(), "turnNumber", lobby.gameState().turnNumber());
    }
    private void resolved() {
        String id = lobby.gameState().gameId(); long turn = lobby.gameState().turnNumber(); String user = lobby.gameState().activePlayerId();
        game.beginRoll(id, turn, user); game.movementCompleted(id, turn, user); game.resolveSpace(id, turn, user, GameSession.SpaceResolution.RESOLVED);
    }
    private void rejected(LobbyServiceTest.Client c, Object payload, String code) {
        GameSession.Snapshot before = lobby.gameState(); send(c, "endTurn", payload);
        assertEquals(code, c.last("lobbyError").get("code").getAsString()); assertEquals(before, lobby.gameState());
    }
    @Test public void prematureOutOfTurnAndForgedIdentityCommandsAreRejected() {
        rejected(host, command("host"), "INVALID_TURN_PHASE");
        rejected(guest, command("host"), "IDENTITY_MISMATCH"); rejected(guest, command("guest"), "NOT_YOUR_TURN");
        LobbyServiceTest.Client observer = new LobbyServiceTest.Client(); lobby.connect(observer); rejected(observer, command("host"), "NOT_JOINED");
    }
    @Test public void acceptedEndIsBroadcastAndThePreviousTurnCannotApplyAgain() {
        resolved(); Map<String, Object> first = command("host"); send(host, "endTurn", first);
        assertEquals("guest", lobby.gameState().activePlayerId()); assertEquals(2, lobby.gameState().turnNumber());
        assertEquals(host.last("gameState"), guest.last("gameState")); rejected(host, first, "STALE_TURN");
        resolved(); send(guest, "endTurn", command("guest")); assertEquals("host", lobby.gameState().activePlayerId());
        rejected(host, first, "STALE_TURN");
    }
    @Test public void malformedWrongGameAndFractionalTurnNumbersLeaveStateUntouched() {
        for (Object turn : List.of(0, -1, 1.5, "1", true, "999999999999999999999"))
            rejected(host, Map.of("userId", "host", "gameId", lobby.gameState().gameId(), "turnNumber", turn), "INVALID_MESSAGE");
        rejected(host, Map.of("userId", "host", "turnNumber", 1), "INVALID_MESSAGE");
        rejected(host, Map.of("userId", "host", "gameId", "another", "turnNumber", 1), "WRONG_GAME");
    }
    @Test public void onlyTheLastSharedTabDisconnectPausesTheTurn() {
        LobbyServiceTest.Client tab = joined("host"); resolved();
        long revision = lobby.gameState().revision(); lobby.disconnect(host);
        assertTrue(lobby.gameState().players().get(0).connected()); assertEquals(revision, lobby.gameState().revision());
        lobby.disconnect(tab); assertFalse(lobby.gameState().players().get(0).connected()); assertTrue(lobby.gameState().availableActions().isEmpty());
        LobbyServiceTest.Client returned = joined("host"); assertEquals(List.of(GameSession.Action.END_TURN), lobby.gameState().availableActions());
        send(returned, "endTurn", command("host")); assertEquals("guest", lobby.gameState().activePlayerId());
    }
    @Test public void competingTabsCannotEndTheSameTurnTwice() throws Exception {
        LobbyServiceTest.Client tab = joined("host"); resolved(); Map<String, Object> payload = command("host");
        ExecutorService pool = Executors.newFixedThreadPool(2); CountDownLatch gate = new CountDownLatch(1);
        try {
            Future<?> a = pool.submit(() -> { gate.await(); send(host, "endTurn", payload); return null; });
            Future<?> b = pool.submit(() -> { gate.await(); send(tab, "endTurn", payload); return null; });
            gate.countDown(); a.get(3, TimeUnit.SECONDS); b.get(3, TimeUnit.SECONDS);
            assertEquals(2, lobby.gameState().turnNumber()); assertEquals("guest", lobby.gameState().activePlayerId());
            long errors = List.of(host, tab).stream().flatMap(c -> c.messages.stream()).filter(m -> m.get("type").getAsString().equals("lobbyError")).count();
            assertEquals(1, errors);
        } finally { pool.shutdownNow(); }
    }
}
