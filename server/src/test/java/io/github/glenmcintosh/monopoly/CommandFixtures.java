package io.github.glenmcintosh.monopoly;

import io.github.glenmcintosh.monopoly.game.GameSession;
import java.util.*;

/** Legacy behavior scenarios issue fresh logical commands; retry tests supply explicit metadata. */
final class CommandFixtures {
    static Map<String, Object> fresh(Map<?, ?> input, GameSession.Snapshot state) {
        Map<String, Object> result = new LinkedHashMap<>();
        input.forEach((key, value) -> result.put((String) key, value));
        result.putIfAbsent("requestId", UUID.randomUUID().toString());
        result.putIfAbsent("expectedRevision", state.revision());
        return result;
    }
}
