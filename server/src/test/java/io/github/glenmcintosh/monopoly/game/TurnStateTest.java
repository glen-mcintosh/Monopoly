package io.github.glenmcintosh.monopoly.game;

import org.junit.Test;
import static org.junit.Assert.*;
import java.util.*;

public class TurnStateTest {
    private final GameSession game = new GameSession();
    private GameSession.Snapshot state() { return game.snapshot(null); }
    private void start(int players) {
        List<GameSession.Profile> roster = new ArrayList<>();
        for (int i = 1; i <= players; i++) roster.add(new GameSession.Profile("p" + i, "Alex", "color-" + i, i));
        game.start("p1", roster);
    }
    private void reject(String code, Runnable command) {
        GameSession.Snapshot before = state();
        GameSession.RuleViolation error = assertThrows(GameSession.RuleViolation.class, command::run);
        assertEquals(code, error.code()); assertEquals(before, state());
    }
    private void roll() { game.beginRoll(state().gameId(), state().turnNumber(), state().activePlayerId()); }
    private void movement() { game.movementCompleted(state().gameId(), state().turnNumber(), state().activePlayerId()); }
    private void resolve(GameSession.SpaceResolution outcome) { game.resolveSpace(state().gameId(), state().turnNumber(), state().activePlayerId(), outcome); }
    private void end() { game.endTurn(state().gameId(), state().turnNumber(), state().activePlayerId()); }

    @Test public void publishesExplicitPhasesAndActionsForACompleteTurn() {
        start(2); List<GameSession.Player> initialPlayers = state().players();
        assertEquals(GameSession.Phase.AWAITING_ROLL, state().phase());
        assertEquals(List.of(GameSession.Action.ROLL_DICE), state().availableActions());
        assertEquals(1, state().turnNumber());
        roll(); assertEquals(GameSession.Phase.RESOLVING_MOVEMENT, state().phase()); assertTrue(state().availableActions().isEmpty());
        movement(); assertEquals(GameSession.Phase.RESOLVING_SPACE, state().phase()); assertTrue(state().availableActions().isEmpty());
        resolve(GameSession.SpaceResolution.RESOLVED);
        assertEquals(GameSession.Phase.AWAITING_END_TURN, state().phase()); assertEquals(List.of(GameSession.Action.END_TURN), state().availableActions());
        end(); assertEquals("p2", state().activePlayerId()); assertEquals(2, state().turnNumber());
        assertEquals(GameSession.Phase.AWAITING_ROLL, state().phase()); assertEquals(5, state().revision());
        assertEquals(initialPlayers, state().players());
    }
    @Test public void fixedRosterWrapsForTwoThreeAndFourPlayers() {
        for (int count : List.of(2, 3, 4)) {
            game.reset(); start(count);
            for (int turn = 1; turn <= count * 2; turn++) {
                assertEquals("p" + ((turn - 1) % count + 1), state().activePlayerId());
                assertEquals(turn, state().turnNumber()); roll(); movement(); resolve(GameSession.SpaceResolution.RESOLVED); end();
            }
            assertEquals("p1", state().activePlayerId()); assertEquals(count * 2 + 1, state().turnNumber());
        }
    }
    @Test public void rejectsPrematureEndAndSkippedOrRepeatedTransitions() {
        start(2); String id = state().gameId();
        reject("INVALID_TURN_PHASE", () -> game.endTurn(id, 1, "p1"));
        reject("INVALID_TURN_PHASE", () -> game.movementCompleted(id, 1, "p1"));
        reject("INVALID_TURN_PHASE", () -> game.resolveSpace(id, 1, "p1", GameSession.SpaceResolution.RESOLVED));
        roll(); reject("INVALID_TURN_PHASE", () -> game.beginRoll(id, 1, "p1"));
        reject("INVALID_TURN_PHASE", () -> game.endTurn(id, 1, "p1"));
        movement(); reject("INVALID_TURN_PHASE", () -> game.movementCompleted(id, 1, "p1"));
        reject("INVALID_TURN_PHASE", () -> game.endTurn(id, 1, "p1"));
        resolve(GameSession.SpaceResolution.RESOLVED);
        reject("INVALID_TURN_PHASE", () -> game.beginRoll(id, 1, "p1"));
        reject("INVALID_TURN_PHASE", () -> game.resolveSpace(id, 1, "p1", GameSession.SpaceResolution.RESOLVED));
    }
    @Test public void validatesGameTurnAndParticipantBeforeApplyingAnyAction() {
        reject("GAME_NOT_STARTED", () -> game.beginRoll("missing", 1, "p1"));
        start(2); String id = state().gameId();
        reject("WRONG_GAME", () -> game.beginRoll("other", 1, "p1"));
        reject("STALE_TURN", () -> game.beginRoll(id, 2, "p1"));
        reject("NOT_GAME_PLAYER", () -> game.beginRoll(id, 1, "unknown"));
        reject("NOT_YOUR_TURN", () -> game.beginRoll(id, 1, "p2"));
        roll(); movement(); resolve(GameSession.SpaceResolution.RESOLVED);
        reject("NOT_YOUR_TURN", () -> game.endTurn(id, 1, "p2"));
        end(); reject("STALE_TURN", () -> game.endTurn(id, 1, "p1"));
    }
    @Test public void unresolvedLandingCannotBeSilentlyCompletedByTheClient() {
        start(2); roll(); movement(); GameSession.Snapshot before = state();
        resolve(GameSession.SpaceResolution.PENDING); assertEquals(before, state());
        reject("INVALID_TURN_PHASE", () -> game.endTurn(state().gameId(), 1, "p1"));
        resolve(GameSession.SpaceResolution.RESOLVED); end(); assertEquals("p2", state().activePlayerId());
    }
    @Test public void serverGrantedExtraRollKeepsTheSamePlayerAndTurn() {
        start(2); roll(); movement(); resolve(GameSession.SpaceResolution.EXTRA_ROLL);
        assertEquals("p1", state().activePlayerId()); assertEquals(1, state().turnNumber());
        assertEquals(List.of(GameSession.Action.ROLL_DICE), state().availableActions());
        reject("INVALID_TURN_PHASE", () -> game.endTurn(state().gameId(), 1, "p1"));
        roll(); movement(); resolve(GameSession.SpaceResolution.RESOLVED); end(); assertEquals(2, state().turnNumber());
    }
    @Test public void disconnectedActivePlayerPausesWithoutLosingPhaseOrMembership() {
        start(2); roll(); movement(); GameSession.Snapshot before = state();
        game.setConnected("p1", false);
        assertEquals(before.activePlayerId(), state().activePlayerId()); assertEquals(before.phase(), state().phase());
        assertEquals(before.turnOrder(), state().turnOrder()); assertTrue(state().availableActions().isEmpty());
        reject("PLAYER_DISCONNECTED", () -> game.resolveSpace(state().gameId(), 1, "p1", GameSession.SpaceResolution.RESOLVED));
        game.setConnected("p1", true); resolve(GameSession.SpaceResolution.RESOLVED);
        assertEquals(List.of(GameSession.Action.END_TURN), state().availableActions());
        game.rename("p1", "New name"); assertEquals(GameSession.Phase.AWAITING_END_TURN, state().phase());
        assertEquals(1, state().turnNumber()); end();
    }
    @Test public void turnOrderDoesNotSkipADisconnectedNextPlayer() {
        start(2); game.setConnected("p2", false);
        assertEquals(List.of(GameSession.Action.ROLL_DICE), state().availableActions());
        roll(); movement(); resolve(GameSession.SpaceResolution.RESOLVED); end();
        assertEquals("p2", state().activePlayerId()); assertTrue(state().availableActions().isEmpty());
        game.setConnected("p2", true); assertEquals(List.of(GameSession.Action.ROLL_DICE), state().availableActions());
    }
    @Test public void waitingAndResetHaveNoTurnOrLegalActions() {
        assertNull(state().phase()); assertEquals(0, state().turnNumber()); assertTrue(state().availableActions().isEmpty());
        start(2); assertThrows(UnsupportedOperationException.class, () -> state().availableActions().clear());
        game.reset(); assertNull(state().activePlayerId()); assertNull(state().phase()); assertEquals(0, state().turnNumber());
    }
}
