# Property rent

Issue #66 activates unimproved rent in `FIRST_PLAYABLE_V1`. Landing on another player's owned street, railroad or utility resolves rent automatically as part of the accepted roll. Self-owned assets charge nothing. Unowned assets continue to offer Buy/Pass.

## Calculation and accounting

The server uses the immutable board catalog, current generated owner IDs and accepted movement dice. Streets charge base rent, multiplied by the catalog's complete-group multiplier when that owner owns every street in the color group. Railroad rent uses that owner's railroad count and the catalog tier. Utilities multiply the accepted movement total by the catalog multiplier for one or both utilities; no extra roll is drawn.

GO salary is applied before affordability is checked. If cash covers rent, both the payer debit and owner credit commit with movement, salary, landing result and phase in one revision. Exact cash is allowed and leaves zero. Checked integer operations reject currency overflow with `BALANCE_LIMIT` before changing game state. A disconnected creditor still receives rent.

Insufficient cash produces a full `RENT` obligation with creditor type `PLAYER`, the exact generated `creditorUserId`, debtor, space, amount and stable obligation ID. Neither partial debit nor credit occurs; salary remains awarded. `RESOLVING_SPACE` has no legal actions until the insolvency ticket (#68) settles the obligation. There is no client Pay/Resolve command and no negative balance or debt forgiveness.

## Protocol and recovery

Snapshots add nullable `lastRent` with game/turn, payer and creditor IDs, canonical space ID/index, `quote`, `paid` and `creditorBalanceAfter`. The quote records `amount`, `rule` (`STREET_BASE`, `STREET_SET`, `RAILROAD`, `UTILITY`), `ownedCount`, `multiplier` and `diceTotal` (zero unless utility rent). `paid` is the entire amount or zero for a pending debt. The normal landing record provides the payer's cash after landing; its kind is `RENT_PAID` or `RENT_PENDING`.

`lastRent` and the obligation survive End Turn where permitted, rename and connection changes. The next accepted roll replaces the last rent result, and reset clears it. Automatic snapshot recovery restores cash, ownership and payment facts. This remains in-memory state; restart durability is outside the story.

Roll receipts include `lastRent`. Existing exact request validation rejects supplied rent, counts, totals or creditors. The journal replays the original receipt without reapplying money, even after End Turn or reconnect; new stale requests are rejected against game/turn/revision. Existing [purchase commands](property-purchases.md) are unchanged.

The live landing panel names payer/owner with display name and seat, shows the property and calculation basis, and distinguishes paid rent from full rent due. All views use accepted snapshots; animation and receipt arithmetic never authorize money. Board rendering and dimensions are unchanged.

## Verification

`RentTest` covers every street/full/split group, all railroad tiers and both utility counts over multiple accepted totals, exact cash, GO ordering, self/unowned spaces, insufficient funds and checked arithmetic. `RentCommandTest` covers shared-ID and reordered replay, forged amount/count/dice/creditor fields, pending-debt reconnect and disconnected creditors. Test-only `RentFixtures` seeds economic edge cases through reflection; it is excluded from production and exposes no client controls. Browser acceptance buys assets and pays rent through production commands.

Component/snapshot tests cover payment explanations, duplicate display names, player creditors and malformed state. The deterministic browser suite includes street rent plus one/two-utility rent, refresh/replay and cross-player cash/ownership convergence. See [browser coverage](browser-lifecycle.md) for commands. Manual guides remain ignored under `docs/testing/`.

Buildings, mortgages, special card rent and debt negotiation remain out of scope. [Simplified Jail rules](jail-rules.md) are active; cash insolvency remains a subsequent story ticket.
