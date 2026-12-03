# Validated game commands and safe retries

Backend Foundation #35 hardens `rollDice` and `endTurn`. Their payloads now require request IDs and expected revisions; older three-field requests are rejected. The existing server dice-test panel sends the new fields. Refresh the client and restart the updated server together when adopting this protocol.

## Command contract

```json
{
  "type":"rollDice",
  "payload":{
    "userId":"user-12345678",
    "gameId":"game-uuid-from-the-current-snapshot",
    "turnNumber":1,
    "expectedRevision":1,
    "requestId":"unique-logical-action-id"
  }
}
```

Use the same shape for `endTurn`. Exactly these five payload fields are accepted; extra dice, positions, or other fields are invalid. Identity follows the existing generated-ID constraints. Game IDs must be nonblank strings of at most 64 characters. Request IDs must be 1–64 ASCII letters/digits/underscores/hyphens; UUID strings work. Turn number and expected revision must be exact positive JSON integers in the Java `long` range; strings, booleans, fractions, overflow, and missing/null fields are rejected. Existing envelope requirements and the 4096-character message limit still apply.

Generate a new request ID for a **new logical action**. Retry an uncertain action by resending its original command type and unchanged five-field payload. Do not replace its expected revision or turn number during a retry. Updating any semantic payload field requires a new request ID and must use a fresh authoritative snapshot.

`startGame`, join/identify/profile requests, and development reset retain their previous contracts. Start is still a guarded one-time lifecycle operation, not a journaled turn command. This ticket does not add request IDs to those operations.

## Validation and serialization

For each valid turn command the server:

1. Validates the payload and binds `userId` to the actual socket identity. Unbound sockets and mismatched identities are rejected before receipt lookup.
2. Requires the current initialized game ID. Old-game commands cannot access receipts after reset.
3. Looks up `(gameId, bound userId, requestId)` in the receipt journal. An exact semantic match replays its completed outcome; a different type, turn number, or expected revision returns `REQUEST_ID_REUSED` without replacing the original receipt.
4. For a new request, validates game/turn, roster membership, active identity, connectivity, **exact game revision**, and phase before applying it. The revision check and domain action share the same synchronized domain lock. The lobby command lock also serializes competing sockets.
5. Records the completed outcome before sending any response. An accepted action cannot be applied twice just because its success response was lost.

`expectedRevision` refers to the entire game snapshot's revision, not a per-player counter. Phase, movement, turn, connection, and name changes can all make a new command stale. A fresh request based on an old revision gets `STALE_STATE` before an action consumes dice or changes state. Wrong game/turn, out-of-turn, and disconnected-player guards keep their existing stable codes.

Exact cached retries deliberately bypass current revision/phase/active-player checks after socket identity and game checks: they replay an already completed outcome, not a new action. Thus a successful end-turn can be replayed after the next player becomes active, and a delayed old roll cannot become another roll after an extra-roll grant.

## Responses

Accepted commands return `commandResult` to the requesting socket before the updated snapshot broadcast:

```json
{
  "type":"commandResult",
  "payload":{
    "requestId":"unique-logical-action-id",
    "requestType":"rollDice",
    "gameId":"game-uuid",
    "userId":"user-12345678",
    "turnNumber":1,
    "status":"ACCEPTED",
    "appliedRevision":2,
    "lastRoll":{"gameId":"game-uuid","turnNumber":1,"userId":"user-12345678","die1":2,"die2":5,"total":7,"origin":0,"destination":7,"passedGo":false},
    "replayed":false
  }
}
```

`lastRoll` is the original accepted roll for `rollDice` and `null` for `endTurn`. `appliedRevision` is the revision immediately after that application. A replay returns the same outcome with `replayed: true`, even if the live game has since advanced. It never replaces live state with the old receipt state. The server follows a replay with a **current** `gameState` snapshot to the requesting socket, without rebroadcasting a mutation to others.

Rule-rejected new commands return and cache `lobbyError`, with request ID/type, game/user/turn, code, message, revision observed at rejection (`currentRevision`), and `replayed: false`. An exact retry returns that same rejection with `replayed: true` and a current snapshot. The rejection's recorded revision may now be old; the following snapshot is the authoritative current state.

For example, `DICE_UNAVAILABLE` is a completed rejection: retrying the same ID replays it without invoking the provider again. To try the now-available provider as a new logical action, use a new ID and current revision. This does not turn a rejection into a success under the same retained request ID.

Malformed commands, unbound/mismatched identities, wrong/uninitialized games, and ID-reuse conflicts are rejected without inserting/replacing a receipt. A syntactically valid request ID is echoed on malformed-command errors when available. Errors for wrong/uninitialized games and receipt conflicts also send the requester a current snapshot.

Additional codes:

| Code | Meaning / next step |
| --- | --- |
| `INVALID_MESSAGE` | Fix the payload/schema; do not treat it as an accepted action |
| `STALE_STATE` | Receive the fresh snapshot, reconsider the action, and use a new ID if still legal |
| `REQUEST_ID_REUSED` | That scoped ID already identifies a different completed command; keep the original ID for its exact retry only |

Existing `NOT_JOINED`, `IDENTITY_MISMATCH`, `GAME_NOT_STARTED`, `WRONG_GAME`, `STALE_TURN`, `NOT_GAME_PLAYER`, `NOT_YOUR_TURN`, `PLAYER_DISCONNECTED`, `INVALID_TURN_PHASE`, and `DICE_UNAVAILABLE` remain documented in the turn/dice references. Failed actions preserve game state and do not increase revision. A dice-provider failure may attempt a draw, but it commits no movement/state; precondition failures do not call the dice provider at all.

## Bounds, eviction, and lifecycle

The journal stores at most **512 completed commands globally for the current in-memory game**, including rule rejections, for **10 minutes from completion**. It uses a monotonic clock, expires entries lazily on lookup/insertion, and evicts oldest completions first when full. Replaying a receipt does not extend retention or move it to the back of the eviction order.

After eviction/expiry, an old accepted command still cannot apply again: its expected revision predates the successful mutation and the revision never decreases within a game. It is rejected as stale rather than replaying the no-longer-retained receipt. A previously rejected command may be evaluated again after retention expires; no original mutation existed to duplicate. Clients must not intentionally reuse IDs and must not assume success acknowledgements are retained forever.

Successful new game initialization, development reset, and service close clear the journal. Server restart loses both game and receipts; the next game has a different game ID. There is no persistent save or durable exactly-once guarantee across process loss. Per-identity/game keys prevent another player's same request ID from colliding or reading a receipt, but this is not account authentication.

## Trust boundary and frontend integration

Browser-generated user IDs are resumable identity handles. Anyone knowing an ID can still identify as it; socket binding prevents one currently bound identity from acting as another, but does not prove human ownership. Display names are metadata and never identify game commands. Account authentication and secrets are outside this ticket.

The preview dice test now generates a UUID request ID and supplies the latest expected revision for each new roll. It filters mismatched request-ID errors while preserving its existing pending/snapshot confirmation behavior. Full UI acknowledgement tracking, retrying the same payload after uncertainty, and user-facing resync flows belong to frontend #44. The [snapshot/resync protocol](game-sync.md) defines backend #36 and its shared-provider integration. Complete live-screen recovery UX remains frontend #45.

Landing effects remain unresolved after a roll. These changes do not add skip/resolve commands, game mechanics, or live board marker movement.

## Verification

```sh
mvn -f server/pom.xml clean verify
CI=true npm test --prefix client -- --watchAll=false --runInBand
npm run build --prefix client
```

`CommandJournalTest` uses a fake monotonic clock for exact TTL/capacity checks. `CommandValidationTest` covers receipts, lost replies, concurrent identical/conflicting actions, altered payloads, errors, stale state, reset, eviction, and extra-roll boundaries. Real WebSocket tests cover replay after reconnect, correlated stale errors/current snapshots, and replayed end-turn receipts. Existing gameplay tests issue fresh logical commands through shared test fixtures; retry scenarios explicitly reuse IDs/payloads.
