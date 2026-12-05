package io.github.glenmcintosh.monopoly.game;

import org.junit.Test;
import static org.junit.Assert.*;
import java.util.*;
import java.nio.file.*;
import java.util.regex.*;

public class DiceMovementTest {
    private static class FixedDice implements DiceSource {
        int first = 2, second = 3, calls;
        public Roll roll() { calls++; return new Roll(first, second); }
    }
    private final FixedDice dice = new FixedDice();
    private final GameSession game = FoundationSessions.create(dice);
    private GameSession.Snapshot state() { return game.snapshot(null); }
    private void start() {
        game.start("a", List.of(new GameSession.Profile("a", "Alex", "red", 1), new GameSession.Profile("b", "Alex", "blue", 2)));
    }
    private void roll() { game.rollDice(state().gameId(), state().turnNumber(), state().activePlayerId()); }
    private void finish() {
        game.resolveSpace(state().gameId(), state().turnNumber(), state().activePlayerId(), GameSession.SpaceResolution.RESOLVED);
        game.endTurn(state().gameId(), state().turnNumber(), state().activePlayerId());
    }
    private void reach36() {
        dice.first = 6; dice.second = 6;
        for (int i = 0; i < 3; i++) { roll(); finish(); roll(); finish(); }
        assertEquals(36, state().players().get(0).position());
    }
    private void reject(String code, Runnable action) {
        GameSession.Snapshot before = state(); int calls = dice.calls;
        assertEquals(code, assertThrows(GameSession.RuleViolation.class, action::run).code());
        assertEquals(before, state()); assertEquals(calls, dice.calls);
    }
    @Test public void preservesBothDiceAndMovesOnlyTheActivePlayerInOneRevision() {
        start(); GameSession.Snapshot before = state(); roll(); GameSession.Snapshot after = state();
        GameSession.RollResult result = after.lastRoll();
        assertEquals(2, result.die1()); assertEquals(3, result.die2()); assertEquals(5, result.total());
        assertEquals(0, result.origin()); assertEquals(5, result.destination()); assertFalse(result.passedGo());
        assertEquals("a", result.userId()); assertEquals(before.gameId(), result.gameId()); assertEquals(1, result.turnNumber());
        assertEquals(5, after.players().get(0).position()); assertEquals(before.players().get(1), after.players().get(1));
        assertEquals(before.revision() + 1, after.revision()); assertEquals(GameSession.Phase.RESOLVING_SPACE, after.phase());
        assertTrue(after.availableActions().isEmpty()); assertNull(before.lastRoll()); assertEquals(0, before.players().get(0).position());
        assertEquals(before.players().get(0).balance(), after.players().get(0).balance());
    }
    @Test public void allThirtySixValidOutcomesHaveExactDestinations() {
        for (int first = 1; first <= 6; first++) for (int second = 1; second <= 6; second++) {
            game.reset(); start(); dice.first = first; dice.second = second; roll();
            assertEquals(first + second, state().lastRoll().destination());
            assertEquals(first, state().lastRoll().die1()); assertEquals(second, state().lastRoll().die2());
        }
    }
    @Test public void wrapsExactlyOntoGoWithoutAwardingSalary() {
        start(); reach36(); dice.first = 2; dice.second = 2; roll();
        assertEquals(36, state().lastRoll().origin()); assertEquals(0, state().lastRoll().destination());
        assertTrue(state().lastRoll().passedGo()); assertEquals(1500, state().players().get(0).balance());
    }
    @Test public void wrapsFromTheLastSpaceAndReportsTheOriginalPosition() {
        start(); reach36(); dice.first = 1; dice.second = 2; roll(); finish(); roll(); finish();
        dice.first = 1; dice.second = 1; roll();
        assertEquals(39, state().lastRoll().origin()); assertEquals(1, state().lastRoll().destination()); assertTrue(state().lastRoll().passedGo());
    }
    @Test public void jailAndOtherLandingEffectsAreNotSilentlyAppliedOrResolved() {
        start(); dice.first = 6; dice.second = 6;
        for (int i = 0; i < 2; i++) { roll(); finish(); roll(); finish(); }
        dice.first = 3; dice.second = 3; roll();
        assertEquals(30, state().lastRoll().destination()); assertEquals(30, state().players().get(0).position());
        assertFalse(state().players().get(0).isInJail()); assertEquals(GameSession.Phase.RESOLVING_SPACE, state().phase());
        reject("INVALID_TURN_PHASE", () -> game.endTurn(state().gameId(), state().turnNumber(), "a"));
    }
    @Test public void invalidRepeatedAndOutOfTurnRequestsNeverConsumeDice() {
        reject("GAME_NOT_STARTED", () -> game.rollDice("missing", 1, "a")); start(); String id = state().gameId();
        reject("WRONG_GAME", () -> game.rollDice("other", 1, "a"));
        reject("STALE_TURN", () -> game.rollDice(id, 2, "a"));
        reject("NOT_YOUR_TURN", () -> game.rollDice(id, 1, "b"));
        roll(); reject("INVALID_TURN_PHASE", () -> game.rollDice(id, 1, "a"));
        finish(); roll(); finish(); reject("STALE_TURN", () -> game.rollDice(id, 1, "a"));
    }
    @Test public void disconnectedPlayerCannotRollButCanResumeAfterReconnect() {
        start(); game.setConnected("a", false);
        reject("PLAYER_DISCONNECTED", () -> game.rollDice(state().gameId(), 1, "a"));
        game.setConnected("a", true); roll(); assertEquals(1, dice.calls);
        GameSession.RollResult result = state().lastRoll(); game.setConnected("a", false); game.setConnected("a", true); game.rename("a", "Renamed");
        assertEquals(result, state().lastRoll()); reject("INVALID_TURN_PHASE", () -> game.rollDice(state().gameId(), 1, "a"));
    }
    @Test public void futureServerGrantedExtraRollUsesTheNewOriginInTheSameTurn() {
        start(); roll(); GameSession.RollResult before = state().lastRoll();
        game.resolveSpace(state().gameId(), 1, "a", GameSession.SpaceResolution.EXTRA_ROLL); roll();
        assertEquals(1, state().turnNumber()); assertEquals(before.destination(), state().lastRoll().origin());
        assertEquals(10, state().lastRoll().destination()); assertEquals(2, dice.calls);
    }
    @Test public void unavailableOrInvalidDiceLeaveTheEntireSnapshotUnchanged() {
        for (DiceSource source : List.<DiceSource>of(() -> null, () -> { throw new IllegalStateException(); }, () -> new DiceSource.Roll(0, 7))) {
            GameSession faulty = FoundationSessions.create(source);
            faulty.start("a", List.of(new GameSession.Profile("a", "A", "red", 1), new GameSession.Profile("b", "B", "blue", 2)));
            GameSession.Snapshot before = faulty.snapshot(null);
            assertEquals("DICE_UNAVAILABLE", assertThrows(GameSession.RuleViolation.class, () -> faulty.rollDice(before.gameId(), 1, "a")).code());
            assertEquals(before, faulty.snapshot(null));
        }
    }
    @Test public void resetClearsTheLastRollAndOldGameCommandsCannotAffectTheNewGame() {
        start(); String oldId = state().gameId(); roll(); game.reset(); assertNull(state().lastRoll()); start();
        assertNull(state().lastRoll()); reject("WRONG_GAME", () -> game.rollDice(oldId, 1, "a"));
    }
    @Test public void invalidDieValuesAreRejectedAtTheSourceBoundary() {
        for (int invalid : List.of(-1, 0, 7, Integer.MAX_VALUE)) {
            assertThrows(IllegalArgumentException.class, () -> new DiceSource.Roll(invalid, 1));
            assertThrows(IllegalArgumentException.class, () -> new DiceSource.Roll(1, invalid));
        }
    }
    @Test public void boardIndexContractMatchesTheClientConfiguration() throws Exception {
        Path config = Path.of(System.getProperty("basedir", ".")).resolve("../client/src/board/BoardConfig.jsx").normalize();
        Matcher names = Pattern.compile("\\bname:\\s*\"([^\"]+)\"").matcher(Files.readString(config));
        List<String> spaces = new ArrayList<>(); while (names.find()) spaces.add(names.group(1));
        assertEquals(GameSession.BOARD_SIZE, spaces.size()); assertEquals("GO", spaces.get(0));
        assertEquals("Just Visiting", spaces.get(10)); assertEquals("Free Parking", spaces.get(20)); assertEquals("Go to Jail", spaces.get(30));
    }
}
