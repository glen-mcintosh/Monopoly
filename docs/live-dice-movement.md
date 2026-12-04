# Live dice and movement

The shared game displays the server's last accepted dice, total, rolling player's name and seat, origin/destination and GO crossing. No client-generated dice outcomes are used. Existing live turn controls send the authoritative command contract; the `/board` preview and its developer dice controls remain separate.

The board animates a newly accepted roll in 140 ms tile steps. Only display positions change: the immutable accepted snapshot, command context, phase and available actions remain server-owned. Movement uses board indices rather than pixel offsets, retaining responsive geometry and shared-tile layouts.

Roll identity includes server/game, turn, player, dice, origin and destination. Game revision must advance before a new animation; metadata-only revisions do not replay results. Initial load, refresh and recovery establish a baseline at the current server position. Disconnect, loss of synchronization, game replacement, authoritative corrections and reduced-motion preference changes interrupt the visual path and show the latest accepted position. New rolls cancel older timers. Reduced-motion users receive immediate placement with the same result text.

Landing effects remain pending in `RESOLVING_SPACE`. GO crossing does not apply salary, and dice presentation does not resolve rent, cards, doubles or Jail. #2 may further refine dice visual design; #24 owns active-icon sizing. The sidebar redesign is #54.

Automated coverage includes dice validation, exact/cross-GO paths, duplicated metadata, same-tile players, refresh/shared-identity mounts, reduced motion, reconnect and correction interruption, resize events, cleanup and real provider-to-live-board rendering. Browser visual QA remains part of #46 and the local testing guide.
