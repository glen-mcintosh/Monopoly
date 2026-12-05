package io.github.glenmcintosh.monopoly.game;

import java.time.Duration;
import java.util.*;
import java.util.function.LongSupplier;

/** Bounded, in-memory completed-command receipts. Called under the lobby's command lock. */
public final class CommandJournal {
    public static final int CAPACITY = 512;
    public static final long TTL_NANOS = Duration.ofMinutes(10).toNanos();
    public record Key(String gameId, String userId, String requestId) {}
    public record Fingerprint(String type, long turnNumber, long expectedRevision, String decisionId, String spaceId) {
        public Fingerprint(String type, long turnNumber, long expectedRevision) { this(type, turnNumber, expectedRevision, null, null); }
    }
    public record Response(String type, Map<String, Object> payload) {
        public Response { payload = Collections.unmodifiableMap(new LinkedHashMap<>(payload)); }
    }
    public record Entry(Fingerprint fingerprint, Response response, long completedAt) {}
    private final LinkedHashMap<Key, Entry> entries = new LinkedHashMap<>();
    private final int capacity;
    private final long ttl;
    private final LongSupplier clock;

    public CommandJournal() { this(CAPACITY, TTL_NANOS, System::nanoTime); }
    CommandJournal(int capacity, long ttl, LongSupplier clock) {
        if (capacity < 1 || ttl < 1) throw new IllegalArgumentException();
        this.capacity = capacity; this.ttl = ttl; this.clock = Objects.requireNonNull(clock);
    }
    private void expire() {
        long now = clock.getAsLong();
        entries.entrySet().removeIf(e -> now - e.getValue().completedAt() >= ttl);
    }
    public Entry find(Key key) { expire(); return entries.get(key); }
    public void remember(Key key, Fingerprint fingerprint, Response response) {
        expire();
        entries.put(key, new Entry(fingerprint, response, clock.getAsLong()));
        while (entries.size() > capacity) entries.remove(entries.keySet().iterator().next());
    }
    public void clear() { entries.clear(); }
    int size() { expire(); return entries.size(); }
}
