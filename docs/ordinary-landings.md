# Ordinary landing resolution

Issue #64 activates the server-owned `FIRST_PLAYABLE_V1` ordinary resolver. An accepted roll commits dice, destination, GO salary, tax, cash and phase in one immutable revision. Animation does not control money or completion. The catalog supplies all amounts; clients cannot submit them.

Crossing or landing exactly on GO awards the salary once. Fixed taxes are paid to the bank when affordable, including cash earned by that roll. Exact cash is permitted and leaves zero. Unaffordable taxes leave cash unchanged after salary and record the full pending obligation; End Turn and further rolls remain blocked. No negative balance, partial payment or forgiveness is applied. Settlement/elimination is deferred to #68.

Neutral spaces complete automatically. Chance/Chest explicitly draw no card. Unowned ownable spaces now offer [Buy/Pass](property-purchases.md); owned-opponent spaces now apply [rent](property-rent.md); Go To Jail now [transfers directly into Jail](jail-rules.md), with a fixed paid release on the next connected active turn. These placeholders are visible in the landing panel and complete the turn until #65–67 implement their decisions. Doubles grant no extra roll.

## Snapshot and receipt contract

Snapshots add `rulesetId`, `lastLanding` and `pendingObligation`. A landing records game/turn/player/space identity, kind, salary awarded, tax paid and before/after cash. Kinds are `NEUTRAL`, `TAX_PAID`, `PAYMENT_PENDING`, `CARDS_DEFERRED`, `PURCHASES_DEFERRED`, `JAIL_DEFERRED`. Obligations include a stable ID, debtor, BANK creditor, TAX reason, space and full amount. Unowned property now records `pendingPurchase` and remains in `RESOLVING_SPACE` until Buy/Pass. Paid/neutral landings enter `AWAITING_END_TURN`; debt remains `RESOLVING_SPACE` with no actions.

Roll receipts include the accepted landing and obligation. Duplicate requests replay the original receipt without drawing dice, charging again or changing revision. Refresh/reconnect restores these facts through existing automatic snapshot recovery. The UI uses accepted snapshots for cash, not receipt arithmetic. The last landing remains visible across End Turn until another roll replaces it.

## Verification boundary

`OrdinaryLandingTest` and `OrdinaryLandingCommandTest` exercise production resolution, salary/tax ordering, exact/insufficient cash, overflow, replay and invalid payloads. Older phase-machine tests use the explicitly injected test-only `FoundationSessions` pending resolver to verify internal asynchronous hooks. This does not change production behavior. Browser lifecycle tests use the production resolver, including multi-player repeated turns, GO cash, taxes, refresh and replay. There is no browser fixture endpoint for completing a landing.

See [browser coverage](browser-lifecycle.md) for commands. Manual guides remain ignored in `docs/testing/`.
