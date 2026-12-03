package io.github.glenmcintosh.monopoly;

import com.google.gson.*;
import io.github.glenmcintosh.monopoly.game.GameSession;
import org.junit.Test;
import static org.junit.Assert.*;
import java.util.*;

public class GameSnapshotFeedTest {
    private final Gson gson = new GsonBuilder().serializeNulls().create();
    private final GameSession game = new GameSession();
    private final GameSnapshotFeed feed = new GameSnapshotFeed(gson);
    private JsonObject read(long generation) { return feed.snapshot(game.snapshot(null), List.of(), generation); }
    @Test public void repeatedReadsHaveTheSameVersionAndReturnedValuesAreDefensiveCopies() {
        JsonObject first = read(1), second = read(1); assertEquals(first, second); assertEquals(1, first.get("stateVersion").getAsLong());
        first.addProperty("status", "fake"); first.getAsJsonArray("players").add("fake"); assertEquals(second, read(1));
    }
    @Test public void streamVersionKeepsIncreasingWhenGameRevisionResetsToZero() {
        JsonObject waiting = read(1);
        game.start("a", List.of(new GameSession.Profile("a", "Alex", "red", 1), new GameSession.Profile("b", "Alex", "blue", 2)));
        JsonObject started = read(1); game.reset(); JsonObject reset = read(2);
        assertTrue(started.get("stateVersion").getAsLong() > waiting.get("stateVersion").getAsLong());
        assertTrue(reset.get("stateVersion").getAsLong() > started.get("stateVersion").getAsLong());
        assertEquals(0, reset.get("revision").getAsLong()); assertEquals(waiting.get("serverInstanceId"), reset.get("serverInstanceId"));
    }
    @Test public void readinessAndProfileChangesAreVersionedEvenWhileTheGameIsWaiting() {
        Map<String, Object> player = new LinkedHashMap<>(Map.of("userId", "a", "displayName", "Alice", "number", 1, "color", "red", "connected", true));
        JsonObject first = feed.snapshot(game.snapshot("a"), List.of(player), 1);
        player.put("connected", false); JsonObject offline = feed.snapshot(game.snapshot("a"), List.of(player), 1);
        player.put("displayName", "Renamed"); JsonObject renamed = feed.snapshot(game.snapshot("a"), List.of(player), 1);
        assertTrue(offline.get("stateVersion").getAsLong() > first.get("stateVersion").getAsLong());
        assertTrue(renamed.get("stateVersion").getAsLong() > offline.get("stateVersion").getAsLong());
        assertEquals(0, renamed.get("revision").getAsLong()); assertEquals("Alice", first.getAsJsonArray("lobbyPlayers").get(0).getAsJsonObject().get("displayName").getAsString());
    }
    @Test public void emptyLobbyResetsStillAdvanceTheGenerationAndSnapshotVersion() {
        JsonObject first = read(1), reset = read(2); assertTrue(reset.get("stateVersion").getAsLong() > first.get("stateVersion").getAsLong());
        assertEquals(2, reset.get("lobbyGeneration").getAsLong());
    }
    @Test public void serverInstancesHaveDistinctEpochsAndIndependentVersionCounters() {
        JsonObject first = read(1), restarted = new GameSnapshotFeed(gson).snapshot(game.snapshot(null), List.of(), 1);
        assertNotEquals(first.get("serverInstanceId"), restarted.get("serverInstanceId")); assertEquals(1, restarted.get("stateVersion").getAsLong());
    }
}
