/** The page as it opens with a double-click: from the disk, without a server. */
import { expect, type Page, test } from '@playwright/test';

const INDEX = new URL('../site/index.html', import.meta.url).href;
const open = async (page: Page, hash = '') => {
  await page.goto(`${INDEX}${hash}`);
  await expect(page.locator('main h1')).toBeVisible();
};
const problems = (page: Page) => {
  const list: string[] = [];
  page.on('pageerror', (e) => list.push(e.message));
  page.on('requestfailed', (r) => { if (!/ABORTED/.test(r.failure()?.errorText ?? '')) list.push(r.url()); });
  return list;
};

test('every page opens, and every link on it leads somewhere', async ({ page }) => {
  test.setTimeout(400_000);
  const list = problems(page);
  await page.addInitScript(() => {
    // Models have a test of their own.
    HTMLCanvasElement.prototype.getContext = () => null;
    const parse = JSON.parse;
    JSON.parse = (...a) => { const v = parse(...a); if (v?.beings && v?.quests) (window as any).ALL = v; return v; };
  });
  await open(page);
  const { pages, bad } = await page.evaluate(async () => {
    const all = (window as any).ALL as Record<string, { id: number | string }[]>;
    const todo = ['#/', ...[...document.querySelectorAll('nav a[href^="#"]')].map((a) => a.getAttribute('href')!)];
    for (const [k, l] of Object.entries({ item: all.items, monster: all.beings, npc: all.npcs, quest: all.quests, skill: all.skills, map: all.maps })) for (const x of l) todo.push(`#/${k}/${x.id}`);
    const seen = new Set(todo);
    const bad: string[] = [];
    let pages = 0;
    for (let h = todo.shift(); h; h = todo.shift()) {
      pages++;
      location.hash = h;
      await new Promise<void>((done) => { const c = new MessageChannel(); c.port1.onmessage = () => setTimeout(done, 0); c.port2.postMessage(0); });
      await new Promise((done) => setTimeout(done, 1));
      const main = document.querySelector('main')!;
      const texts: string[] = [];
      const walk = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) texts.push((walk.currentNode as Text).data);
      const text = texts.join('|');
      const title = main.querySelector('h1')?.textContent;
      if (!title || title === 'Page not found') bad.push(`${h}: ${title ?? 'empty'}`);
      const odd = /\bNaN\b|undefined|\[object|Infinity(?! Staff)|\{\w+:\d+|ï¿½|\ufffd/.exec(text);
      if (odd) bad.push(`${h}: ${text.slice(Math.max(0, odd.index - 30), odd.index + 30)}`);
      for (const a of main.querySelectorAll('a[href^="#"]')) {
        const to = a.getAttribute('href')!;
        if (!seen.has(to)) { seen.add(to); todo.push(to); }
      }
    }
    return { pages, bad };
  });
  expect(bad).toEqual([]);
  expect(list).toEqual([]);
  expect(pages).toBeGreaterThan(15_000);
});

test('search finds by name and by ID', async ({ page }) => {
  await open(page);
  await page.keyboard.press('/');
  await page.keyboard.type('mystic flow');
  await page.keyboard.press('Enter');
  await expect(page.locator('main h1')).toContainText('Mystic Flower');
  await page.keyboard.press('/');
  await page.keyboard.type('551');
  await expect(page.locator('header.top')).toContainText('Evil Tribal Shaman');
});

test('favourites, notes and finished quests stay', async ({ page }) => {
  await open(page, '#/quest/100');
  await page.getByRole('checkbox').first().check();
  await open(page, '#/item/1');
  await page.locator('main button[aria-pressed]').first().click();
  await page.getByRole('button', { name: 'Write a note' }).click();
  await page.locator('main textarea').fill('Sell the spare ones');
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('main textarea')).toHaveValue('Sell the spare ones');
  await open(page, '#/mine');
  await expect(page.locator('main')).toContainText('Short Sword');
  await expect(page.locator('main')).toContainText('Sell the spare ones');
  await expect(page.locator('main')).toContainText('1 of');
});

test('a map shows its monsters and zooms', async ({ page }) => {
  const list = problems(page);
  await open(page, '#/map/garner?show=185');
  await page.waitForTimeout(500);
  await page.locator('main canvas, main .map').first().hover();
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(500);
  expect(list).toEqual([]);
});

for (const [what, hash] of [['a sword', '#/item/1'], ['a monster', '#/monster/551'], ['a fairy', '#/item/183'], ['a mount', '#/item/9504'], ['a ship', '#/ships'], ['a person', '#/npc/178']]) {
  test(`3D: ${what}`, async ({ page }) => {
    const list = problems(page);
    await open(page, hash);
    await expect(page.locator('.model-box')).toHaveAttribute('data-state', 'shown', { timeout: 30_000 });
    expect(list).toEqual([]);
  });
}

test('creatures whose bones are stretched keep their shape', async ({ page }) => {
  await open(page, '#/monster/260');
  await expect(page.locator('.model-box')).toHaveAttribute('data-state', 'shown', { timeout: 30_000 });
  const tall = await page.evaluate(async () => {
    const stage = window.WikiViewer!.stage(document.body.appendChild(document.createElement('canvas')));
    await stage.being(260);
    const box = (stage as unknown as { beast: { bounds: () => { min: { z: number }; max: { z: number } } } }).beast.bounds();
    stage.dispose();
    return box.max.z - box.min.z;
  });
  expect(tall).toBeGreaterThan(1);
  expect(tall).toBeLessThan(5);
});

test('a map can be walked through in 3D', async ({ page }) => {
  test.setTimeout(180_000);
  const list = problems(page);
  await open(page, '#/map/garner?x=2223&y=2785');
  await page.getByRole('button', { name: 'Walk in 3D' }).click();
  const walk = page.locator('.walk');
  await expect(walk).toHaveAttribute('data-state', 'shown', { timeout: 60_000 });
  await expect(page.locator('.map-at')).toContainText('Argent City', { timeout: 60_000 });
  // Somebody stands there with a name, and tells who they are.
  const senna = page.locator('.walk-names button', { hasText: 'Senna' });
  await expect(senna).toBeVisible({ timeout: 60_000 });
  await senna.dispatchEvent('click');
  await expect(page.locator('.map-card')).toContainText('Senna');
  const place = async () => (await page.locator('.map-at').textContent())!.match(/\d+/g)!.slice(0, 2).map(Number);
  const [x, y] = await place();
  await walk.locator('canvas').focus();
  await page.keyboard.down('w');
  await expect.poll(async () => (await place())[1], { timeout: 60_000 }).toBeLessThan(y - 5);
  await page.keyboard.up('w');
  expect(Math.abs((await place())[0] - x)).toBeLessThan(4);
  await page.getByRole('button', { name: 'Flat map' }).click();
  await expect(page.getByRole('button', { name: 'Walk in 3D' })).toBeVisible();
  expect(list).toEqual([]);
});

test('fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const hash of ['', '#/items', '#/item/1', '#/monster/551', '#/quest/100', '#/map/garner', '#/map/teampk?view=3d&x=48&y=48', '#/exp', '#/guide/forging']) {
    await open(page, hash);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), hash).toBeLessThanOrEqual(390);
  }
});
