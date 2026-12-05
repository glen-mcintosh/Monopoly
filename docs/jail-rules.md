# Simplified Jail rules

Issue #67 activates Go To Jail and automatic paid release in `FIRST_PLAYABLE_V1`. This is an explicit limited rule: no three-attempt choice, release cards, rolling doubles for release, extra doubles turns or three-doubles Jail.

## Transfer and release

An accepted movement onto Go To Jail (catalog index 30) retains the ordinary dice result and destination in `lastRoll`, records `SENT_TO_JAIL` as the landing kind, and commits the final player position as index 10 with `isInJail: true`. There is no GO salary for the direct transfer. Ordinary arrival on index 10 remains Just Visiting and creates no fee.

The jailed player can End Turn normally. When their next turn becomes active and they are connected, the fixed catalog `jailReleaseFee` is applied automatically before an ordinary roll is offered. Cash, Jail status, release result and turn activation publish together in one revision. Exact cash is allowed. Release changes the marker to Just Visiting at index 10; it does not draw dice, move the player, advance another turn or grant an extra roll.

A disconnected next player retains the paused active turn and remains in Jail without paying yet. Reconnection applies release once as part of the connectivity update. Repeated connections/identification cannot pay again because successful release clears Jail status. No manual release or resync button is introduced.

If cash is insufficient, no partial payment or negative balance is applied. Jail status remains true and phase becomes `RESOLVING_SPACE` with no actions. The full fee becomes a stable bank obligation with reason `JAIL_RELEASE`, debtor generated ID, null player creditor and the canonical Jail/Just Visiting space ID (`just-visiting`). Reconnect preserves that debt; settlement is deferred to #68. Generic space-completion hooks cannot bypass it.

## Snapshots, receipts and live UI

Snapshots add nullable `lastJail`: `gameId`, `turnNumber`, `userId`, `kind` (`SENT_TO_JAIL`, `RELEASED`, `PAYMENT_PENDING`), `feeAmount`, `feePaid`, `balanceAfter`. Only release has a positive paid amount. Events survive ordinary metadata updates and later movement until another Jail event or reset. The event turn identifies when the transfer/release occurred.

Command receipts include the resulting `lastJail`, including release caused by another player's End Turn. Exact command replay uses the existing journal and cannot repeat a transfer, activation or fee. Request schemas are unchanged; client release amounts, positions and Jail flags are rejected.

The sidebar names imprisoned players by display name and seat, explains automatic release and pending bank fees, and shows confirmed release payments. Release debt is separate from the preceding player's last landing. Marker placement uses the existing Jail/Just Visiting regions. The movement hook snaps a direct transfer to authoritative Jail placement; it never animates a fictitious route through GO. Dice text explains the distinction between the ordinary Go To Jail destination and the final Jail position. Automatic recovery restores the accepted placement and event without replaying animation or fees.

## Verification

`JailTest` covers direct transfer, Just Visiting, 2–4 player turn order, release without extra dice/movement, exact/insufficient cash, disconnected activation/reconnect and stable debt/reset. `JailCommandTest` covers shared identity, receipt replay, refresh, pending debt and out-of-turn/forged field rejection. Existing test-only economic setup is excluded from the production JAR.

UI tests cover paid/pending/disconnected messages, release gating, snapshot validation and direct-transfer animation timers. The real-browser scenario uses production rolls and End Turn: a jailed token and visiting token occupy their distinct regions, transfer survives refresh/shared-tab replay, and the next active turn pays once before rolling from index 10. See [browser coverage](browser-lifecycle.md) for commands. Manual testing notes remain ignored under `docs/testing/`.
