# Client command recovery

Live turns and the developer dice-test panel share `useGameCommand` for `rollDice` and `endTurn`. The hook creates the backend's exact five-field payload from confirmed socket identity and synchronized state. A fresh logical action gets a new UUID. Every manual retry sends the original type and frozen payload, including its original revision and turn, even if the game has advanced. Only the server decides whether to apply or replay it. `startGame` remains a separate guarded lifecycle operation, without a journaled retry contract.

One request is tracked per mounted command panel. A ref blocks duplicate clicks before React rerenders. Other tabs can still act as the same generated identity; the backend journal and revision checks serialize those commands. A changed snapshot alone cannot prove which tab's action succeeded. Success requires a receipt matching request ID, type, game, user, turn and a newer applied revision, followed by (or already accompanied by) an authoritative snapshot at least that new. Old receipt dice never replace live state.

After ten seconds without confirmation, or after disconnect/send failure, the result is unknown. Controls retain the request and require correlated synchronization before offering **Retry action**. Reconnect never automatically resends it. An accepted receipt waiting for its snapshot requests synchronization instead of another send. Duplicate receipts do not reset the confirmation timer.

Recovery allows at most three total sends in a sixty-second window. The backend retains up to 512 receipts for ten minutes, so retention is bounded and may evict earlier under load. The UI cannot promise indefinite receipt recovery: an exact retry retains its old expected revision, so an already-applied action cannot be applied again even if its receipt was evicted. After expiry or exhausted sends, stop waiting and synchronize before choosing a fresh action.

**Stop waiting** cancels local tracking only. It does not retract a command queued or accepted by the server. A subsequent correlated sync is required before a new action. Unmount removes subscriptions/timers and discards local tracking; navigating back or refreshing restores authoritative state, not the prior pending request. A changed game, server instance or confirmed player discards the old request. Nothing is retried across those contexts.

Stale revision/turn/game, identity, membership and disconnected-player errors require synchronization before a new request. Other completed rejections show advice for the next legal action. `DICE_UNAVAILABLE` requires a new logical roll with a new ID; retrying that rejected ID would replay the same rejection. Messages also explain out-of-turn, invalid phase/schema and conflicting request IDs. Server validation remains authoritative.

Generated browser IDs are a convenience for identifying and resuming players. They are **not authenticated account ownership**; names, local storage and client-side action gating do not establish authentication.

Tests cover exact roll/end-turn retries, mismatched and duplicate replies, snapshot-first delivery, shared-identity state changes, stale rejection, new IDs after rejection, disconnect, timeout, game/server/player changes, cancellation, bounds, cleanup and the actual WebSocket-provider UI recovery flow. Browser visual QA is separate.
