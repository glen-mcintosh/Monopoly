# Live turn controls

The shared game at `/` or `/game` shows the active player's display name and seat, turn number, phase and connection status. Seat numbers distinguish duplicate display names. Identity checks use generated user IDs. The board's appearance and token sizes are unchanged; #24 owns active-token enlargement.

Roll Dice and End Turn require a synchronized connection, the confirmed active local player, a connected active player, and the corresponding phase and `availableActions` entry. Commands carry `userId`, `gameId`, `turnNumber`, a fresh `requestId` and `expectedRevision` as specified in [game commands](game-commands.md). A click does not advance local state. Controls stay pending until a matching receipt's revision is visible in a snapshot or a correlated rejection is handled. A ten-second timeout retains the uncertain request and requests resynchronization. Manual exact-payload retries and bounded cleanup are documented in [client command recovery](client-command-recovery.md).

Disconnected active players keep their turn. Movement and landing resolution have waiting states and expose no client-side completion or skip controls. Backend landing rules remain unimplemented, so a production roll currently stops at `RESOLVING_SPACE`. End Turn becomes available when a future server rule resolver publishes `AWAITING_END_TURN`; the automated UI tests exercise that snapshot today. Dice result presentation and animation remain #43.

The standalone `/board` preview and its test controls remain separate from these live controls.
