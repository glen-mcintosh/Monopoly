package io.github.glenmcintosh.monopoly;

import com.google.gson.Gson;
import io.github.glenmcintosh.monopoly.game.*;
import org.junit.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.Assert.*;

public class OrdinaryLandingCommandTest {
    private final AtomicInteger draws = new AtomicInteger();
    private final GameSession game = new GameSession(() -> { draws.incrementAndGet(); return new DiceSource.Roll(2, 2); });
    private final LobbyService lobby = new LobbyService(0, false, game);
    private LobbyServiceTest.Client host, guest;
    private void send(LobbyServiceTest.Client client, String type, Object payload) { lobby.handle(client, new Gson().toJson(Map.of("type", type, "payload", payload))); }
    private LobbyServiceTest.Client join(String user) {
        var client = new LobbyServiceTest.Client(); lobby.connect(client); send(client, "joinLobby", Map.of("userId", user)); return client;
    }
    private Map<String, Object> command(String user, String id) {
        var state = lobby.gameState(); return Map.of("userId", user, "requestId", id, "gameId", state.gameId(), "turnNumber", state.turnNumber(), "expectedRevision", state.revision());
    }
    @Before public void start() { host = join("host"); guest = join("guest"); send(host, "startGame", Map.of("userId", "host")); }
    @After public void close() { lobby.close(); }
    @Test public void duplicateTaxRollAndEndTurnReplayWithoutRepeatingMoneyOrTurnAdvancement() {
        var roll = command("host", "tax-1"); send(host, "rollDice", roll);
        var receipt = host.last("commandResult"); assertEquals(200, receipt.getAsJsonObject("lastLanding").get("taxPaid").getAsInt());
        assertEquals(1300, lobby.gameState().players().get(0).balance()); assertEquals(host.last("gameState"), guest.last("gameState"));
        send(host, "rollDice", roll); assertTrue(host.last("commandResult").get("replayed").getAsBoolean());
        assertEquals(receipt.get("lastLanding"), host.last("commandResult").get("lastLanding")); assertEquals(1, draws.get());
        assertEquals(1300, lobby.gameState().players().get(0).balance());
        var end = command("host", "end-1"); send(host, "endTurn", end); send(host, "endTurn", end);
        assertEquals(2, lobby.gameState().turnNumber()); assertEquals("guest", lobby.gameState().activePlayerId()); assertEquals(1, draws.get());
    }
    @Test public void refreshedIdentityReceivesCurrentCashAndOriginalReceiptWithoutAnotherDebit() {
        var roll = command("host", "tax-refresh"); send(host, "rollDice", roll); lobby.disconnect(host);
        var restored = join("host"); send(restored, "rollDice", roll);
        assertEquals(1300, restored.last("gameState").getAsJsonArray("players").get(0).getAsJsonObject().get("balance").getAsInt());
        assertEquals("AWAITING_END_TURN", restored.last("gameState").get("phase").getAsString()); assertEquals(1, draws.get());
        assertEquals(200, restored.last("commandResult").getAsJsonObject("lastLanding").get("taxPaid").getAsInt());
    }
    @Test public void clientAmountsAndOutOfTurnCommandsCannotAuthorizeEffects() {
        for (String field : List.of("salaryAwarded", "taxPaid", "balance", "amount", "destination", "completeLanding")) {
            var payload = new HashMap<>(command("host", "forged-" + field)); payload.put(field, 999); send(host, "rollDice", payload);
            assertEquals("INVALID_MESSAGE", host.last("lobbyError").get("code").getAsString());
        }
        send(guest, "rollDice", command("guest", "other")); assertEquals("NOT_YOUR_TURN", guest.last("lobbyError").get("code").getAsString());
        assertEquals(0, draws.get()); assertEquals(1500, lobby.gameState().players().get(0).balance());
    }
}
