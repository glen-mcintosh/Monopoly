# Authoritative board rules catalog

Story #62 introduces a deliberately limited first playable game. Its first ticket #63 adds server rule facts, not the complete gameplay loop. Runtime ownership, player cash, decisions and payment transactions belong in authoritative game state, not this immutable catalog.

## Source and loading

`server/src/main/resources/board/first-playable-v1.json` is packaged in the executable server JAR. `BoardCatalog.standard()` loads it once, validates it before use, and exposes immutable rules and indexed/ID-based space lookups. The current starting balance reads from this catalog; the board size remains 40. The [ordinary landing resolver](ordinary-landings.md) now uses these facts for GO salary and fixed taxes. Unaffordable taxes remain pending; other ordinary landings enable End Turn.

Each ordered space has a stable lowercase ID, zero-based board index, display name and explicit rule type. Streets add purchase price, unimproved base rent and color group; railroads/utilities add purchase price and use shared rent tiers/multipliers; taxes add a fixed tax amount. Neutral spaces have no monetary fields. GO, Jail/Just Visiting, Free Parking and Go To Jail occupy their existing corner indices. Repeated Chance/Chest names have distinct index-suffixed IDs.

Validation rejects incomplete/duplicate/out-of-order indices, duplicate or malformed IDs, unsupported categories/schema/ruleset, missing/irrelevant monetary fields, fractional/negative/zero/overflow/string amounts, invalid group membership, invalid corner positions and malformed rent tiers. Collections are defensive copies. CSS, images and ownership fields are rejected so rule data does not become a second layout or mutable game store.

## Edition assumptions and planned rules

Names, existing prices, taxes and unimproved street rents match this repository's current US board in `client/src/board/BoardConfig.jsx`. The frontend contract test checks all 40 entries, including color groups, so changes to either side must update the corresponding facts. Building rent schedules and house prices in the display configuration remain presentation-only future scope.

The shared defaults are $1500 starting cash, $200 GO salary, $50 Jail release fee, 2× unimproved street rent for a complete color group, railroad tiers $25/$50/$100/$200, and utility multipliers 4×/10×. Reference: [Hasbro's published Monopoly instructions](https://www.hasbro.com/common/instruct/0009.pdf). This catalog preserves the project's current fixed tax amounts; it does not claim every printed edition has identical tax rules.

`FIRST_PLAYABLE_V1` is our explicit initial product scope, not a complete standard-rules implementation: Buy/Pass without auctions; no houses/hotels, mortgages or trading; Chance/Chest show a no-effect placeholder; doubles do not grant extra rolls; Jail uses a paid release on the next turn; unaffordable mandatory payments use cash-only insolvency. The parent story documents these intentional differences. The corresponding gameplay tickets must implement and explain them before the story is considered playable. Catalog values alone do not activate any of those effects.

## Contract checks

`BoardCatalogTest` verifies loading, prices, topology, immutability and invalid input. `BoardRulesContract.test.js` compares the display board with the server resource, without importing server files into the production client bundle. Existing browser fixtures load main classes/resources from the packaged JAR and keep trusted fixture hooks outside it. CI runs the Java and frontend/browser suites when server rule data changes.

```sh
mvn -f server/pom.xml clean verify
CI=true npm test --prefix client -- --watchAll=false --runInBand
npm run test:e2e --prefix client
```

Prepare the browser artifacts first as documented in [browser lifecycle coverage](browser-lifecycle.md); do not rebuild/clean Java targets concurrently with an active browser run. Manual testing notes remain local/ignored under `docs/testing/`.
