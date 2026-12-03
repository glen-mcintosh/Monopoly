# Monopoly client

React board preview and lobby UI. See the [project README](../README.md) for the full structure, server configuration, and development workflow.

From this directory:

```sh
npm ci
npm start
```

Open `http://localhost:3000/` for the lobby and `/board` for the board preview. Board movement controls are for inspection and do not enforce game rules.

```sh
CI=true npm test -- --watchAll=false --runInBand
npm run build
```

The WebSocket endpoint defaults to `ws://localhost:8080`. Copy `.env.example` to `.env.local` to configure it; restart the development server after changing the value.

Components are grouped by purpose in `src/board`, `src/lobby`, `src/players`, `src/display`, and `src/preview`. Existing styles remain in `src/css`; tests stay beside the components they cover. `src/context` holds local board preview state.
