const { test, expect, ids } = require('./fixtures.cjs');
const { randomUUID } = require('node:crypto');
async function raw(page, type, payload) {
  await page.evaluate(data => window.__sockets.findLast(socket => socket.readyState === 1).send(JSON.stringify(data)), { type, payload });
}
async function rejection(page, code) {
  await expect.poll(() => page.evaluate(code => window.__received.some(m => m.type === 'lobbyError' && m.payload.code === code), code)).toBe(true);
}
async function phase(server, expected) { await expect.poll(async () => (await server.state()).phase).toBe(expected); }
async function pass(world, page) {
  await expect.poll(async () => (await world.server.state()).phase).not.toBe('AWAITING_ROLL');
  if ((await world.server.state()).pendingPurchase) await page.getByRole('button', { name: 'Pass', exact: true }).click();
  await phase(world.server, 'AWAITING_END_TURN');
}
async function end(world, page) {
  await pass(world, page);
  const turn = (await world.server.state()).turnNumber;
  await page.getByRole('button', { name: 'End Turn', exact: true }).click();
  await expect.poll(async () => (await world.server.state()).turnNumber).toBe(turn + 1);
}
for (const count of [2, 3, 4]) {
  test(`${count} isolated players converge through four cycles and exact/crossed GO`, async ({ world }) => {
    await world.join(count);
    await expect(world.clients[1].page.getByRole('button', { name: 'Start Game', exact: true })).toHaveCount(0);
    await raw(world.clients[1].page, 'startGame', { userId: ids[1] }); await rejection(world.clients[1].page, 'NOT_HOST');
    await world.start();
    for (let cycle = 0; cycle < 4; cycle++) for (let index = 0; index < count; index++) {
      const page = world.clients[index].page, exactGo = cycle === 3 && index === 0;
      if (exactGo) await world.server.call('/dice', { die1: 2, die2: 2 });
      await expect(page.getByRole('button', { name: 'Roll Dice', exact: true })).toBeEnabled();
      for (const client of world.clients.filter(client => client.index !== index)) await expect(client.page.getByRole('button', { name: 'Roll Dice', exact: true })).toBeDisabled();
      await page.getByRole('button', { name: 'Roll Dice', exact: true }).evaluate(button => { button.click(); button.click(); });
      await pass(world, page);
      for (const { page: view } of world.clients) {
        await expect(view.getByRole('status', { name: 'Dice result' })).toContainText(exactGo ? '2 + 2 = 4' : '6 + 6 = 12');
        await expect(view.getByRole('status', { name: 'Landing result' })).toContainText('Cash after landing');
        if (cycle === 3) await expect(view.getByText('Crossed GO', { exact: true })).toBeVisible();
      }
      await end(world, page);
    }
    const state = await world.converge();
    expect(state.turnNumber).toBe(count * 4 + 1); expect(state.activePlayerId).toBe(ids[0]);
    expect(state.players.map(p => p.position)).toEqual([0, ...Array(count - 1).fill(8)]);
    expect(state.players.map(p => p.balance)).toEqual(Array(count).fill(1700));
    expect((await world.server.call('/state')).draws).toBe(count * 4);
  });
}
test('server errors, shared-ID replay, stale-command auto recovery and reset', async ({ world }) => {
  await world.join(2); await world.start();
  const host = world.clients[0].page, guest = world.clients[1].page;
  const shared = await world.clients[0].context.newPage(); await shared.goto(world.app.url + '/game');
  world.clients.push({ context: world.clients[0].context, page: shared, index: 0 });
  await expect(shared.getByRole('button', { name: 'Roll Dice', exact: true })).toBeEnabled();
  await world.server.call('/fail-dice', {}); await host.getByRole('button', { name: 'Roll Dice', exact: true }).click();
  await expect(host.getByRole('alert')).toContainText('Unable to roll dice'); expect((await world.server.call('/state')).draws).toBe(0);
  await host.getByRole('button', { name: 'Roll Dice', exact: true }).click(); await pass(world, host);
  const command = await host.evaluate(() => window.__sent.filter(m => m.type === 'rollDice').at(-1));
  await raw(shared, command.type, command.payload);
  await expect.poll(() => shared.evaluate(id => window.__received.some(m => m.type === 'commandResult' && m.payload.requestId === id && m.payload.replayed), command.payload.requestId)).toBe(true);
  expect((await world.server.call('/state')).draws).toBe(1);
  const state = await world.server.state();
  await raw(guest, 'rollDice', { userId: ids[1], gameId: state.gameId, turnNumber: state.turnNumber, expectedRevision: state.revision, requestId: randomUUID() });
  await rejection(guest, 'NOT_YOUR_TURN'); await end(world, host);
  const ended = await host.evaluate(() => window.__sent.filter(m => m.type === 'endTurn').at(-1));
  await raw(shared, ended.type, ended.payload);
  await expect.poll(() => shared.evaluate(id => window.__received.some(m => m.type === 'commandResult' && m.payload.requestId === id && m.payload.replayed), ended.payload.requestId)).toBe(true);
  await guest.getByRole('button', { name: 'Roll Dice', exact: true }).click(); await pass(world, guest); await end(world, guest);
  await world.server.call('/bump', {});
  await expect.poll(() => host.evaluate(() => window.__received.filter(m => m.type === 'gameState').at(-1)?.payload.revision)).toBe((await world.server.state()).revision);
  await host.evaluate(() => { window.__staleNext = true; });
  await host.getByRole('button', { name: 'Roll Dice', exact: true }).click(); await rejection(host, 'STALE_STATE');
  await expect(host.getByRole('button', { name: 'Roll Dice', exact: true })).toBeEnabled();
  await expect(host.getByRole('button', { name: /synchron/i })).toHaveCount(0);
  await host.getByRole('button', { name: 'Roll Dice', exact: true }).click(); await pass(world, host);
  expect((await world.server.call('/state')).draws).toBe(3); await world.converge();
  await world.server.call('/reset', {});
  for (const page of [host, guest, shared]) {
    await expect(page.getByRole('heading', { name: 'The lobby', exact: true })).toBeVisible();
    await expect(page.getByRole('status', { name: 'Game session notice' })).toContainText('The game was reset');
  }
});
test('refresh and reconnect during movement restore without replay; preview stays independent', async ({ world }) => {
  await world.create(0, { reducedMotion: 'no-preference' }); await world.create(1); await world.start();
  const { page, context } = world.clients[0];
  await world.server.call('/dice', { die1: 2, die2: 5 }); await page.getByRole('button', { name: 'Roll Dice', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Dice result' })).toContainText('2 + 5 = 7');
  await context.setOffline(true); await page.evaluate(() => window.__sockets.filter(s => s.readyState === 1).forEach(s => s.close()));
  await expect(page.getByText(/Showing the last confirmed game/)).toBeVisible();
  await expect(page.getByRole('img', { name: 'Alex: Chance', exact: true })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole('status', { name: 'Game recovery status' })).toContainText('Game state synchronized');
  await page.reload(); await expect(page.getByRole('img', { name: 'Alex: Chance', exact: true })).toBeVisible();
  expect((await world.server.call('/state')).draws).toBe(1); await world.converge();
  const preview = await context.newPage(); await preview.goto(world.app.url + '/board');
  await preview.getByRole('spinbutton', { name: 'Alex (Player 1) spaces to move', exact: true }).fill('3');
  await preview.getByRole('button', { name: 'Move Alex (Player 1) forward', exact: true }).click();
  await expect(preview.getByRole('status', { name: 'Alex (Player 1) current space', exact: true })).toContainText('Baltic Avenue');
  expect((await world.server.state()).players[0].position).toBe(7);
  await expect(page.getByRole('img', { name: 'Alex: Chance', exact: true })).toBeVisible();
});
test('desktop/mobile geometry, keyboard, reduced motion and preview tile details', async ({ world }, testInfo) => {
  await world.join(2); await world.start(); const page = world.clients[0].page;
  const board = page.locator('.live-game-board > .game-board');
  const desktop = await board.boundingBox(), sidebar = await page.getByRole('complementary').boundingBox();
  expect(Math.abs(desktop.width - 810)).toBeLessThan(1); expect(Math.abs(desktop.x + desktop.width / 2 - 800)).toBeLessThan(1);
  expect(sidebar.x + sidebar.width).toBeLessThanOrEqual(desktop.x + 1); expect(Math.abs(desktop.y - sidebar.y)).toBeLessThan(1);
  const roll = page.getByRole('button', { name: 'Roll Dice', exact: true }); await roll.focus(); await expect(roll).toBeFocused(); await page.keyboard.press('Enter');
  await pass(world, page); await expect(page.getByRole('img', { name: 'Alex: Electric Company', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const mobile = await board.boundingBox(); expect(Math.abs(mobile.width - mobile.height)).toBeLessThan(1);
  await page.screenshot({ path: testInfo.outputPath('live-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1600, height: 900 }); await expect(page.getByRole('img', { name: 'Alex: Electric Company', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('live-desktop.png'), fullPage: true });
  const preview = await world.clients[1].context.newPage(); await preview.goto(world.app.url + '/board');
  const boardwalk = preview.getByRole('button', { name: 'View Boardwalk details', exact: true });
  await boardwalk.scrollIntoViewIfNeeded(); await boardwalk.focus(); await preview.keyboard.press('Enter');
  await expect(preview.getByRole('tooltip')).toHaveCount(1); await preview.keyboard.press('Escape'); await expect(preview.getByRole('tooltip')).toHaveCount(0);
  await preview.setViewportSize({ width: 390, height: 844 });
  const mediterranean = preview.getByRole('button', { name: 'View Mediterranean Avenue details', exact: true });
  await mediterranean.scrollIntoViewIfNeeded(); await mediterranean.focus(); await preview.keyboard.press('Enter');
  await expect(preview.getByRole('tooltip')).toBeVisible();
  const card = await preview.getByRole('tooltip').boundingBox(); expect(card.x).toBeGreaterThanOrEqual(0); expect(card.x + card.width).toBeLessThanOrEqual(390);
});

test('trusted fixture controls reject unauthenticated calls and never ship in the production JAR', async ({ world }) => {
  const unauthorized = await fetch(world.server.controlUrl + '/dice', { method: 'POST' });
  expect(unauthorized.status).toBe(403);
  const { spawnSync } = require('node:child_process');
  const path = require('node:path');
  const jar = spawnSync('jar', ['tf', path.resolve(__dirname, '../../server/target/server-1.0-SNAPSHOT.jar')], { encoding: 'utf8' });
  expect(jar.status).toBe(0); expect(jar.stdout).not.toContain('BrowserFixtureServer');
});

test('production taxes, refresh and receipt replay preserve cash and allow the next ordinary turn', async ({ world }) => {
  await world.join(2); await world.start(); const host = world.clients[0].page;
  await world.server.call('/dice', { die1: 2, die2: 2 });
  await host.getByRole('button', { name: 'Roll Dice', exact: true }).click(); await pass(world, host);
  await expect(host.getByRole('status', { name: 'Landing result' })).toContainText('Tax paid: −$200');
  await expect(host.getByRole('status', { name: 'Landing result' })).toContainText('Cash after landing: $1,300');
  const original = await host.evaluate(() => window.__sent.filter(m => m.type === 'rollDice').at(-1));
  await host.reload(); await expect(host.getByRole('status', { name: 'Game recovery status' })).toContainText('Game state synchronized');
  await raw(host, original.type, original.payload);
  await expect.poll(() => host.evaluate(id => window.__received.some(m => m.type === 'commandResult' && m.payload.requestId === id && m.payload.replayed), original.payload.requestId)).toBe(true);
  expect((await world.server.call('/state')).draws).toBe(1); await world.converge();
  await host.getByRole('button', { name: 'End Turn', exact: true }).click();
  await world.clients[1].page.getByRole('button', { name: 'Roll Dice', exact: true }).click();
  await pass(world, world.clients[1].page);
  expect((await world.server.state()).turnNumber).toBe(2);
  await world.converge();
});

test('production purchases restore decisions, debit once, share ownership and allow Pass', async ({ world }) => {
  await world.join(2); await world.start(); const host=world.clients[0].page, guest=world.clients[1].page;
  await world.server.call('/dice', { die1: 1, die2: 2 });
  await host.getByRole('button', { name: 'Roll Dice', exact: true }).click(); await phase(world.server, 'RESOLVING_SPACE');
  const original=(await world.server.state()).pendingPurchase;
  await expect(host.getByRole('group', { name: 'Property purchase decision' })).toContainText('Purchase price: $60');
  await expect(host.getByRole('button', { name: 'End Turn', exact: true })).toBeDisabled();
  await expect(guest.getByText('Waiting for Alex · Seat 1 to decide.')).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Buy Property', exact: true })).toHaveCount(0);
  await host.reload(); await expect(host.getByRole('button', { name: 'Buy Property', exact: true })).toBeEnabled();
  expect((await world.server.state()).pendingPurchase.id).toBe(original.id);
  const shared=await world.clients[0].context.newPage(); await shared.goto(world.app.url+'/game');
  await expect(shared.getByRole('button', { name: 'Buy Property', exact: true })).toBeEnabled();
  const before=await world.server.state();
  await host.getByRole('button', { name: 'Buy Property', exact: true }).evaluate(button=>{button.click();button.click();});
  await phase(world.server,'AWAITING_END_TURN');
  const command=await host.evaluate(()=>window.__sent.filter(m=>m.type==='buyProperty').at(-1));
  await raw(shared,command.type,command.payload);
  await expect.poll(()=>shared.evaluate(id=>window.__received.some(m=>m.type==='commandResult'&&m.payload.requestId===id&&m.payload.replayed),command.payload.requestId)).toBe(true);
  await raw(shared,'passProperty',{...command.payload,requestId:randomUUID(),expectedRevision:before.revision}); await rejection(shared,'STALE_STATE');
  for(const page of [host,guest,shared]) await expect(page.getByLabel('Alex · Seat 1 owned properties')).toContainText('Baltic Avenue');
  let state=await world.converge();expect(state.ownership).toEqual({'baltic-avenue':ids[0]});expect(state.players[0].balance).toBe(1440);
  await host.reload();await expect(host.getByRole('button',{name:'End Turn',exact:true})).toBeEnabled();await end(world,host);
  await world.server.call('/dice',{die1:1,die2:2});
  await guest.getByRole('button',{name:'Roll Dice',exact:true}).click();await phase(world.server,'AWAITING_END_TURN');
  expect((await world.server.state()).pendingPurchase).toBeNull();expect((await world.server.state()).players[1].balance).toBe(1496);await end(world,guest);
  await world.server.call('/dice',{die1:1,die2:1});await host.getByRole('button',{name:'Roll Dice',exact:true}).click();await phase(world.server,'RESOLVING_SPACE');
  await expect(host.getByRole('group',{name:'Property purchase decision'})).toContainText('Reading Railroad');
  await host.getByRole('button',{name:'Pass',exact:true}).click();await phase(world.server,'AWAITING_END_TURN');
  state=await world.converge();expect(state.ownership).toEqual({'baltic-avenue':ids[0]});expect(state.players[0].balance).toBe(1444);
});

test('utility rent uses accepted dice and owner counts, survives replay and refresh, and converges', async ({ world }) => {
  await world.join(2);await world.start();const host=world.clients[0].page,guest=world.clients[1].page;
  async function roll(page,die1,die2,buy=false){
    await world.server.call('/dice',{die1,die2});await page.getByRole('button',{name:'Roll Dice',exact:true}).click();
    await expect.poll(async()=>(await world.server.state()).phase).not.toBe('AWAITING_ROLL');
    if(buy){await page.getByRole('button',{name:'Buy Property',exact:true}).click();await phase(world.server,'AWAITING_END_TURN');}
    else await pass(world,page);
  }
  await roll(host,6,6,true);await end(world,host);await roll(guest,6,6);
  for(const page of [host,guest]){
    await expect(page.getByLabel('Rent payment')).toContainText('Alex · Seat 2 → Alex · Seat 1');
    await expect(page.getByLabel('Rent payment')).toContainText('1 utility owned: accepted dice 12 × 4');
    await expect(page.getByLabel('Rent payment')).toContainText('Rent paid: $48');
  }
  const original=await guest.evaluate(()=>window.__sent.filter(m=>m.type==='rollDice').at(-1));
  let state=await world.converge();expect(state.players.map(p=>p.balance)).toEqual([1398,1452]);
  await guest.reload();await expect(guest.getByLabel('Rent payment')).toContainText('Rent paid: $48');
  await raw(guest,'rollDice',original.payload);
  await expect.poll(()=>guest.evaluate(id=>window.__received.some(m=>m.type==='commandResult'&&m.payload.requestId===id&&m.payload.replayed),original.payload.requestId)).toBe(true);
  state=await world.converge();expect(state.players.map(p=>p.balance)).toEqual([1398,1452]);await end(world,guest);
  await roll(host,6,6);await end(world,host);await roll(guest,1,1);await end(world,guest);
  await roll(host,2,2,true);await end(world,host);await roll(guest,6,6);await end(world,guest);
  await roll(host,1,1);await end(world,host);await roll(guest,1,1);
  for(const page of [host,guest]){
    await expect(page.getByLabel('Rent payment')).toContainText('2 utilities owned: accepted dice 2 × 10');
    await expect(page.getByLabel('Rent payment')).toContainText('Rent paid: $20');
  }
  state=await world.converge();expect(state.players.map(p=>p.balance)).toEqual([1268,1432]);
  expect(state.ownership).toEqual({'electric-company':ids[0],'water-works':ids[0]});
});

test('Go To Jail uses the Jail region, restores across refresh and releases once before a normal roll', async ({ world }) => {
  await world.create(0,{reducedMotion:'no-preference'});await world.create(1);await world.start();
  let host=world.clients[0].page;const guest=world.clients[1].page;
  async function roll(page,die1,die2){await world.server.call('/dice',{die1,die2});await page.getByRole('button',{name:'Roll Dice',exact:true}).click();await pass(world,page);}
  await roll(host,6,6);await end(world,host);await roll(guest,2,2);await end(world,guest);
  await roll(host,6,6);await end(world,host);await roll(guest,3,3);await end(world,guest);
  await roll(host,3,3);
  for(const page of [host,guest]){
    await expect(page.getByRole('img',{name:'Alex: Jail',exact:true})).toBeVisible();
    await expect(page.getByRole('img',{name:'Alex: Just Visiting',exact:true})).toBeVisible();
    await expect(page.getByRole('status',{name:'Jail status'})).toContainText('Sent directly to Jail');
    await expect(page.getByRole('status',{name:'Dice result'})).toContainText('Go To Jail → Jail');
  }
  let state=await world.converge();expect(state.players[0].position).toBe(10);expect(state.players[0].isInJail).toBe(true);expect(state.players[0].balance).toBe(1500);expect(state.lastLanding.salaryAwarded).toBe(0);
  const original=await host.evaluate(()=>window.__sent.filter(m=>m.type==='rollDice').at(-1));
  await host.reload();await expect(host.getByRole('img',{name:'Alex: Jail',exact:true})).toBeVisible();
  const shared=await world.clients[0].context.newPage();await shared.goto(world.app.url+'/game');
  await expect(shared.getByRole('img',{name:'Alex: Jail',exact:true})).toBeVisible();await raw(shared,'rollDice',original.payload);
  await expect.poll(()=>shared.evaluate(id=>window.__received.some(m=>m.type==='commandResult'&&m.payload.requestId===id&&m.payload.replayed),original.payload.requestId)).toBe(true);
  expect((await world.server.call('/state')).draws).toBe(5);await end(world,host);
  await roll(guest,1,1);await end(world,guest);
  const ended=await guest.evaluate(()=>window.__sent.filter(m=>m.type==='endTurn').at(-1));
  for(const page of [host,guest,shared]){
    await expect(page.getByRole('status',{name:'Jail status'})).toContainText('paid $50 to the bank and left Jail on Turn 7');
    await expect(page.getByRole('img',{name:'Alex: Jail',exact:true})).toHaveCount(0);
  }
  state=await world.converge();expect(state.players[0].balance).toBe(1450);expect(state.players[0].position).toBe(10);expect(state.players[0].isInJail).toBe(false);expect(state.activePlayerId).toBe(ids[0]);expect(state.turnNumber).toBe(7);expect((await world.server.call('/state')).draws).toBe(6);
  await raw(guest,'endTurn',ended.payload);await host.reload();await expect(host.getByRole('button',{name:'Roll Dice',exact:true})).toBeEnabled();
  expect((await world.server.state()).players[0].balance).toBe(1450);await roll(host,1,1);
  state=await world.converge();expect(state.lastRoll.origin).toBe(10);expect(state.players[0].position).toBe(12);expect(state.players[0].balance).toBe(1450);expect((await world.server.call('/state')).draws).toBe(7);
});
