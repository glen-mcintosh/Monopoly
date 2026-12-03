package io.github.glenmcintosh.monopoly.game;

import java.util.*;

/** In-memory game domain, independent of JSON, sockets, and lobby connection state. */
public final class GameSession {
    public static final int STARTING_BALANCE = 1500;
    public enum Status { WAITING, STARTED }
    public record Profile(String userId, String displayName, String color, int number) {}
    public record Player(String userId, String displayName, String color, int number,
                         int position, boolean isInJail, int balance) {}
    public record Snapshot(String gameId, Status status, String hostUserId, List<Player> players,
                           List<String> turnOrder, String activePlayerId, long revision) {
        public Snapshot {
            players = List.copyOf(players);
            turnOrder = List.copyOf(turnOrder);
        }
    }
    public static final class RuleViolation extends RuntimeException {
        private final String code;
        public RuleViolation(String code, String message) { super(message); this.code = code; }
        public String code() { return code; }
    }
    private Snapshot state;

    public synchronized boolean hasStarted() { return state != null; }

    public synchronized Snapshot snapshot(String lobbyHostUserId) {
        return state == null
            ? new Snapshot(null, Status.WAITING, lobbyHostUserId, List.of(), List.of(), null, 0)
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
            .map(p -> new Player(p.userId(), p.displayName(), p.color(), p.number(), 0, false, STARTING_BALANCE))
            .toList();
        List<String> order = players.stream().map(Player::userId).toList();
        // No state is assigned until all roster validation and initialization have succeeded.
        state = new Snapshot(UUID.randomUUID().toString(), Status.STARTED, hostUserId,
            players, order, order.get(0), 1);
    }

    public synchronized void rename(String userId, String displayName) {
        Objects.requireNonNull(displayName);
        if (state == null || state.players().stream().noneMatch(p -> p.userId().equals(userId)
                && !p.displayName().equals(displayName))) return;
        List<Player> players = state.players().stream().map(p -> p.userId().equals(userId)
            ? new Player(p.userId(), displayName, p.color(), p.number(), p.position(), p.isInJail(), p.balance()) : p).toList();
        state = new Snapshot(state.gameId(), state.status(), state.hostUserId(), players,
            state.turnOrder(), state.activePlayerId(), state.revision() + 1);
    }

    public synchronized void reset() { state = null; }
}
