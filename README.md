# Monopoly

A React Monopoly board with a Java WebSocket server. Players join with a browser-persisted generated identity, choose a display name, and receive an assigned color. The live game synchronizes turns, dice, movement, GO salary, fixed taxes, property purchases, rent and simplified Jail rules across players. Cards and insolvency are upcoming work. `/board` remains a separate local preview.

## Project structure

```text
client/
  public/             Static files and original board reference artwork
  src/
    board/            Board spaces, decks, player markers, and legend
    context/          Local board preview state
    css/              Existing shared and component styles
    display/          Shared detail cards, modal, and preview interaction hook
    lobby/            Lobby screen and profile form
    players/          Shared player icon and color palette
    preview/          Board preview controls and lobby developer tools
    App.js            Routes: / for the lobby, /board for the board preview
    Game.jsx          Board preview composition
    WebSocketProvider.js  Connection, reconnects, and server profile snapshots
server/
  src/main/java/io/github/glenmcintosh/monopoly/
    Server.java        Executable entry point and Jetty setup
    LobbyService.java  Authoritative lobby state and message handling
    LobbyWebSocket.java  WebSocket transport adapter
    game/             Transport-independent game state and initialization
  src/test/java/io/github/glenmcintosh/monopoly/
                      Service tests and real WebSocket integration tests
```

Client tests live beside the components they cover. Java follows the standard Maven `src/main/java` and `src/test/java` layout, using the project package `io.github.glenmcintosh.monopoly`.

## Run locally

Prerequisites: Node.js/npm, Java 17 or newer, and Maven.

Start the server in one terminal:

```sh
cd server
mvn package
java -jar target/server-1.0-SNAPSHOT.jar
```

Start the client in another terminal:

```sh
cd client
npm ci
npm start
```

Open `http://localhost:3000/` for the lobby or `http://localhost:3000/board` for the board preview. The board can display sample players when there is no lobby profile, but the application currently still opens a WebSocket connection on both routes. Preview movement is local to each browser.

The client defaults to `ws://localhost:8080`. To change it, copy `client/.env.example` to `client/.env.local`, set `REACT_APP_WS_URL`, and restart the client.

Server environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `LOBBY_PORT` | `8080` | WebSocket listener port |
| `LOBBY_RECONNECT_GRACE_MS` | `15000` | Seat reservation after the last connection for an identity closes |
| `LOBBY_DEV_TOOLS` | `false` | Allow the shared lobby reset operation |

Lobby reset controls appear only in a development client when the server enables them. Board preview controls retain their existing behavior in development and production builds.

## Validation

From the repository root:

```sh
CI=true npm test --prefix client -- --watchAll=false --runInBand
npm run build --prefix client
mvn -f server/pom.xml clean verify
```

The Java suite includes real WebSocket connections on ephemeral ports. The packaged JAR's manifest points to `io.github.glenmcintosh.monopoly.Server`.

Build output is ignored. Manual testing guides stay local under `docs/testing/`; existing `docs/*-testing.md` files are also ignored. Automated tests and project reference documentation are committed.

The [game initialization protocol](docs/game-initialization.md) describes the first Backend Foundation milestone. It exposes backend game start and snapshots; the [turn state protocol](docs/turn-state.md) adds phases and validated end-turn. The [dice and movement protocol](docs/dice-and-movement.md) adds authoritative rolls and positions. Live turns, movement and ordinary landing resolution are available in the shared game.

To test server dice without the browser console, join two players in separate browser profiles, open `/board` as the host, and use **Server dice test → Start server game → Roll test dice** in the preview panel. Dice and the authoritative destination are displayed there; board marker movement remains local preview state.

[Validated game commands and retries](docs/game-commands.md) documents the required request IDs/revisions for turn actions and the bounded receipt journal. The existing dice-test controls supply this metadata; reload the frontend and restart the updated server together.

[Full snapshots and recovery](docs/game-sync.md) documents syncGame, server-instance/state-version metadata, reset/restart detection, and the shared provider's recovery gates. The dice-test panel retains confirmed results while recovering; the board is still a local preview.


Backend Foundation lifecycle coverage runs through the real WebSocket transport for 2–4 clients, including turn/movement wraparound, retries, reconnects, races, and reset. See the [server automation reference](server/README.md#automated-backend-verification) for focused commands and fixture boundaries. [Backend CI](.github/workflows/backend.yml) verifies Java 17/21 and executable JAR packaging; browser/visual checks remain separate work.

The lobby at `/` (also `/game`) now opens the shared game when the server confirms it has started. Only the confirmed host can start with 2–4 connected players. Refresh restores that view; unjoined visitors can view an ongoing game without taking a seat. `/board` remains the standalone local preview. Live turn controls and movement animation use authoritative server snapshots.

The [server-owned board rules catalog](docs/board-rules-catalog.md) defines the first-playable story's validated board indices and economic facts. Its gameplay effects are implemented incrementally under #62; the catalog ticket alone does not complete landing resolution.

[Ordinary landing resolution](docs/ordinary-landings.md) describes automatic GO salary, taxes, pending obligations and current gameplay limitations.

[Property purchases](docs/property-purchases.md) documents Buy/Pass decisions, ownership and validated command recovery.

[Property rent](docs/property-rent.md) describes server-owned street, railroad and utility payments and pending player debts.

[Simplified Jail rules](docs/jail-rules.md) documents direct transfers and automatic paid release on the next connected active turn.
