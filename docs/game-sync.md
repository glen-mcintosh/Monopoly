# Full snapshots and reconnect recovery

Backend Foundation #36 defines an ordered full-state feed and a read-only resync operation. Existing turn commands and receipts remain as documented in [game commands](game-commands.md). Games are still in memory; this protocol recovers from socket loss, not process loss.

## Snapshot metadata

Every `gameState` retains its existing game fields and adds:

| Field | Meaning |
| --- | --- |
| `serverInstanceId` | UUID identifying this lobby service instance; changes on server restart |
| `stateVersion` | Positive, monotonically increasing snapshot version within that server instance, across game starts and resets |
| `lobbyGeneration` | Starts at 1 and advances on every development lobby reset, even if already empty |
| `lobbyPlayers` | Atomic lobby profiles with generated userId, displayName, color, seat number, and connected flag |

The existing `players` field remains the initialized game roster with positions, balances, Jail/connection state, names, and colors; it is empty in WAITING state. `turnOrder`, `activePlayerId`, `phase`, `turnNumber`, `availableActions`, and `lastRoll` remain in the same full snapshot. Clients do not need to stitch together separate roster/profile/game messages to recover a consistent live-game view.

**Use `revision` for `expectedRevision` on turn commands.** It is monotonic within a game and resets to 0 in WAITING state. `stateVersion` instead orders the entire snapshot stream, including lobby readiness and metadata while waiting. A new game or reset can have a lower game revision but a higher stream version. `serverInstanceId` scopes both counters across process restarts.

The server captures all fields under the lobby lock and defensively copies the published JSON. A changed snapshot body advances `stateVersion` when first observed for publication; repeated reads of the same body do not. This is an ordering cursor, not a count of socket deliveries or individual internal rule transitions. Every update is a **full snapshot**, so a higher-version update can safely replace missed intermediate snapshots without replaying deltas.

Pre-game disconnects now publish readiness immediately while preserving the existing reserved seat/grace period. `lobbyPlayers[].connected` becomes false on the last tab's disconnect; the seat is removed only after ordinary pre-game expiry. Started-game members continue to be retained until reset/restart, with the active turn paused when offline.

## Explicit resync

After joining/identifying a connection, request the current full state:

```json
{
  "type":"syncGame",
  "payload":{
    "userId":"user-12345678",
    "requestId":"sync-1",
    "knownServerInstanceId":"previous-server-uuid",
    "knownGameId":"previous-game-uuid",
    "knownStateVersion":12,
    "knownRevision":7
  }
}
```

Only `userId` and `requestId` are required. The four known-cursor fields are optional hints, never authoritative state. Known server/game IDs may be null or nonblank strings of at most 64 characters. Known numeric cursors must be exact nonnegative JSON integers in Java's long range; omission means zero. Request IDs follow the same 1–64 ASCII letter/digit/underscore/hyphen constraints as game commands. Unknown payload fields, invalid types, and mismatched/unbound identities are rejected with correlated `lobbyError` (`INVALID_MESSAGE`, `IDENTITY_MISMATCH`, or `NOT_JOINED`).

The response goes only to that socket:

```json
{
  "type":"gameSync",
  "payload":{
    "requestId":"sync-1",
    "userId":"user-12345678",
    "reason":"CURRENT",
    "snapshot":{
      "serverInstanceId":"current-server-uuid",
      "stateVersion":15,
      "lobbyGeneration":1,
      "gameId":"current-game-uuid",
      "status":"STARTED",
      "revision":9,
      "players":[],
      "lobbyPlayers":[]
    }
  }
}
```

The snapshot shown is an abbreviated example; a real response includes all roster, turn, dice, and player fields. A started game's actual roster is never emptied for resync.

Reasons are evaluated in this order:

- `SERVER_RESTART`: the known server instance differs. It can also indicate a different configured server endpoint. This does not promise the old game survived.
- `GAME_RESET`: a known started game has been cleared and the server is now waiting.
- `GAME_CHANGED`: the server has a different initialized game from the known game, including a new start after a known waiting state.
- `CURSOR_AHEAD`: within the same server/game context, the client claims a stream/game cursor ahead of the server. The supplied full state permits deliberate cursor correction.
- `CURRENT`: none of the above. It means the process/game context matches (or no previous context was supplied), not that the client's old snapshot was already current.

Resync does not join a player, create a game, draw dice, advance a turn, mutate domain revision, or create/consume a completed-command receipt. Repeating a read ID returns the latest current snapshot; it is not journaled as a mutation. Identity binding remains a generated-ID handle rather than account authentication.

After reset/server restart, an old identity may no longer be bound or seated. The client must handle the waiting snapshot and rejoin deliberately; it cannot recover a vanished game by sending an old ID or cursor. Server restart still clears in-memory games and command receipts.

## Shared provider integration

The existing WebSocket provider uses the full feed as its shared cache; it does not create a second game model. It retains the last confirmed snapshot across disconnects and URL/socket changes, clears confirmed connection identity, and blocks game actions until recovery is complete. The existing board remains a local preview and does not become a live-game screen in this ticket.

On reconnect the provider identifies the saved generated ID. When the server confirms the bound identity, it sends a correlated `syncGame` using the connection's prior cached cursor. Game actions remain blocked until a matching response confirms state. Unjoined observers may receive current public snapshots but cannot send gated game actions.

The reconciliation rules are:

- Within one server instance, ignore duplicate/lower `stateVersion` values. Within the same game, reject a lower game revision as well.
- Accept higher full versions across missing updates; never replay local movement to fill a gap.
- Order resets and game replacements by stream version, not game revision.
- Accept a new server instance only on a new socket generation; ignore old/closed-socket frames, including those arriving before a replacement socket opens.
- Match `gameSync` by both pending request ID and the confirmed bound identity. Ignore delayed responses to old requests.
- A matching sync response cannot roll back a newer broadcast received after the request. A `CURSOR_AHEAD` response may correct its unchanged request baseline, but cannot overwrite a newer accepted broadcast.
- Keep the cache intact during recovery; never substitute sample game state into that cache. Use `lobbyPlayers` from accepted full snapshots instead of applying older legacy profile messages to it.

The context exposes `isGameSynchronized`, `syncError`, `syncReason`, and `resyncGame`. `syncReason` retains the latest significant reset/restart/context reason; CURRENT confirmations do not erase it. The provider automatically requests resync for stale-state/turn, wrong-game, and uninitialized-game command errors, with one request in flight. A sync timeout after 10 seconds leaves actions blocked and schedules automatic recovery. Failed synchronization sends and rejections also retry automatically with 1/2/4/8-second capped backoff and one request in flight. Retry timers are cancelled on success, membership loss, socket replacement and unmount. Recovery has no manual sync buttons. The dice-test section retains its accepted result while disconnected or awaiting recovery. It also respects pre-game offline-seat readiness.

Subscribers do not receive ignored stale gameState messages. Correlated gameSync notifications expose the provider's accepted current snapshot, so a late read response cannot regress another subscriber's state. Raw command receipts remain outcomes, not replacements for the snapshot cache.

Complete live-game routing, visible recovery states across the full screen, animation reconciliation, and presentation of balances/turns/positions remain frontend #45 and related #41–#44 work. Those tickets should build on this provider/protocol foundation rather than duplicate the store. Board-preview movement stays local and cannot alter the authoritative cache or server state. Full frontend action retry UX remains #44.

## Verification

```sh
mvn -f server/pom.xml clean verify
CI=true npm test --prefix client -- --watchAll=false --runInBand
npm run build --prefix client
```

Server tests cover immutable/versioned snapshots, waiting-lobby readiness, same-state reads, reset/restart context, invalid cursors, bound identities, read/receipt isolation, multiple clients, missed broadcasts, and refresh during an unresolved turn. Provider/reconciliation tests cover old sockets, reordered/duplicate snapshots, revision regressions, reset/restart, cached state across disconnects, cursor-ahead correction, stale-error resync, timeouts, and late-response races. The existing free-movement board preview regression suite remains intact.
