package io.github.glenmcintosh.monopoly.game;

import org.junit.Test;
import static org.junit.Assert.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;

public class CommandJournalTest {
    private final AtomicLong clock = new AtomicLong();
    private final CommandJournal journal = new CommandJournal(2, 10, clock::get);
    private CommandJournal.Key key(String game, String user, String request) { return new CommandJournal.Key(game, user, request); }
    private void remember(CommandJournal.Key key) { journal.remember(key, new CommandJournal.Fingerprint("rollDice", 1, 1), new CommandJournal.Response("commandResult", Map.of("appliedRevision", 2))); }
    @Test public void expiresAtTheExactDeadlineWithoutExtendingOnReplay() {
        CommandJournal.Key a = key("game", "a", "one"); remember(a); clock.set(9); assertNotNull(journal.find(a));
        clock.set(10); assertNull(journal.find(a)); assertEquals(0, journal.size());
    }
    @Test public void capacityEvictsTheOldestCompletionRatherThanTheLastLookup() {
        CommandJournal.Key a = key("game", "a", "one"), b = key("game", "a", "two"), c = key("game", "a", "three");
        remember(a); clock.set(1); remember(b); assertNotNull(journal.find(a)); remember(c);
        assertNull(journal.find(a)); assertNotNull(journal.find(b)); assertNotNull(journal.find(c)); assertEquals(2, journal.size());
    }
    @Test public void keysAreScopedToGameAndIdentityAndClearDropsEveryReceipt() {
        CommandJournal.Key a = key("game", "a", "same"), b = key("game", "b", "same"); remember(a); remember(b);
        assertNotNull(journal.find(a)); assertNotNull(journal.find(b)); assertNull(journal.find(key("other", "a", "same")));
        journal.clear(); assertEquals(0, journal.size());
    }
    @Test public void responsePayloadsCannotBeModifiedAfterRemembering() {
        Map<String, Object> input = new LinkedHashMap<>(); input.put("revision", 2);
        CommandJournal.Response response = new CommandJournal.Response("commandResult", input); input.put("revision", 9);
        assertEquals(2, response.payload().get("revision")); assertThrows(UnsupportedOperationException.class, () -> response.payload().clear());
    }
}
