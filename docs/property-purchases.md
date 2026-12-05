# Property purchases

Issue #65 adds server-owned Buy/Pass decisions for unowned streets, railroads and utilities in `FIRST_PLAYABLE_V1`. The catalog supplies price and property identity. Landing commits movement, GO salary, cash and a uniquely identified pending decision together; End Turn is unavailable until a choice completes.

## State and commands

Every snapshot contains immutable `ownership` (canonical space ID → generated owner ID) and nullable `pendingPurchase` (`id`, `userId`, `spaceId`, `spaceIndex`, `price`). They survive profile updates and disconnect/reconnect; server reset clears them. This remains in-memory state, not durable storage across a server restart.

`buyProperty` and `passProperty` use exactly these payload fields:

```json
{
  "userId": "generated-player-id",
  "gameId": "current-game-id",
  "turnNumber": 1,
  "requestId": "unique-request-id",
  "expectedRevision": 2,
  "decisionId": "server-issued-decision-id",
  "spaceId": "baltic-avenue"
}
```

Amounts, owner IDs and destination are never accepted from the client. The server validates bound identity, game/turn/revision, active connected player, unresolved decision identity and property availability. Buy checks the current canonical price and cash, then commits ownership, debit, landing result and `AWAITING_END_TURN` in one revision. Exact cash is allowed. Insufficient funds leave the same decision available to Pass without mutation. Pass leaves the property unowned; auctions are deferred.

The existing bounded receipt journal fingerprints command type, turn, revision, decision ID and space ID. Exact replay returns the original accepted or rejected outcome and current snapshot. Changed semantic fields with a reused request ID produce `REQUEST_ID_REUSED`. Concurrent alternative choices cannot both commit. Purchase receipts include ownership and the remaining pending decision.

Landing kinds add `PURCHASE_PENDING`, `PURCHASED`, `PASSED`, `PROPERTY_OWNED`. Already owned property offers no repurchase. [Rent](property-rent.md) now applies to owned-opponent landings; self-owned assets charge nothing. No auctions, buildings, mortgages or trading are active. Internal generic space-completion hooks cannot bypass an unresolved purchase or mandatory payment.

## Live UI and verification

The sidebar shows the property, server price, active player's name and seat, eligible Buy/Pass controls and per-player owned-property lists keyed by generated identity. Other players can see who is deciding. Existing automatic recovery restores decisions and ownership; retries retain the exact original payload. Cash and ownership only change from authoritative snapshots. The board retains its current rendering and dimensions.

`PurchaseTest` covers all ownable categories, exact/insufficient funds, persistence, stale decisions and already owned landings. `PurchaseCommandTest` covers shared-ID concurrent buys, semantic fingerprint changes, refresh/replay and forged prices/identities. Component tests cover controls, ownership and snapshot validation. Browser tests use production commands for Buy/Pass, refresh, shared-ID replay and ownership convergence, plus existing multi-player turn/salary/tax/recovery scenarios.

See [browser lifecycle coverage](browser-lifecycle.md) for build/run commands. Manual testing guides remain local and ignored in `docs/testing/`.
