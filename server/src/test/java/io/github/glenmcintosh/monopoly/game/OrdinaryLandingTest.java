package io.github.glenmcintosh.monopoly.game;

import com.google.gson.*;
import org.junit.Test;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.junit.Assert.*;

/** Production constructors/policy, unlike FoundationSessions' explicit pending fixture. */
public class OrdinaryLandingTest {
    private BoardCatalog catalog(int balance) throws Exception {
        try (InputStream stream = BoardCatalog.class.getResourceAsStream(BoardCatalog.RESOURCE)) {
            JsonObject data = JsonParser.parseReader(new InputStreamReader(stream, StandardCharsets.UTF_8)).getAsJsonObject();
            data.getAsJsonObject("rules").addProperty("startingBalance", balance);
            return BoardCatalog.read(new StringReader(data.toString()));
        }
    }
    private GameSession game(int balance, DiceSource dice) throws Exception {
        GameSession game = new GameSession(dice, catalog(balance), LandingResolver.ordinary());
        game.start("a", List.of(new GameSession.Profile("a", "Alex", "red", 1), new GameSession.Profile("b", "Alex", "blue", 2)));
        return game;
    }
    private GameSession.Snapshot state(GameSession game) { return game.snapshot(null); }
    private void roll(GameSession game) {
        var s = state(game); game.rollDice(s.gameId(), s.turnNumber(), s.activePlayerId(), s.revision());
    }
    private void pass(GameSession game) {
        var s = state(game); var decision = s.pendingPurchase();
        if (decision != null) game.decidePurchase(s.gameId(), s.turnNumber(), s.activePlayerId(), s.revision(), decision.id(), decision.spaceId(), false);
    }
    private void end(GameSession game) {
        pass(game);
        var s = state(game); game.endTurn(s.gameId(), s.turnNumber(), s.activePlayerId(), s.revision());
    }
    private GameSession approachGo(int balance, DiceSource.Roll finalRoll) throws Exception {
        Deque<DiceSource.Roll> script = new ArrayDeque<>(Collections.nCopies(6, new DiceSource.Roll(6, 6))); script.add(finalRoll);
        GameSession game = game(balance, script::removeFirst);
        for (int i = 0; i < 6; i++) { roll(game); end(game); }
        assertEquals(36, state(game).players().get(0).position()); return game;
    }
    @Test public void everyCatalogSpaceHasAnExplicitProductionOutcome() {
        BoardCatalog catalog = BoardCatalog.standard();
        for (BoardCatalog.Space space : catalog.spaces()) {
            int origin = (space.index() + 38) % 40;
            var player = new GameSession.Player("a", "Alex", "red", 1, origin, false, 1500, true);
            var roll = new GameSession.RollResult("g", 1, "a", 1, 1, 2, origin, space.index(), origin + 2 >= 40);
            var outcome = LandingResolver.ordinary().resolve(catalog, roll, player);
            assertTrue(outcome.complete()); assertNull(outcome.obligation());
            assertEquals(space.id(), outcome.landing().spaceId()); assertEquals(space.index(), outcome.landing().spaceIndex());
            assertTrue(outcome.landing().balanceAfter() >= 0);
            var expected = switch (space.type()) {
                case STREET, RAILROAD, UTILITY -> LandingResolver.Kind.PURCHASES_DEFERRED;
                case CHANCE, COMMUNITY_CHEST -> LandingResolver.Kind.CARDS_DEFERRED;
                case TAX -> LandingResolver.Kind.TAX_PAID;
                case GO_TO_JAIL -> LandingResolver.Kind.JAIL_DEFERRED;
                default -> LandingResolver.Kind.NEUTRAL;
            };
            assertEquals(expected, outcome.landing().kind());
        }
    }
    @Test public void taxMovementAndCashCommitTogetherWithOneRevision() throws Exception {
        GameSession game = game(1500, () -> new DiceSource.Roll(2, 2)); var before = state(game); roll(game); var after = state(game);
        assertEquals(before.revision() + 1, after.revision()); assertEquals(4, after.players().get(0).position());
        assertEquals(1300, after.players().get(0).balance()); assertEquals(200, after.lastLanding().taxPaid());
        assertEquals(GameSession.Phase.AWAITING_END_TURN, after.phase()); assertEquals(List.of(GameSession.Action.END_TURN), after.availableActions());
        assertNull(after.pendingObligation()); assertEquals("FIRST_PLAYABLE_V1", after.rulesetId());
        assertThrows(GameSession.RuleViolation.class, () -> roll(game)); assertEquals(after, state(game));
    }
    @Test public void exactGoAndCrossingGoEachAwardSalaryOnce() throws Exception {
        for (DiceSource.Roll dice : List.of(new DiceSource.Roll(2, 2), new DiceSource.Roll(6, 6))) {
            GameSession game = approachGo(1500, dice); long revision = state(game).revision(); roll(game);
            assertEquals(dice.total() == 4 ? 0 : 8, state(game).players().get(0).position());
            assertEquals(1700, state(game).players().get(0).balance()); assertEquals(200, state(game).lastLanding().salaryAwarded());
            assertEquals(revision + 1, state(game).revision()); var accepted = state(game);
            assertThrows(GameSession.RuleViolation.class, () -> roll(game)); assertEquals(accepted, state(game));
        }
    }
    @Test public void crossingSalaryCanFundATaxInTheSameAtomicLanding() throws Exception {
        GameSession game = approachGo(100, new DiceSource.Roll(4, 4)); roll(game);
        assertEquals(4, state(game).players().get(0).position()); assertEquals(100, state(game).players().get(0).balance());
        assertEquals(200, state(game).lastLanding().salaryAwarded()); assertEquals(200, state(game).lastLanding().taxPaid());
        assertNull(state(game).pendingObligation()); assertEquals(GameSession.Phase.AWAITING_END_TURN, state(game).phase());
    }
    @Test public void exactCashPaysTaxWithoutNegativeBalance() throws Exception {
        GameSession game = game(200, () -> new DiceSource.Roll(2, 2)); roll(game);
        assertEquals(0, state(game).players().get(0).balance()); assertNull(state(game).pendingObligation()); end(game);
        assertEquals("b", state(game).activePlayerId());
    }
    @Test public void insufficientCashCreatesAnUnforgivenPersistentBankObligation() throws Exception {
        GameSession game = game(100, () -> new DiceSource.Roll(2, 2)); roll(game); var blocked = state(game);
        assertEquals(100, blocked.players().get(0).balance()); assertEquals(0, blocked.lastLanding().taxPaid());
        assertEquals(200, blocked.pendingObligation().amount()); assertEquals("BANK", blocked.pendingObligation().creditorType());
        assertNull(blocked.pendingObligation().creditorUserId()); assertEquals("a", blocked.pendingObligation().debtorUserId());
        assertEquals(GameSession.Phase.RESOLVING_SPACE, blocked.phase()); assertTrue(blocked.availableActions().isEmpty());
        assertThrows(GameSession.RuleViolation.class, () -> end(game)); assertThrows(GameSession.RuleViolation.class, () -> roll(game));
        for (var resolution : List.of(GameSession.SpaceResolution.RESOLVED, GameSession.SpaceResolution.EXTRA_ROLL)) {
            var failure = assertThrows(GameSession.RuleViolation.class, () -> game.resolveSpace(blocked.gameId(), 1, "a", resolution));
            assertEquals("PAYMENT_PENDING", failure.code()); assertEquals(blocked, state(game));
        }
        game.rename("a", "Renamed"); game.setConnected("a", false); game.setConnected("a", true);
        assertEquals(blocked.pendingObligation(), state(game).pendingObligation()); assertEquals(blocked.lastLanding(), state(game).lastLanding());
        game.reset(); assertNull(state(game).pendingObligation()); assertNull(state(game).lastLanding());
    }
    @Test public void doublesStillAllowEndTurnInsteadOfAnotherRollInThisRuleset() throws Exception {
        GameSession game = game(1500, () -> new DiceSource.Roll(3, 3)); roll(game); pass(game);
        assertEquals(GameSession.Phase.AWAITING_END_TURN, state(game).phase());
        assertEquals(List.of(GameSession.Action.END_TURN), state(game).availableActions()); end(game); assertEquals("b", state(game).activePlayerId());
    }
    @Test public void ordinaryRoundsWrapThroughTheRealResolverForTwoThreeAndFourPlayers() {
        for (int count : List.of(2, 3, 4)) {
            GameSession game = new GameSession(() -> new DiceSource.Roll(6, 6));
            List<GameSession.Profile> roster = new ArrayList<>();
            for (int i = 1; i <= count; i++) roster.add(new GameSession.Profile("p" + i, "Alex", "color" + i, i));
            game.start("p1", roster);
            for (int turn = 0; turn < count * 4; turn++) { roll(game); pass(game); assertEquals(GameSession.Phase.AWAITING_END_TURN, state(game).phase()); end(game); }
            assertEquals("p1", state(game).activePlayerId()); assertEquals(count * 4 + 1, state(game).turnNumber());
            for (var player : state(game).players()) { assertEquals(8, player.position()); assertEquals(1700, player.balance()); }
        }
    }
    @Test public void monetaryOverflowRejectsBeforeAnyStateIsCommitted() throws Exception {
        GameSession game = approachGo(Integer.MAX_VALUE, new DiceSource.Roll(6, 6)); var before = state(game);
        assertEquals("BALANCE_LIMIT", assertThrows(GameSession.RuleViolation.class, () -> roll(game)).code()); assertEquals(before, state(game));
    }
}
