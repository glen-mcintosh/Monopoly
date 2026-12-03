package io.github.glenmcintosh.monopoly;

import com.google.gson.*;
import io.github.glenmcintosh.monopoly.game.GameSession;
import java.util.*;

/** Ordered full snapshots. The owning lobby lock covers state capture and publication. */
final class GameSnapshotFeed {
    private final Gson gson;
    private final String serverInstanceId = UUID.randomUUID().toString();
    private long version;
    private JsonObject previousBody;
    private JsonObject current;

    GameSnapshotFeed(Gson gson) { this.gson = gson; }

    JsonObject snapshot(GameSession.Snapshot game, List<Map<String, Object>> lobbyPlayers, long generation) {
        JsonObject body = gson.toJsonTree(game).getAsJsonObject();
        body.add("lobbyPlayers", gson.toJsonTree(lobbyPlayers));
        body.addProperty("lobbyGeneration", generation);
        if (!body.equals(previousBody)) {
            version = Math.addExact(version, 1);
            previousBody = body;
            current = body.deepCopy();
            current.addProperty("serverInstanceId", serverInstanceId);
            current.addProperty("stateVersion", version);
        }
        return current.deepCopy();
    }
}
