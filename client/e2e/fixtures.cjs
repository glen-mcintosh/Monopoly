const { test: base, expect } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const root = path.resolve(__dirname, '../..');
const names = ['Alex', 'Alex', 'Casey', 'Drew'];
const ids = ['user-00000001', 'user-00000002', 'user-00000003', 'user-00000004'];
const phases = { AWAITING_ROLL: 'Awaiting roll', RESOLVING_SPACE: 'Resolving landing', AWAITING_END_TURN: 'Ready to end turn' };

async function staticApp() {
  const build = path.join(root, 'client/build');
  await fs.access(path.join(build, 'index.html'));
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpeg': 'image/jpeg' };
  const server = http.createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      let file = path.resolve(build, '.' + pathname);
      if (!file.startsWith(build + path.sep) && file !== build) { response.writeHead(403).end(); return; }
      try { if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html'); }
      catch { file = path.join(build, 'index.html'); }
      response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
      response.end(await fs.readFile(file));
    } catch { response.writeHead(500).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}
async function backend() {
  try {
    await fs.access(path.join(root, 'server/target/test-classes/io/github/glenmcintosh/monopoly/BrowserFixtureServer.class'));
    await fs.access(path.join(root, 'server/target/server-1.0-SNAPSHOT.jar'));
  } catch { throw new Error('Build browser fixtures first: npm run test:e2e:prepare --prefix client'); }
  const cp = ['server/target/test-classes', 'server/target/server-1.0-SNAPSHOT.jar'].map(file => path.join(root, file)).join(path.delimiter);
  const child = spawn('java', ['-cp', cp, 'io.github.glenmcintosh.monopoly.BrowserFixtureServer'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stderr.on('data', data => { logs = (logs + data).slice(-5000); });
  const lines = createInterface({ input: child.stdout });
  const closed = new Promise(resolve => { child.once('exit', resolve); child.once('error', resolve); });
  const stop = async () => {
    if (child.pid && child.exitCode == null && child.signalCode == null) {
      child.kill('SIGTERM');
      let timer;
      await Promise.race([closed, new Promise(resolve => { timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 5000); })]);
      clearTimeout(timer); await closed;
    }
    lines.close();
  };
  let ready;
  try {
    ready = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Fixture startup timed out: ${logs}`)), 15000);
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`Fixture exited ${code}: ${logs}`)); });
      lines.on('line', line => {
        if (line.startsWith('BROWSER_FIXTURE ')) { clearTimeout(timer); resolve(JSON.parse(line.slice(16))); }
      });
    });
  } catch (error) { await stop(); throw error; }
  const call = async (endpoint, data) => {
    const response = await fetch(ready.controlUrl + endpoint, {
      method: data === undefined ? 'GET' : 'POST', headers: { 'X-Fixture-Key': ready.key, 'Content-Type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    if (!response.ok) throw new Error(`Fixture ${endpoint}: ${await response.text()}`);
    return response.json();
  };
  return { ...ready, call, state: async () => (await call('/state')).snapshot, close: stop };
}

const test = base.extend({
  app: [async ({}, use) => { const app = await staticApp(); try { await use(app); } finally { await app.close(); } }, { scope: 'worker' }],
  world: async ({ browser, app }, use) => {
    const server = await backend(); const clients = [];
    const create = async (index, options = {}) => {
      const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1600, height: 900 }, ...options });
      await context.addInitScript(({ id, endpoint }) => {
        localStorage.setItem('monopoly.playerId', id);
        window.__sockets = []; window.__received = []; window.__sent = [];
        const NativeSocket = window.WebSocket;
        window.WebSocket = class extends NativeSocket {
          constructor(url, protocols) {
            super(endpoint, protocols); // Never contact a developer's configured real game server.
            window.__sockets.push(this);
            this.addEventListener('message', event => window.__received.push(JSON.parse(event.data)));
          }
          send(message) {
            const data = JSON.parse(message);
            if (window.__staleNext && ['rollDice', 'endTurn'].includes(data.type)) {
              data.payload.expectedRevision = Math.max(1, data.payload.expectedRevision - 1); window.__staleNext = false;
              message = JSON.stringify(data);
            }
            window.__sent.push(data); return super.send(message);
          }
        };
      }, { id: ids[index], endpoint: server.wsUrl });
      const page = await context.newPage(); const client = { context, page, index };
      clients.push(client); await page.goto(app.url + '/game');
      await page.getByLabel('Your display name').fill(names[index]);
      await page.getByRole('button', { name: 'Join Lobby', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Joined', exact: true })).toBeDisabled();
      return client;
    };
    const world = {
      server, clients, app, create,
      join: async count => { for (let index = 0; index < count; index++) await create(index); },
      start: async () => {
        await clients[0].page.getByRole('button', { name: 'Start Game', exact: true }).click();
        for (const { page } of clients) await expect(page.getByRole('heading', { name: 'Game in progress', exact: true })).toBeVisible();
      },
      converge: async () => {
        const state = await server.state();
        for (const { page } of clients) {
          if (page.isClosed()) continue;
          await expect(page.getByRole('heading', { name: `Turn ${state.turnNumber}`, exact: true })).toBeVisible();
          await expect(page.getByText(`Phase: ${phases[state.phase]}`, { exact: true })).toBeVisible();
          const active = state.players.find(player => player.userId === state.activePlayerId);
          await expect(page.getByText(new RegExp(`Active player: ${active.displayName} · Seat ${active.number}`))).toBeVisible();
          for (const player of state.players) {
            const item = page.getByRole('list', { name: 'Player legend' }).getByRole('listitem').filter({ has: page.getByText(`Token ${player.number}`, { exact: true }) });
            await expect(item.getByRole('heading', { name: player.displayName, exact: true })).toBeVisible();
            await expect(item).toContainText(`$${player.balance.toLocaleString('en-US')}`);
          }
          await expect(page.locator('.live-game-board .player-piece')).toHaveCount(state.players.length);
          for (const player of state.players) {
            const tile = page.locator('.live-game-board .game-board > .tile').nth(player.position);
            const rgb = `rgb(${[1, 3, 5].map(offset => parseInt(player.color.slice(offset, offset + 2), 16)).join(', ')})`;
            await expect.poll(() => tile.locator('.player-piece').evaluateAll(nodes => nodes.map(node => node.style.color))).toContain(rgb);
          }
          await expect.poll(() => page.evaluate(() => window.__received.filter(m => m.type === 'gameState' || m.type === 'gameSync')
            .map(m => m.type === 'gameSync' ? m.payload.snapshot : m.payload).sort((a, b) => b.stateVersion - a.stateVersion)[0])).toEqual(state);
        }
        return state;
      },
    };
    try { await use(world); } finally {
      for (const context of new Set(clients.map(client => client.context))) await context.close();
      await server.close();
    }
  },
});
module.exports = { test, expect, names, ids };
