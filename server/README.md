# Monopoly lobby server

Java 17+ and Maven are required. From this directory:

```sh
mvn clean verify
java -jar target/server-1.0-SNAPSHOT.jar
```

The Maven group and Java package are `io.github.glenmcintosh.monopoly`. Production sources live under `src/main/java/io/github/glenmcintosh/monopoly/`; tests mirror that path under `src/test/java/`.

- `Server` configures Jetty and is the executable JAR entry point.
- `LobbyWebSocket` adapts WebSocket connections to the lobby service.
- `LobbyService` owns membership, profiles, assigned colors, seat expiry, and game-start orchestration.
- `game/GameSession` owns immutable game state and validated turn transitions independently of transport.

See [game initialization protocol](../docs/game-initialization.md) for `startGame`, snapshots, host rules, roster locking, and current limitations.

The server accepts WebSocket connections at `/`, defaults to port `8080`, and supports up to four players. `LOBBY_PORT`, `LOBBY_RECONNECT_GRACE_MS` (default `15000`), and `LOBBY_DEV_TOOLS` (default `false`) configure its existing behavior.

The tests cover service behavior and real WebSocket traffic using ephemeral ports. See the [project README](../README.md) for client setup and project-wide validation commands.

Manual testing guides remain local under `../docs/testing/`. Existing `../docs/*-testing.md` guides are also ignored and may be present in a developer's checkout.

See the [turn state protocol](../docs/turn-state.md) for turn phases, end-turn validation, internal rule hooks, and disconnect behavior.

The [dice and movement protocol](../docs/dice-and-movement.md) covers secure server-generated dice, authoritative movement results, and deferred landing-rule behavior. `DiceSource` is injectable for deterministic testing; production uses `SecureDiceSource`.

Turn commands require request IDs and expected game revisions. See [validated commands and retries](../docs/game-commands.md) for the schema, acknowledgement/error envelopes, retention/eviction, and current identity trust boundary.

The [snapshot/resync protocol](../docs/game-sync.md) supplies atomic full game/lobby snapshots, server-instance/state versions, and correlated read-only syncGame responses. Waiting-lobby readiness is published immediately on disconnect; game membership remains reserved after start.


## Automated backend verification

From the repository root, run the complete suite and package the executable JAR:

```sh
mvn --batch-mode --no-transfer-progress -f server/pom.xml clean verify
```

To run just the integrated foundation lifecycle scenarios:

```sh
mvn -f server/pom.xml test -Dtest=GameLifecycleTest,GameLifecycleRaceTest
```

`GameTestServer` is a reusable test-only fixture with isolated generated identities, scripted dice, ephemeral Jetty ports, real JDK WebSocket clients, selective message matching, and deterministic teardown. Fixture requests use the same identity/game/turn/revision/request-ID contract as real clients. Setup messages cannot accidentally satisfy a later snapshot wait; snapshot selection honors stream versions. Tests wait for wire acknowledgements and state predicates, not sleeps, fixed ports, or dice-frequency assertions.

`GameLifecycleTest` runs with 2, 3, and 4 players and covers complete turn cycles, GO crossing, fixed-roster wraparound, matching full snapshots, active refresh and receipt replay, an offline next player, invalid actions, roster locking, reset, and a fresh game afterward. `GameLifecycleRaceTest` exercises competing host starts, identical and conflicting shared-tab rolls, end-turn replay after later turns, and recovery of an unobserved success reply.

Landing resolution and extra-roll grants in these scenarios are explicit **test-only in-process hooks**, not production client messages or an implementation of pending property/card/Jail rules. Each accepted roll still passes through the real server command validator, dice source, movement, receipts, snapshots, and socket transport. The earlier focused domain/service/protocol tests remain in place.

[Backend checks](../.github/workflows/backend.yml) runs `clean verify` on Java 17 and 21 for relevant pull requests, pushes to master, and manual dispatch after the workflow is on the default branch. It also runs for client board-configuration changes because the backend suite checks that index contract. Action revisions are pinned; the job has read-only repository permissions. Browser and visual automation remain #15/frontend #46.
