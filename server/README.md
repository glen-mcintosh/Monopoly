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
