# Server dice and movement

Backend Foundation #34 adds `rollDice` to the [turn state protocol](turn-state.md). Dice and movement are authoritative server state. The Board Preview panel includes a server dice test section: the host can start a game, and the active player can roll and see both dice, total, and server destination. Dice animation and live-board movement remain separate UI work (#2 and #36).

## Request

Use the socket already joined/identified as the active player:

```json
{"type":"rollDice","payload":{"userId":"user-12345678","gameId":"game-uuid-from-the-snapshot","turnNumber":1,"expectedRevision":1,"requestId":"new-action-uuid"}}
```

Exactly `userId`, `gameId`, `turnNumber`, `expectedRevision`, and `requestId` are required and accepted in this command's payload. Extra fields, including client-selected dice, totals, positions, balances, or destinations, produce `INVALID_MESSAGE`. `turnNumber` is an exact positive JSON integer in the Java `long` range, as for `endTurn`.

The server verifies socket membership/identity, game ID, turn number, game participation, active player, connection state, and `AWAITING_ROLL` **before** requesting dice. Rejected requests do not consume dice, change positions, replace the previous result, or increase revision.

## Randomness and atomic movement

The default `SecureDiceSource` uses Java `SecureRandom` with two independent bounded draws (`nextInt(6) + 1`). This is a software random source; clients cannot seed it or provide values. `DiceSource` is injectable for deterministic tests and validates each die as an integer from 1 through 6.

Under the game domain lock, one accepted command draws a pair, calculates movement, and assigns one immutable snapshot. It increases revision once and moves only the active player. No client acknowledgement or animation event is needed to apply movement, and no intermediate partial dice/movement state is published.

The board uses the same zero-based index order as `client/src/board/BoardConfig.jsx`: 40 spaces; GO is 0, Just Visiting is 10, Free Parking is 20, and Go to Jail is 30. The contract test checks the board length and corner indexes against the client configuration.

For two dice:

```text
total       = die1 + die2
origin      = player's current position
destination = (origin + total) % 40
passedGo    = origin + total >= 40
```

`passedGo` is true both when landing exactly on GO and when crossing it. It is movement metadata only; no salary is paid in this milestone.

## Result and snapshots

Existing `gameState` broadcasts carry the updated position and a `lastRoll` object together:

```json
{
  "lastRoll":{
    "gameId":"game-uuid",
    "turnNumber":1,
    "userId":"user-12345678",
    "die1":2,
    "die2":5,
    "total":7,
    "origin":0,
    "destination":7,
    "passedGo":false
  },
  "phase":"RESOLVING_SPACE",
  "turnNumber":1,
  "availableActions":[]
}
```

This example is an excerpt from the payload, not a separate event. Other snapshot fields, including `players`, remain present. `lastRoll` is `null` while waiting and immediately after game initialization. It persists across end-turn, rename, disconnect/reconnect, and other metadata changes until replaced by the next accepted roll. Its embedded `turnNumber` and `userId` identify the turn that produced it; these may differ from the snapshot's current active turn. Reset/new game clears it.

There is no separate ephemeral dice event that could be lost during refresh. Restoring the snapshot restores the accepted dice and destination without rolling again. Client-side revision/recovery handling remains #36.

## Landing effects remain pending

The synchronous roll goes directly from `AWAITING_ROLL` to `RESOLVING_SPACE` in one atomic change. `RESOLVING_MOVEMENT` remains an internal phase/hook for future asynchronous processors; it is not a client-authorized animation phase.

No space is automatically treated as resolved. Production currently stays at `RESOLVING_SPACE` with no available actions after a roll until an authoritative landing resolver is implemented. `endTurn` and another `rollDice` are rejected in that phase. There is no debug WebSocket command to skip the rule boundary.

Deferred effects include salary, purchases/rent, taxes, card draws, doubles/three doubles, and full Jail rules. Landing on Go to Jail leaves the marker at position 30 with `isInJail` unchanged, pending a future resolver. Landing on Just Visiting does not itself set Jail status. All balances and unrelated players remain unchanged.

Existing internal `resolveSpace` hooks support explicit pending/resolved/extra-roll outcomes. A future rule processor may use them; the tests provide explicit fixture resolutions when exercising multiple rolls/turns. Clients cannot report these outcomes themselves. Granting an extra roll is not implemented as a doubles rule here.

## Rejections and retries

Errors use `lobbyError` with `requestType: "rollDice"` and the same turn-validation codes documented in [turn state](turn-state.md). A dice provider failure/null/invalid result returns `DICE_UNAVAILABLE`, preserving the complete snapshot. The rejection is retained under that request ID; a new attempt needs a new ID and current revision, as described in the command reference.

An exact retry with the same request ID/payload replays its completed receipt without drawing or moving again. A new action requires the current expected revision; old state gives `STALE_STATE`, while changing an accepted ID's payload gives `REQUEST_ID_REUSED`. See [validated commands and retries](game-commands.md) for required metadata, receipt retention, errors, and current-state recovery.

## Automated verification

```sh
mvn -f server/pom.xml clean verify
```

Tests inject exact dice rather than asserting statistical distributions. `DiceMovementTest` covers all 36 valid pairs, exact GO and cross-GO wrapping, source errors, pending effects, reset, and the client board index contract. `DiceCommandTest` covers forged outcomes, invalid identities/turns, shared-tab races, matching snapshots, and reconnect. Real WebSocket tests cover accepted/rejected roll requests, broadcast equality, refresh, and multi-turn wrapping using explicit server rule fixtures.

## Test from the player panel

Join the lobby from two distinct browser profiles, then open `/board` in the first player's browser. In **Server dice test**, the host can choose **Start server game**, then the active player can choose **Roll test dice**. The returned dice values, total, and origin/destination appear in the panel, including a GO-crossing note where applicable.

The controls use the current socket's server-confirmed identity and cached `gameState`; they send no client-selected dice or movement. Pending requests disable repeat clicks, surface matching server errors, and time out after 10 seconds. Disconnects disable actions and clear cached game state until a fresh snapshot arrives. A browser receiving a completed roll also displays it without rolling again.

The numbered-space movement and Jail controls remain local previews. The dice test does not move those preview markers. After a server roll, landing rules remain pending; use the existing lobby development reset (when enabled), or restart the server and rejoin, to test a fresh game. No rule-resolution bypass is added.
