# Game initialization protocol

Backend Foundation sprint #31, implementation ticket #32. This is an in-memory initialization API; the [turn state protocol](turn-state.md) adds validated turn phases and end-turn. The [dice and movement protocol](dice-and-movement.md) adds server-generated rolls. Landing effects and a live-game UI remain future work.

## Starting a game

Use the existing WebSocket endpoint (`ws://localhost:8080/` by default) and message envelope. After joining/identifying a player on that socket, send:

```json
{"type":"startGame","payload":{"userId":"user-12345678"}}
```

The server checks the socket's bound identity against `userId`. The first seated identity in lobby join order is the host. Only that identity may start a game, and 2–4 distinct seated identities must each have at least one connected socket. Multiple tabs for one identity count as one player. A disconnected seat awaiting lobby expiry prevents a start until it reconnects or expires. Before game start, the next player in join order becomes host if the old host's seat expires.

The client cannot supply a starting balance, positions, roster, turn order, game ID, or active player. The server creates these fields. Browser-generated IDs are identity handles, not authenticated accounts; anyone who knows an ID can currently identify as it. Stronger identity authentication is outside this milestone.

## Snapshots

The server publishes `gameState` after the existing lobby profile and roster messages, including on connection, join/identify, accepted profile updates, successful game start, lobby expiry, and development reset. Observing a snapshot does not join its recipient to the game. After game start, the last socket disconnecting for an identity updates its connected flag and publishes a new revision; the game roster is retained.

Before game start:

```json
{"type":"gameState","payload":{"gameId":null,"status":"WAITING","hostUserId":"user-12345678","players":[],"turnOrder":[],"activePlayerId":null,"revision":0,"phase":null,"turnNumber":0,"availableActions":[],"lastRoll":null}}
```

`hostUserId` is `null` when the lobby has no seats. The existing `lobbyStatus` also includes `hostUserId` at the time that status is sent; use the current `gameState` for host changes after roster updates.

After game start (example with shortened IDs):

```json
{
  "type":"gameState",
  "payload":{
    "gameId":"server-generated-uuid",
    "status":"STARTED",
    "hostUserId":"host",
    "players":[
      {"userId":"host","displayName":"Alice","color":"#2196f3","number":1,"position":0,"isInJail":false,"balance":1500,"connected":true},
      {"userId":"guest","displayName":"Bob","color":"#f44336","number":2,"position":0,"isInJail":false,"balance":1500,"connected":true}
    ],
    "turnOrder":["host","guest"],
    "activePlayerId":"host",
    "revision":1,
    "phase":"AWAITING_ROLL",
    "turnNumber":1,
    "availableActions":["ROLL_DICE"],
    "lastRoll":null
  }
}
```

- `gameId` is a new UUID for each accepted game start.
- `players` and `turnOrder` are fixed by ascending seat number. Seat numbers can have gaps after pre-game departures; join-order host selection is independent of seat-number turn order.
- Each player starts at board position `0` (GO), outside Jail, with an integer balance of `1500`. Transactions and salary are not implemented.
- Generated `userId` remains the identity key. Duplicate display names remain separate players, and the lobby-assigned color and seat are retained.
- `activePlayerId` initially identifies the first player in seat order. The [turn state protocol](turn-state.md) defines phases and validated end-turn. Server rolling follows the [dice and movement protocol](dice-and-movement.md).
- `revision` starts at `1` and increases for actual turn-phase, connection-state, and display-name changes. Renaming preserves roster membership and gameplay fields. Waiting snapshots use revision `0`; revisions are scoped to `gameId`, not server lifetime. The [snapshot/resync protocol](game-sync.md) adds server-instance and ordered state versions plus provider stale-event handling.

Snapshots are immutable in the domain layer. Lobby commands and publications are serialized by the existing lobby service lock, so concurrent start requests produce one game and one rejection.

## Errors

Rejections use the existing `lobbyError` envelope with `code`, `message`, and `requestType`. Failed commands preserve game state.

| Code | Condition |
| --- | --- |
| `INVALID_MESSAGE` | Invalid envelope or missing/invalid generated identity field |
| `NOT_JOINED` | Starting socket has no bound lobby identity |
| `IDENTITY_MISMATCH` | Requested identity differs from the socket's bound identity |
| `NOT_HOST` | A seated player other than the host attempts to start |
| `GAME_ALREADY_STARTED` | Host repeats start after initialization |
| `NOT_ENOUGH_PLAYERS` | Fewer than two distinct seated players |
| `PLAYERS_DISCONNECTED` | A seated identity has no connected sockets |
| `GAME_IN_PROGRESS` | A new identity attempts `joinLobby` after start |
| `DEV_TOOLS_DISABLED` | Reset attempted when server development tools are disabled |

Checks occur in this order for `startGame`: valid envelope/identity, joined socket, identity match, host authority, not already started, minimum players, and all players connected. The domain additionally validates player count and unique identities/seats before creating a game (`INVALID_PLAYER_COUNT` / `INVALID_ROSTER` for invalid internal rosters).

## Roster lifecycle and limitations

Once started, new identities cannot join the game. Existing identities can use `identifyPlayer` or repeat `joinLobby` to attach another socket and receive the same state. Disconnecting every socket does **not** expire a game participant, even after the normal lobby grace period. This deliberately retains the roster until reset/server restart; there is no timeout, replacement, automatic turn skip, or game-finish policy yet. These decisions must be addressed alongside turn/disconnect management before deployment as a complete game.

Development-only `clearLobby` resets both the game and lobby, unbinds connections, and broadcasts an empty waiting state. Production reset remains disabled by default. A server restart clears all state; reconnect restoration works only while that server process remains alive. No persistent saves are promised.

The board itself remains a local movement preview. The Server dice test section in its player panel consumes `gameState`, lets the host send `startGame`, and lets the active player send `rollDice` and inspect the result. Local movement controls do not alter server game state; synchronizing board marker positions remains ticket #36.

## Automated verification

From the repository root:

```sh
mvn -f server/pom.xml clean verify
```

`GameSessionTest` verifies domain initialization and immutable snapshots; `GameInitializationTest` covers identity/host validation, concurrency, roster locking, rename, reconnect, and reset; `LobbyWebSocketTest` exercises the protocol over real sockets on ephemeral ports. Existing lobby lifecycle tests remain in place.
