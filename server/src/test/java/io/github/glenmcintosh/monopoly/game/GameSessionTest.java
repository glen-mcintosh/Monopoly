package io.github.glenmcintosh.monopoly.game;

import org.junit.Test;
import static org.junit.Assert.*;
import java.util.*;

public class GameSessionTest {
    private final GameSession game = new GameSession();
    private GameSession.Profile profile(String id, int seat) { return new GameSession.Profile(id, "Same name", "color-" + seat, seat); }
    private void rejected(String code, Runnable command) {
        try { command.run(); fail("Expected " + code); }
        catch (GameSession.RuleViolation error) { assertEquals(code, error.code()); }
        assertFalse(game.hasStarted());
    }
    @Test public void initializesStableIdentitiesInSeatOrderWithoutMergingNames() {
        game.start("host", List.of(profile("host", 3), profile("guest", 1)));
        GameSession.Snapshot state = game.snapshot(null);
        assertEquals(GameSession.Status.STARTED, state.status());
        assertNotNull(state.gameId()); assertEquals("host", state.hostUserId());
        assertEquals(List.of("guest", "host"), state.turnOrder());
        assertEquals("guest", state.activePlayerId()); assertEquals(1, state.revision());
        for (GameSession.Player player : state.players()) {
            assertEquals(0, player.position()); assertFalse(player.isInJail()); assertEquals(1500, player.balance());
        }
    }
    @Test public void rejectsInvalidRostersWithoutPartialInitialization() {
        rejected("INVALID_PLAYER_COUNT", () -> game.start("a", List.of(profile("a", 1))));
        rejected("INVALID_PLAYER_COUNT", () -> game.start("a", List.of(profile("a", 1), profile("b", 2), profile("c", 3), profile("d", 4), profile("e", 5))));
        rejected("INVALID_ROSTER", () -> game.start("a", List.of(profile("a", 1), profile("a", 2))));
        rejected("INVALID_ROSTER", () -> game.start("a", List.of(profile("a", 1), profile("b", 1))));
        rejected("INVALID_ROSTER", () -> game.start("absent", List.of(profile("a", 1), profile("b", 2))));
        game.start("a", List.of(profile("a", 1), profile("b", 2))); assertTrue(game.hasStarted());
    }
    @Test public void repeatedStartCannotReplaceTheGame() {
        game.start("a", List.of(profile("a", 1), profile("b", 2)));
        GameSession.Snapshot before = game.snapshot(null);
        try { game.start("a", List.of(profile("a", 1), profile("b", 2))); fail(); }
        catch (GameSession.RuleViolation error) { assertEquals("GAME_ALREADY_STARTED", error.code()); }
        assertEquals(before, game.snapshot(null));
    }
    @Test public void snapshotsAreImmutableAndRenamingPreservesGameFields() {
        List<GameSession.Profile> roster = new ArrayList<>(List.of(profile("a", 1), profile("b", 2)));
        game.start("a", roster); roster.clear();
        GameSession.Snapshot before = game.snapshot(null);
        assertThrows(UnsupportedOperationException.class, () -> before.players().clear());
        assertThrows(UnsupportedOperationException.class, () -> before.turnOrder().clear());
        game.rename("a", "New name"); GameSession.Snapshot after = game.snapshot(null);
        assertEquals("Same name", before.players().get(0).displayName());
        assertEquals("New name", after.players().get(0).displayName());
        assertEquals(before.gameId(), after.gameId()); assertEquals(before.turnOrder(), after.turnOrder());
        assertEquals(before.players().get(0).color(), after.players().get(0).color());
        assertEquals(2, after.revision());
        game.rename("a", "New name"); game.rename("unknown", "Name"); assertEquals(after, game.snapshot(null));
    }
    @Test public void resetReturnsToWaitingAndANewStartGetsANewIdentity() {
        game.start("a", List.of(profile("a", 1), profile("b", 2)));
        String original = game.snapshot(null).gameId(); game.reset();
        assertFalse(game.hasStarted()); assertEquals(GameSession.Status.WAITING, game.snapshot("new-host").status());
        assertEquals("new-host", game.snapshot("new-host").hostUserId()); assertTrue(game.snapshot(null).players().isEmpty());
        game.start("a", List.of(profile("a", 1), profile("b", 2))); assertNotEquals(original, game.snapshot(null).gameId());
    }
}
