# Turn state protocol

Backend Foundation #33 builds on [game initialization](game-initialization.md). This milestone defines turn phases and exposes `endTurn`; the [dice and movement protocol](dice-and-movement.md) supplies atomic server-generated rolls and movement. Landing-rule processors remain future work. The React board is still an independent local preview.

## State and phases

Every `gameState` snapshot now includes:

- `phase`: `null` while waiting; otherwise one of the phases below.
- `turnNumber`: `0` while waiting, `1` for the initial player, increasing by one on each accepted end-turn. An extra roll remains part of the same numbered turn.
- `availableActions`: the active player's legal **domain intents**, not a list of actions available to every observer. It is empty while resolving or when the active identity has no connected sockets.
- Each player includes `connected`, meaning at least one socket is bound to that identity.

| Phase | Available intents | Next transition |
| --- | --- | --- |
| `AWAITING_ROLL` | `ROLL_DICE` | Server roll processor enters `RESOLVING_MOVEMENT` |
| `RESOLVING_MOVEMENT` | none | Server movement processor enters `RESOLVING_SPACE` |
| `RESOLVING_SPACE` | none | Rule resolver reports pending, resolved, or another roll |
| `AWAITING_END_TURN` | `END_TURN` | Active player's accepted `endTurn` selects the next player |

`ROLL_DICE` is executable through the server-owned `rollDice` command. See [dice and movement](dice-and-movement.md) for its request and result. The synchronous implementation moves atomically into `RESOLVING_SPACE`, without publishing an intermediate movement phase. There is no client command to pretend to resolve a space.

The initial phase is `AWAITING_ROLL`. Ending a turn selects the next identity in the immutable seat-number order, wraps to the first after the last, increments `turnNumber`, and sets `AWAITING_ROLL`. These changes form one atomic domain transition. Position, balance, Jail status, roster, and colors are preserved by the phase engine.

## End-turn command

On the socket already joined/identified as the active player:

```json
{
  "type":"endTurn",
  "payload":{
    "userId":"user-12345678",
    "gameId":"game-uuid-from-the-latest-snapshot",
    "turnNumber":1,
    "expectedRevision":4,
    "requestId":"new-action-uuid"
  }
}
```

All five fields are required; see [validated commands and retries](game-commands.md) for request-ID constraints and exact revision checks. `turnNumber` must be a positive JSON number with an exact integer value in the Java `long` range; strings, fractions, and overflow are rejected. The server checks the bound socket identity and then validates game ID, turn number, participant identity, active player, connection state, and phase. Only `AWAITING_END_TURN` accepts this command.

A successful new end-turn sends a correlated `commandResult` receipt and broadcasts the updated `gameState` through the existing ordered lobby snapshot publication. Failure returns `lobbyError` with `requestType: "endTurn"` and leaves state/revision unchanged.

| Code | Meaning |
| --- | --- |
| `INVALID_MESSAGE` | Missing/invalid envelope, identity, game ID, or turn number |
| `NOT_JOINED` | Socket has no bound lobby identity |
| `IDENTITY_MISMATCH` | Payload identity differs from the socket identity |
| `GAME_NOT_STARTED` | No initialized game exists |
| `WRONG_GAME` | Game ID does not match the active game |
| `STALE_TURN` | Turn number does not match the current turn |
| `NOT_GAME_PLAYER` | Identity is not in the game's fixed roster |
| `NOT_YOUR_TURN` | Identity is not active |
| `PLAYER_DISCONNECTED` | Active identity has no connected sockets (domain guard) |
| `INVALID_TURN_PHASE` | Action is premature, repeated, or otherwise invalid for the phase |

The game ID and turn number prevent an old end-turn request from affecting another game or a later turn after the order wraps back to the same player. Concurrent requests are serialized: an exact retry replays its receipt, while a different action from the same old state is rejected. [Validated commands and retries](game-commands.md) defines request-ID deduplication, exact revisions, retention, and recovery.

## Internal rule integration

`GameSession` remains independent of sockets and JSON. Its synchronized transition hooks require the expected game ID, turn number, active user ID, connection state, and phase:

- `beginRoll(...)`: reserves the roll transition before authoritative movement; this low-level hook generates no dice; the current synchronous roll uses `rollDice` instead.
- `movementCompleted(...)`: called after server movement, never after a client animation acknowledgement.
- `resolveSpace(..., PENDING)`: preserves `RESOLVING_SPACE` and revision while an actual rule/decision is unresolved.
- `resolveSpace(..., RESOLVED)`: explicitly allows turn completion only after a server resolver determines all effects are complete.
- `resolveSpace(..., EXTRA_ROLL)`: returns to `AWAITING_ROLL` for the same player and turn, providing an extension point for future doubles rules.

These are **not WebSocket commands**. Clients cannot declare that movement or landing effects are finished. Production uses `rollDice` to apply dice and movement atomically, then waits at `RESOLVING_SPACE` for a landing-rule processor. Tests invoke explicit internal rule hooks through an injected fixture to exercise complete turns without adding a production bypass.

Future purchase/card/Jail rule handlers must keep space resolution pending until their effects and decisions are complete. No tile is automatically treated as resolved. `EXTRA_ROLL` is a generic server-only outcome, not an implementation of doubles or Jail rules.

## Connection policy

The last socket closing for a game identity sets `connected: false`, increments the game revision, and publishes a snapshot. Closing one of several tabs leaves the identity connected. Re-identifying or repeating a join with the same identity restores connection state and publishes a new revision; extra tabs do not create extra turns.

A disconnected active player retains their phase, turn number, and roster slot. Available actions become empty, and domain turn transitions pause until that player reconnects. This includes unfinished movement/space resolution; a future processor must resume its work rather than bypass the guard. There is no automatic skip, timeout, or forfeit.

An offline non-active player does not block the current player's valid actions. If the turn advances to that offline player, the engine waits at their `AWAITING_ROLL` with no available actions. Reconnection resumes the same turn. This policy intentionally favors state preservation; timeout/forfeit rules are future work.

Every actual phase/turn/connection change increments `revision`; confirmed renames also preserve phase and turn while updating metadata. Repeated identical connection updates and pending resolution are no-ops. Development reset restores waiting state with no active player, `phase: null`, turn `0`, and no actions. Server restart still clears the in-memory game.

## Verification

```sh
mvn -f server/pom.xml clean verify
```

`TurnStateTest` covers phase guards, full turns, 2–4 player wraparound, pending effects, extra-roll hooks, immutable actions, and disconnects. `TurnCommandTest` covers socket identity, exact turn-number validation, stale requests, shared tabs, and concurrent end-turns. Real WebSocket tests cover phase broadcasts, rejected bypasses, turn handoff, and disconnect/reconnect without skipping.
