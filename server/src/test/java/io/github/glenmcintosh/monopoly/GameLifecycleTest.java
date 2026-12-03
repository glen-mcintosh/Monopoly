package io.github.glenmcintosh.monopoly;

import com.google.gson.*;
import org.junit.*;
import org.junit.runner.RunWith;
import org.junit.runners.Parameterized;
import static org.junit.Assert.*;
import java.util.*;

@RunWith(Parameterized.class)
public class GameLifecycleTest {
    @Parameterized.Parameters(name = "{0} players") public static Object[][] counts() { return new Object[][] {{2}, {3}, {4}}; }
    private final int count;
    private GameTestServer server;
    private List<GameTestServer.Peer> players;
    public GameLifecycleTest(int count) { this.count = count; }
    @Before public void start() throws Exception { server = new GameTestServer(GameTestServer.ScriptedDice.repeat(6, 6, count * 4 + 4), true); players = server.joinPlayers(count); }
    @After public void stop() throws Exception { if (server != null) server.close(); }
    private JsonObject started() throws Exception { players.get(0).start(); return server.converged(players); }
    private void rejectedUnchanged(GameTestServer.Peer peer, String type, Map<String, Object> payload, String code) throws Exception {
        JsonObject before = server.converged(players); int draws = server.dice.draws(); peer.rejected(type, payload, code);
        assertEquals(before, server.converged(players)); assertEquals(draws, server.dice.draws());
    }
    @Test public void completeTurnCyclesWrapPlayersAndMovementAcrossGoWithMatchingSnapshots() throws Exception {
        JsonObject state = started(); JsonArray order = state.getAsJsonArray("turnOrder").deepCopy();
        for (int turn = 1; turn <= count * 4; turn++) {
            int seat = (turn - 1) % count; GameTestServer.Peer active = players.get(seat);
            assertEquals(active.identity.userId(), state.get("activePlayerId").getAsString()); assertEquals(turn, state.get("turnNumber").getAsInt());
            state = active.act("rollDice", state); assertEquals(state, server.converged(players));
            JsonObject roll = state.getAsJsonObject("lastRoll"); int lap = (turn - 1) / count;
            assertEquals(6, roll.get("die1").getAsInt()); assertEquals(6, roll.get("die2").getAsInt()); assertEquals(12, roll.get("total").getAsInt());
            assertEquals(lap * 12 % 40, roll.get("origin").getAsInt()); assertEquals((lap + 1) * 12 % 40, roll.get("destination").getAsInt());
            assertEquals(lap == 3, roll.get("passedGo").getAsBoolean()); assertEquals("RESOLVING_SPACE", state.get("phase").getAsString());
            server.resolveLandingForTest(); state = active.act("endTurn", active.sync()); assertEquals(state, server.converged(players));
        }
        assertEquals(players.get(0).identity.userId(), state.get("activePlayerId").getAsString()); assertEquals(count * 4 + 1, state.get("turnNumber").getAsInt());
        assertEquals(order, state.get("turnOrder")); assertEquals(count * 4, server.dice.draws());
        for (JsonElement value : state.getAsJsonArray("players")) {
            JsonObject player = value.getAsJsonObject(); assertEquals(8, player.get("position").getAsInt()); assertEquals(1500, player.get("balance").getAsInt()); assertFalse(player.get("isInJail").getAsBoolean());
        }
    }
    @Test public void activeRefreshRestoresProfilesAndPendingRollThenAllowsAValidNextTurn() throws Exception {
        JsonObject initial = started(); GameTestServer.Peer host = players.get(0); String request = server.requestId(); Map<String, Object> payload = host.command(initial, request);
        host.send("rollDice", payload); JsonObject receipt = host.receipt(request); JsonObject rolled = host.sync(); host.closeSocket();
        players.get(1).snapshot(s -> !s.getAsJsonArray("players").get(0).getAsJsonObject().get("connected").getAsBoolean());
        GameTestServer.Peer refreshed = server.connect(host.identity); JsonObject restored = refreshed.identify(); players.set(0, refreshed);
        assertEquals(rolled.get("gameId"), restored.get("gameId")); assertEquals(rolled.get("players"), restored.get("players"));
        assertEquals(rolled.get("lastRoll"), restored.get("lastRoll")); assertEquals(rolled.get("phase"), restored.get("phase")); assertEquals(restored, server.converged(players));
        refreshed.send("rollDice", payload); JsonObject replay = refreshed.receipt(request); assertTrue(replay.get("replayed").getAsBoolean()); assertEquals(receipt.get("appliedRevision"), replay.get("appliedRevision"));
        assertEquals(1, server.dice.draws()); rejectedUnchanged(refreshed, "rollDice", refreshed.command(restored, server.requestId()), "INVALID_TURN_PHASE");
        server.resolveLandingForTest(); JsonObject next = refreshed.act("endTurn", refreshed.sync());
        assertEquals(players.get(1).identity.userId(), next.get("activePlayerId").getAsString()); players.get(1).act("rollDice", next);
        assertEquals(2, server.dice.draws()); server.converged(players);
    }
    @Test public void offlineNextPlayerKeepsTheirTurnUntilTheyRejoin() throws Exception {
        JsonObject state = started(); GameTestServer.Peer offline = players.get(1); offline.closeSocket();
        players.get(0).snapshot(s -> !s.getAsJsonArray("players").get(1).getAsJsonObject().get("connected").getAsBoolean());
        GameTestServer.Peer host = players.get(0); host.act("rollDice", host.sync()); server.resolveLandingForTest(); state = host.act("endTurn", host.sync());
        assertEquals(offline.identity.userId(), state.get("activePlayerId").getAsString()); assertEquals(0, state.getAsJsonArray("availableActions").size());
        assertEquals(2, state.get("turnNumber").getAsInt()); host.rejected("rollDice", host.command(state, server.requestId()), "NOT_YOUR_TURN");
        GameTestServer.Peer restored = server.connect(offline.identity); state = restored.identify(); players.set(1, restored);
        assertEquals(2, state.get("turnNumber").getAsInt()); assertEquals("ROLL_DICE", state.getAsJsonArray("availableActions").get(0).getAsString());
        restored.act("rollDice", state); assertEquals(2, server.dice.draws()); server.converged(players);
    }
    @Test public void rejectedActionsRosterLockAndResetPreserveARecoverableLifecycle() throws Exception {
        JsonObject state = started(); GameTestServer.Peer host = players.get(0), guest = players.get(1);
        rejectedUnchanged(guest, "startGame", Map.of("userId", guest.identity.userId()), "NOT_HOST");
        rejectedUnchanged(guest, "rollDice", guest.command(state, server.requestId()), "NOT_YOUR_TURN");
        Map<String, Object> forged = guest.command(state, server.requestId()); forged.put("userId", host.identity.userId());
        rejectedUnchanged(guest, "rollDice", forged, "IDENTITY_MISMATCH");
        Map<String, Object> invalid = host.command(state, server.requestId()); invalid.put("die1", 6); rejectedUnchanged(host, "rollDice", invalid, "INVALID_MESSAGE");
        GameTestServer.Peer outsider = server.connect(new GameTestServer.Identity("user-99999999", "Observer"));
        rejectedUnchanged(outsider, "joinLobby", Map.of("userId", outsider.identity.userId()), "GAME_IN_PROGRESS");
        String request = server.requestId(); Map<String, Object> accepted = host.command(state, request); host.send("rollDice", accepted); host.receipt(request); JsonObject beforeReset = host.sync();
        host.send("clearLobby", Map.of());
        JsonObject reset = host.snapshot(s -> s.get("status").getAsString().equals("WAITING") && s.get("lobbyGeneration").getAsLong() > beforeReset.get("lobbyGeneration").getAsLong());
        assertTrue(reset.get("gameId").isJsonNull()); assertEquals(0, reset.getAsJsonArray("players").size()); assertEquals(0, reset.getAsJsonArray("lobbyPlayers").size());
        for (GameTestServer.Peer player : players) player.join(); JsonObject next = host.start(); assertNotEquals(state.get("gameId"), next.get("gameId"));
        rejectedUnchanged(host, "rollDice", accepted, "WRONG_GAME"); host.act("rollDice", host.sync()); assertEquals(2, server.dice.draws()); server.converged(players);
    }
}
