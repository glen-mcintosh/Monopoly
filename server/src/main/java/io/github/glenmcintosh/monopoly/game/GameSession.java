package io.github.glenmcintosh.monopoly.game;

import java.util.*;

/** In-memory game domain, independent of JSON, sockets, and lobby connection state. */
public final class GameSession {
    public static final int BOARD_SIZE = BoardCatalog.SIZE;
    public static final int STARTING_BALANCE = BoardCatalog.standard().rules().startingBalance();
    public enum Status { WAITING, STARTED }
    public enum Phase { AWAITING_ROLL, RESOLVING_MOVEMENT, RESOLVING_SPACE, AWAITING_END_TURN }
    public enum Action { ROLL_DICE, END_TURN, BUY_PROPERTY, PASS_PROPERTY }
    /** Only a server-side rule resolver may report these outcomes; never accept them from clients. */
    public enum SpaceResolution { PENDING, RESOLVED, EXTRA_ROLL }
    public record Profile(String userId, String displayName, String color, int number) {}
    public record Player(String userId, String displayName, String color, int number,
                         int position, boolean isInJail, int balance, boolean connected) {}
    public record RollResult(String gameId, long turnNumber, String userId, int die1, int die2,
                             int total, int origin, int destination, boolean passedGo) {}
    public record PurchaseDecision(String id, String userId, String spaceId, int spaceIndex, int price) {}
    public record JailEvent(String gameId, long turnNumber, String userId, String kind, int feeAmount, int feePaid, int balanceAfter) {}
    public record Snapshot(String gameId, Status status, String hostUserId, List<Player> players,
                           List<String> turnOrder, String activePlayerId, long revision,
                           Phase phase, long turnNumber, List<Action> availableActions, RollResult lastRoll,
                           String rulesetId, LandingResolver.Landing lastLanding, LandingResolver.Obligation pendingObligation,
                           Map<String, String> ownership, PurchaseDecision pendingPurchase, RentResolver.Payment lastRent, JailEvent lastJail) {
        public Snapshot {
            ownership = Map.copyOf(ownership);
            players = List.copyOf(players);
            turnOrder = List.copyOf(turnOrder);
            availableActions = List.copyOf(availableActions);
        }
    }
    public static final class RuleViolation extends RuntimeException {
        private final String code;
        public RuleViolation(String code, String message) { super(message); this.code = code; }
        public String code() { return code; }
    }
    private final DiceSource dice;
    private final BoardCatalog catalog;
    private final LandingResolver landings;
    private Snapshot state;

    public GameSession() { this(new SecureDiceSource()); }
    public GameSession(DiceSource dice) { this(dice, BoardCatalog.standard(), LandingResolver.ordinary()); }
    public GameSession(DiceSource dice, BoardCatalog catalog, LandingResolver landings) {
        this.dice = Objects.requireNonNull(dice); this.catalog = Objects.requireNonNull(catalog); this.landings = Objects.requireNonNull(landings);
    }

    public synchronized boolean hasStarted() { return state != null; }

    private Snapshot build(String gameId, Status status, String host, List<Player> players,
                                  List<String> order, String active, long revision, Phase phase, long turn, RollResult lastRoll, LandingResolver.Landing lastLanding, LandingResolver.Obligation obligation, Map<String, String> ownership, PurchaseDecision purchase, RentResolver.Payment rent, JailEvent jail) {
        boolean connected = players.stream().anyMatch(p -> p.userId().equals(active) && p.connected());
        List<Action> actions = !connected ? List.of() : phase == Phase.AWAITING_ROLL ? List.of(Action.ROLL_DICE)
            : phase == Phase.AWAITING_END_TURN ? List.of(Action.END_TURN)
            : purchase != null ? (players.stream().filter(p -> p.userId().equals(active)).findFirst().orElseThrow().balance() >= purchase.price()
                ? List.of(Action.BUY_PROPERTY, Action.PASS_PROPERTY) : List.of(Action.PASS_PROPERTY)) : List.of();
        return new Snapshot(gameId, status, host, players, order, active, revision, phase, turn, actions, lastRoll, catalog.rules().id(), lastLanding, obligation, ownership, purchase, rent, jail);
    }

    public synchronized Snapshot snapshot(String lobbyHostUserId) {
        return state == null
            ? build(null, Status.WAITING, lobbyHostUserId, List.of(), List.of(), null, 0, null, 0, null, null, null, Map.of(), null, null, null)
            : state;
    }

    public synchronized void start(String hostUserId, List<Profile> roster) {
        if (hasStarted()) throw new RuleViolation("GAME_ALREADY_STARTED", "The game has already started.");
        if (roster.size() < 2 || roster.size() > 4)
            throw new RuleViolation("INVALID_PLAYER_COUNT", "Start a game with two to four players.");
        Set<String> identities = new HashSet<>();
        Set<Integer> numbers = new HashSet<>();
        for (Profile profile : roster) {
            if (profile == null || profile.userId() == null || profile.userId().isBlank()
                    || profile.displayName() == null || profile.color() == null
                    || profile.number() < 1 || profile.number() > 4
                    || !identities.add(profile.userId()) || !numbers.add(profile.number()))
                throw new RuleViolation("INVALID_ROSTER", "Every player needs a unique identity and seat.");
        }
        if (!identities.contains(hostUserId))
            throw new RuleViolation("INVALID_ROSTER", "The host must belong to the game roster.");
        List<Player> players = roster.stream().sorted(Comparator.comparingInt(Profile::number))
            .map(p -> new Player(p.userId(), p.displayName(), p.color(), p.number(), 0, false, catalog.rules().startingBalance(), true))
            .toList();
        List<String> order = players.stream().map(Player::userId).toList();
        state = build(UUID.randomUUID().toString(), Status.STARTED, hostUserId,
            players, order, order.get(0), 1, Phase.AWAITING_ROLL, 1, null, null, null, Map.of(), null, null, null);
    }

    private void requireTurn(String gameId, long turnNumber, String userId, Phase expected) {
        if (state == null) throw new RuleViolation("GAME_NOT_STARTED", "Start a game before taking a turn.");
        if (!state.gameId().equals(gameId)) throw new RuleViolation("WRONG_GAME", "This action belongs to another game.");
        if (state.turnNumber() != turnNumber) throw new RuleViolation("STALE_TURN", "Refresh game state before taking this action.");
        Player player = state.players().stream().filter(p -> p.userId().equals(userId)).findFirst()
            .orElseThrow(() -> new RuleViolation("NOT_GAME_PLAYER", "Only a game participant can take a turn."));
        if (!state.activePlayerId().equals(userId)) throw new RuleViolation("NOT_YOUR_TURN", "Wait for your turn.");
        if (!player.connected()) throw new RuleViolation("PLAYER_DISCONNECTED", "Reconnect before continuing your turn.");
        if (expected != null && state.phase() != expected) throw new RuleViolation("INVALID_TURN_PHASE", "This action is not available in the current turn phase.");
    }

    private void requireRevision(String gameId, long turnNumber, String userId, long expectedRevision) {
        requireTurn(gameId, turnNumber, userId, null);
        if (state.revision() != expectedRevision)
            throw new RuleViolation("STALE_STATE", "Game state changed. Use the latest snapshot before a new action.");
    }

    public synchronized void rollDice(String gameId, long turnNumber, String userId, long expectedRevision) {
        requireRevision(gameId, turnNumber, userId, expectedRevision);
        rollDice(gameId, turnNumber, userId);
    }

    public synchronized void endTurn(String gameId, long turnNumber, String userId, long expectedRevision) {
        requireRevision(gameId, turnNumber, userId, expectedRevision);
        endTurn(gameId, turnNumber, userId);
    }

    private void transition(String active, Phase phase, long turn) {
        state = build(state.gameId(), state.status(), state.hostUserId(), state.players(), state.turnOrder(),
            active, state.revision() + 1, phase, turn, state.lastRoll(), state.lastLanding(), state.pendingObligation(), state.ownership(), state.pendingPurchase(), state.lastRent(), state.lastJail());
    }

    /** Validate before drawing; publish dice and movement together as one immutable state change. */
    public synchronized void rollDice(String gameId, long turnNumber, String userId) {
        requireTurn(gameId, turnNumber, userId, Phase.AWAITING_ROLL);
        DiceSource.Roll rolled;
        try { rolled = Objects.requireNonNull(dice.roll()); }
        catch (RuntimeException failure) {
            throw new RuleViolation("DICE_UNAVAILABLE", "Unable to roll dice. Try again without changing your turn.");
        }
        Player player = state.players().stream().filter(p -> p.userId().equals(userId)).findFirst().orElseThrow();
        int distance = player.position() + rolled.total();
        int destination = distance % BOARD_SIZE;
        RollResult result = new RollResult(gameId, turnNumber, userId, rolled.die1(), rolled.die2(),
            rolled.total(), player.position(), destination, distance >= BOARD_SIZE);
        LandingResolver.Outcome outcome;
        RentResolver.Outcome rent = null;
        PurchaseDecision purchase = null;
        LandingResolver.Landing landing;
        LandingResolver.Obligation obligation;
        int balance;
        try {
            outcome = Objects.requireNonNull(landings.resolve(catalog, result, player));
            balance = outcome.landing() == null ? player.balance() : outcome.landing().balanceAfter();
            landing = outcome.landing();
            obligation = outcome.obligation();
            if (landing != null && landing.kind() == LandingResolver.Kind.PURCHASES_DEFERRED) {
                BoardCatalog.Space space = catalog.at(destination);
                String owner = state.ownership().get(space.id());
                if (owner == null) {
                    purchase = new PurchaseDecision(UUID.randomUUID().toString(), userId, space.id(), destination, space.purchasePrice());
                    landing = landingWith(landing, LandingResolver.Kind.PURCHASE_PENDING, balance);
                } else if (owner.equals(userId)) landing = landingWith(landing, LandingResolver.Kind.PROPERTY_OWNED, balance);
                else {
                    Player creditor = state.players().stream().filter(p -> p.userId().equals(owner)).findFirst().orElseThrow();
                    rent = RentResolver.resolve(catalog, result, state.ownership(), creditor, balance);
                    balance = rent.payerBalance(); obligation = rent.obligation();
                    landing = landingWith(landing, obligation == null ? LandingResolver.Kind.RENT_PAID : LandingResolver.Kind.RENT_PENDING, balance);
                }
            }
        } catch (ArithmeticException overflow) {
            throw new RuleViolation("BALANCE_LIMIT", "This landing would exceed the supported currency range.");
        }
        if (balance < 0) throw new IllegalStateException("Invalid landing balance");
        boolean sentToJail = landing != null && landing.kind() == LandingResolver.Kind.SENT_TO_JAIL;
        int finalPosition = sentToJail ? 10 : destination;
        JailEvent jail = sentToJail ? new JailEvent(gameId, turnNumber, userId, "SENT_TO_JAIL", catalog.rules().jailReleaseFee(), 0, balance) : state.lastJail();
        int payerBalance = balance;
        RentResolver.Outcome acceptedRent = rent;
        List<Player> players = state.players().stream().map(p -> p.userId().equals(userId)
            ? new Player(p.userId(), p.displayName(), p.color(), p.number(), finalPosition, sentToJail || p.isInJail(), payerBalance, p.connected())
            : acceptedRent != null && p.userId().equals(acceptedRent.payment().creditorUserId())
                ? new Player(p.userId(), p.displayName(), p.color(), p.number(), p.position(), p.isInJail(), acceptedRent.creditorBalance(), p.connected()) : p).toList();
        // Commit movement, salary, rent/tax, both balances and completion as one immutable revision.
        state = build(state.gameId(), state.status(), state.hostUserId(), players, state.turnOrder(),
            userId, state.revision() + 1, outcome.complete() && purchase == null && obligation == null ? Phase.AWAITING_END_TURN : Phase.RESOLVING_SPACE, turnNumber,
            result, landing, obligation, state.ownership(), purchase, rent == null ? null : rent.payment(), jail);
    }

    private static LandingResolver.Landing landingWith(LandingResolver.Landing landing, LandingResolver.Kind kind, int balance) {
        return new LandingResolver.Landing(landing.gameId(), landing.turnNumber(), landing.userId(), landing.spaceId(), landing.spaceIndex(),
            kind, landing.salaryAwarded(), landing.taxPaid(), landing.balanceBefore(), balance);
    }

    public synchronized void decidePurchase(String gameId, long turnNumber, String userId, long expectedRevision,
                                             String decisionId, String spaceId, boolean buy) {
        requireRevision(gameId, turnNumber, userId, expectedRevision);
        requireTurn(gameId, turnNumber, userId, Phase.RESOLVING_SPACE);
        PurchaseDecision decision = state.pendingPurchase();
        if (decision == null || !decision.id().equals(decisionId) || !decision.spaceId().equals(spaceId) || !decision.userId().equals(userId))
            throw new RuleViolation("STALE_DECISION", "This purchase decision is no longer available.");
        if (state.ownership().containsKey(spaceId)) throw new RuleViolation("PROPERTY_OWNED", "This property already has an owner.");
        Player player = state.players().stream().filter(p -> p.userId().equals(userId)).findFirst().orElseThrow();
        int price = catalog.byId(spaceId).purchasePrice();
        if (buy && player.balance() < price) throw new RuleViolation("INSUFFICIENT_FUNDS", "There is not enough cash to buy this property. You can Pass.");
        int balance = buy ? Math.subtractExact(player.balance(), price) : player.balance();
        Map<String, String> ownership = new LinkedHashMap<>(state.ownership());
        if (buy) ownership.put(spaceId, userId);
        List<Player> players = state.players().stream().map(p -> p.userId().equals(userId)
            ? new Player(p.userId(), p.displayName(), p.color(), p.number(), p.position(), p.isInJail(), balance, p.connected()) : p).toList();
        state = build(state.gameId(), state.status(), state.hostUserId(), players, state.turnOrder(), userId, state.revision() + 1,
            Phase.AWAITING_END_TURN, turnNumber, state.lastRoll(), landingWith(state.lastLanding(), buy ? LandingResolver.Kind.PURCHASED : LandingResolver.Kind.PASSED, balance),
            state.pendingObligation(), ownership, null, state.lastRent(), state.lastJail());
    }

    /** Internal hook for future asynchronous rule processors; clients use atomic rollDice instead. */
    public synchronized void beginRoll(String gameId, long turnNumber, String userId) {
        requireTurn(gameId, turnNumber, userId, Phase.AWAITING_ROLL);
        transition(userId, Phase.RESOLVING_MOVEMENT, turnNumber);
    }

    /** Called by the authoritative movement processor, never by an animation acknowledgement. */
    public synchronized void movementCompleted(String gameId, long turnNumber, String userId) {
        requireTurn(gameId, turnNumber, userId, Phase.RESOLVING_MOVEMENT);
        transition(userId, Phase.RESOLVING_SPACE, turnNumber);
    }

    /** Purchases/Jail/cards can leave resolution pending; future doubles rules may grant another roll. */
    public synchronized void resolveSpace(String gameId, long turnNumber, String userId, SpaceResolution resolution) {
        requireTurn(gameId, turnNumber, userId, Phase.RESOLVING_SPACE);
        Objects.requireNonNull(resolution);
        if (state.pendingPurchase() != null && resolution != SpaceResolution.PENDING)
            throw new RuleViolation("PURCHASE_PENDING", "Choose Buy or Pass before completing this turn.");
        if (state.pendingObligation() != null && resolution != SpaceResolution.PENDING)
            throw new RuleViolation("PAYMENT_PENDING", "The mandatory payment must be settled before completing this turn.");
        if (resolution == SpaceResolution.PENDING) return;
        transition(userId, resolution == SpaceResolution.EXTRA_ROLL ? Phase.AWAITING_ROLL : Phase.AWAITING_END_TURN, turnNumber);
    }

    public synchronized void endTurn(String gameId, long turnNumber, String userId) {
        requireTurn(gameId, turnNumber, userId, Phase.AWAITING_END_TURN);
        int next = (state.turnOrder().indexOf(userId) + 1) % state.turnOrder().size();
        transition(state.turnOrder().get(next), Phase.AWAITING_ROLL, Math.addExact(turnNumber, 1));
        state = prepareJailRelease(state);
    }

    public synchronized void rename(String userId, String displayName) {
        Objects.requireNonNull(displayName);
        if (state == null || state.players().stream().noneMatch(p -> p.userId().equals(userId)
                && !p.displayName().equals(displayName))) return;
        List<Player> players = state.players().stream().map(p -> p.userId().equals(userId)
            ? new Player(p.userId(), displayName, p.color(), p.number(), p.position(), p.isInJail(), p.balance(), p.connected()) : p).toList();
        state = build(state.gameId(), state.status(), state.hostUserId(), players,
            state.turnOrder(), state.activePlayerId(), state.revision() + 1, state.phase(), state.turnNumber(), state.lastRoll(), state.lastLanding(), state.pendingObligation(), state.ownership(), state.pendingPurchase(), state.lastRent(), state.lastJail());
    }

    public synchronized void setConnected(String userId, boolean connected) {
        if (state == null || state.players().stream().noneMatch(p -> p.userId().equals(userId) && p.connected() != connected)) return;
        List<Player> players = state.players().stream().map(p -> p.userId().equals(userId)
            ? new Player(p.userId(), p.displayName(), p.color(), p.number(), p.position(), p.isInJail(), p.balance(), connected) : p).toList();
        state = build(state.gameId(), state.status(), state.hostUserId(), players,
            state.turnOrder(), state.activePlayerId(), state.revision() + 1, state.phase(), state.turnNumber(), state.lastRoll(), state.lastLanding(), state.pendingObligation(), state.ownership(), state.pendingPurchase(), state.lastRent(), state.lastJail());
        state = prepareJailRelease(state);
    }

    /** Called only while holding the session lock; activation/connectivity and fee publish together. */
    private Snapshot prepareJailRelease(Snapshot next) {
        if (next.phase() != Phase.AWAITING_ROLL || next.pendingObligation() != null) return next;
        Player active = next.players().stream().filter(p -> p.userId().equals(next.activePlayerId())).findFirst().orElseThrow();
        if (!active.isInJail() || !active.connected()) return next;
        int fee = catalog.rules().jailReleaseFee();
        boolean paid = active.balance() >= fee;
        int balance = paid ? Math.subtractExact(active.balance(), fee) : active.balance();
        var players = next.players().stream().map(p -> p.userId().equals(active.userId())
            ? new Player(p.userId(), p.displayName(), p.color(), p.number(), 10, !paid, balance, p.connected()) : p).toList();
        var obligation = paid ? null : new LandingResolver.Obligation(UUID.randomUUID().toString(), active.userId(), "BANK", null, "JAIL_RELEASE", catalog.at(10).id(), fee);
        var event = new JailEvent(next.gameId(), next.turnNumber(), active.userId(), paid ? "RELEASED" : "PAYMENT_PENDING", fee, paid ? fee : 0, balance);
        return build(next.gameId(), next.status(), next.hostUserId(), players, next.turnOrder(), next.activePlayerId(), next.revision(),
            paid ? Phase.AWAITING_ROLL : Phase.RESOLVING_SPACE, next.turnNumber(), next.lastRoll(), next.lastLanding(), obligation,
            next.ownership(), next.pendingPurchase(), next.lastRent(), event);
    }

    public synchronized void reset() { state = null; }
}
