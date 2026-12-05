# Shared-game browser regression coverage

The Playwright suite runs the production React build against real Jetty WebSockets. Each test owns a new Java fixture process, new in-memory game and OS-assigned loopback ports. Each player has an isolated browser context and a deterministic generated identity; two players intentionally share the display name Alex. A shared-ID scenario explicitly opens a second tab in the same context. The static app server also uses an ephemeral port and is closed by the worker fixture.

## Run locally

Use Node 22, Yarn 1.22.22 and Java 17 or 21:

```sh
yarn --cwd client install --frozen-lockfile
npm run test:e2e:prepare --prefix client
cd client
npx playwright install chromium
npm run test:e2e
```

Preparation builds the production UI and compiles/packages Java test sources. Build first, then run browsers; do not run Maven clean/build concurrently with a browser run that uses its target files. Playwright owns app and backend startup/teardown; an existing development server is never reused. A missing preparation step produces an explicit startup error.

To run with an installed Chrome instead of the pinned Playwright browser on Linux:

```sh
E2E_CHROME_PATH=/usr/bin/google-chrome npm run test:e2e --prefix client
```

Standalone preview checks need only the client build and browser, without Java or a running WebSocket server:

```sh
npm run build --prefix client
npm run test:e2e:preview --prefix client
```

Those tests close attempted WebSocket connections before any real server is contacted. The full suite uses fixed server outcomes rather than statistical rolls. It covers 2–4 players, host gating, duplicate names, legal actions, duplicate UI clicks, shared-ID roll/end-turn receipt replay, stale revisions and automatic resync, dice failure, four turn cycles, exact/crossed GO, convergence of server snapshots and rendered marker positions, refresh/reconnect during movement, reset, preview isolation, keyboard controls, reduced motion and desktop/mobile geometry.

## Trusted fixture boundary

`BrowserFixtureServer` lives under `server/src/test/java` and is excluded from the executable JAR. The suite verifies that boundary. Its loopback-only control server requires an unpredictable per-process key held by the Node runner, never injected into browser pages. Tests verify unauthenticated controls are rejected. Browser instrumentation redirects the app WebSocket to the isolated fixture regardless of a developer's configured URL and records/perturbs protocol frames; the real backend still validates every command.

Only this fixture injects exact dice. Ordinary turns use the production landing resolver and End Turn command; there is no fixture control that completes a landing. Test-only reflection publishes metadata revisions for recovery checks. Explicit controls can request a dice-provider failure, metadata change and development reset. Production salary and taxes are checked against rendered cash, including refresh and exact receipt replay. Unowned properties require production Buy/Pass actions. Coverage includes pending-decision refresh, shared-ID purchase replay, ownership convergence and already owned landings. Rent coverage includes street payments, one/two-utility ownership and accepted dice, refresh/replay and both balances. Jail coverage verifies direct transfer, distinct Jail/Just Visiting marker regions, refresh/shared-ID replay and a single automatic release fee before the normal roll.

## CI and diagnostics

`.github/workflows/frontend.yml` installs the existing Yarn lockfile, runs component/provider tests, builds the UI/test fixture, installs Chromium/system dependencies and runs browser checks. Actions are pinned to immutable commit SHAs. There is one browser worker, bounded retries/timeouts, isolated ports and fixture teardown, with no fixed sleeps for game progress. Java 17/21 backend verification remains in its own workflow.

Failure screenshots/traces and the HTML report are uploaded for seven days. Local `client/test-results/` and `client/playwright-report/` outputs are ignored. Representative screenshots are artifacts, not committed visual baselines; reviewed screenshot baselines and cross-platform visual comparison policy remain #15. Do not adopt or update a visual baseline automatically to hide a failure. Manual testing guides remain ignored under `docs/testing/`.
