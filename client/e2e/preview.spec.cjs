const { test, expect } = require('./fixtures.cjs');

// Does not request the `world` fixture: no Java process or real game is used.
for (const viewport of [{ width: 1600, height: 900 }, { width: 390, height: 844 }]) {
  test(`standalone preview tile details at ${viewport.width}px without a backend`, async ({ browser, app }, testInfo) => {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    await context.routeWebSocket('**/*', socket => socket.close());
    try {
      const page = await context.newPage(); await page.goto(app.url + '/board');
      const board = page.locator('.game-board'); await expect(board).toBeVisible();
      const trigger = page.getByRole('button', { name: 'View Boardwalk details', exact: true });
      await trigger.scrollIntoViewIfNeeded(); await trigger.focus(); await page.keyboard.press('Enter');
      const card = page.getByRole('tooltip'); await expect(card).toHaveCount(1); await expect(card).toContainText('$400');
      const bounds = await card.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
      expect(bounds.y).toBeGreaterThanOrEqual(0); expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
      await page.keyboard.press('Escape'); await expect(card).toHaveCount(0);
      const another = page.getByRole('button', { name: 'View Mediterranean Avenue details', exact: true });
      await another.scrollIntoViewIfNeeded(); await another.hover(); await expect(card).toHaveCount(1);
      await another.click(); await expect(card).toHaveCount(1);
      await expect(card).toContainText('Mediterranean Avenue');
      await page.keyboard.press('Escape'); await expect(card).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await board.screenshot({ path: testInfo.outputPath('preview-board.png') });
    } finally { await context.close(); }
  });
}
