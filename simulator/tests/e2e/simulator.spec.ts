import { expect, type Page, test } from '@playwright/test';

/** Opens the page and fails the test on any error that the page reports. */
async function open(page: Page, path = '/') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(path);
  await expect(page.getByRole('tablist')).toBeVisible({ timeout: 20_000 });
  // Drawing without a graphics card is slow; the tests do not need the movement.
  await page.getByRole('button', { name: 'Freeze' }).click();
  return errors;
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name }).click();
const stat = async (page: Page, key: string) => Number((await page.locator(`.sheet [data-stat=${key}] .num`).textContent())!.replace(/,/g, ''));

/** The Max button in the row of a stat. */
const maxOf = (page: Page, name: string) =>
  page.locator('.stat').filter({ has: page.getByRole('textbox', { name, exact: true }) }).getByRole('button', { name: 'Max' });

async function champion(page: Page) {
  await page.getByRole('radio', { name: 'Carsise' }).click();
  await page.getByRole('radio', { name: 'Champion' }).click();
  await page.getByRole('textbox', { name: 'level' }).fill('80');
  await page.getByRole('textbox', { name: 'level' }).press('Enter');
}

test('class, level and stat points change the sheet inside the rules', async ({ page }) => {
  const errors = await open(page);
  await expect(page.getByRole('radio', { name: 'Champion' })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Carsise' }).click();
  await page.getByRole('radio', { name: 'Champion' }).click();
  // The class brings its level.
  await expect(page.getByRole('textbox', { name: 'level' })).toHaveValue('40');
  await page.getByRole('textbox', { name: 'level' }).fill('80');
  await page.getByRole('textbox', { name: 'level' }).press('Enter');
  await expect(page.getByTestId('stat-points')).toHaveText('136 left');
  await maxOf(page, 'Strength').click();
  await expect(page.getByTestId('stat-points')).toHaveText('41 left');
  await page.getByRole('textbox', { name: 'Constitution' }).fill('99');
  await page.getByRole('textbox', { name: 'Constitution' }).press('Enter');
  // Only what is left can be spent.
  await expect(page.getByRole('textbox', { name: 'Constitution' })).toHaveValue('46');
  expect(await stat(page, 'MXATK')).toBe(260);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('stat-points')).toHaveText('41 left');
  expect(errors).toEqual([]);
});

test('equipment, sockets, gems and upgrades', async ({ page }) => {
  const errors = await open(page);
  await champion(page);
  await tab(page, 'Equipment');
  await page.locator('[data-slot="9"]').click();
  await page.getByLabel('Item type').selectOption({ label: 'Greatsword' });
  const bare = await stat(page, 'MXATK');
  const first = page.locator('[data-item]').first();
  await first.hover();
  await expect(page.locator('.sheet [data-stat=MXATK] .change.up')).toBeVisible();
  await first.click();
  await expect.poll(() => stat(page, 'MXATK')).toBeGreaterThan(bare);
  const plain = await stat(page, 'MNATK');

  await page.getByRole('button', { name: /Add a socket/ }).click();
  await page.getByRole('button', { name: 'Place a gem' }).click();
  await page.locator('.gems button', { hasText: 'Furious Gem' }).click();
  await expect.poll(() => stat(page, 'MNATK')).toBeGreaterThan(plain);
  await page.getByRole('button', { name: /Raise .* Gem level/ }).click();
  await page.getByRole('button', { name: /Raise .* Gem level/ }).click();
  await expect(page.locator('.gem')).toContainText('Level 4: 45% chance');
  const gemmed = await stat(page, 'MNATK');
  await page.getByRole('textbox', { name: 'upgrade level' }).fill('10');
  await page.getByRole('textbox', { name: 'upgrade level' }).press('Enter');
  await expect.poll(() => stat(page, 'MNATK')).toBeGreaterThan(gemmed);

  // A shield does not go with a two-handed sword.
  await page.locator('[data-slot="6"]').click();
  await page.getByLabel('Item type').selectOption({ label: 'Shield' });
  if (await page.locator('[data-item]:enabled').count()) {
    await page.locator('[data-item]:enabled').first().click();
    await expect(page.locator('[data-slot="9"]')).not.toHaveClass(/filled/);
  }
  expect(errors).toEqual([]);
});

test('items for others are explained, not wearable', async ({ page }) => {
  await open(page);
  await tab(page, 'Equipment');
  await page.locator('[data-slot="2"]').click();
  const mine = await page.locator('.left').last().textContent();
  await page.getByLabel(/Also show/).check();
  expect(await page.locator('.left').last().textContent()).not.toBe(mine);
  await expect(page.locator('[data-item]:disabled').first()).toContainText(/Only for|Needs level/);
});

test('fashion: outfits, single pieces and weapon looks', async ({ page }) => {
  const errors = await open(page);
  await tab(page, 'Fashion');
  const hp = await stat(page, 'MXHP');
  await page.getByLabel('Search outfits').fill('Mario');
  const mario = page.locator('[data-outfit="5637,5638,5639,5640"]');
  await mario.click();
  await expect(mario).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.slots .filled')).toHaveCount(4);
  await expect(page.locator('.missing')).toHaveCount(0);
  // Fashion changes no stats.
  expect(await stat(page, 'MXHP')).toBe(hp);
  await page.getByRole('button', { name: 'Fashion shown' }).click();
  await expect(page.getByRole('button', { name: 'Fashion shown' })).toHaveAttribute('aria-pressed', 'false');

  // Another outfit without a hat takes the old hat off, and shows fashion again.
  await page.getByLabel('Search outfits').fill('Warrior Frock');
  await page.locator('[data-outfit="5381,5382,5383"]').click();
  await expect(page.locator('.slots .filled')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Fashion shown' })).toHaveAttribute('aria-pressed', 'true');

  // A weapon look asks for its weapon.
  await page.locator('[data-slot="28"]').click();
  await page.locator('[data-item]').first().click();
  await expect(page.locator('.slots .filled')).toHaveCount(4);
  await page.getByRole('button', { name: 'Pick one' }).click();
  await expect(page.getByRole('tab', { name: 'Equipment' })).toHaveAttribute('aria-selected', 'true');
  await page.getByLabel('Item type').selectOption({ label: 'Sword' });
  await page.locator('[data-item]').first().click();
  await tab(page, 'Fashion');
  await expect(page.getByRole('button', { name: 'Pick one' })).toHaveCount(0);

  await page.reload();
  await tab(page, 'Fashion');
  await expect(page.locator('.slots .filled')).toHaveCount(4);
  await page.getByRole('button', { name: 'Take all off' }).click();
  await expect(page.locator('.slots .filled')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Fashion shown' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('skills follow class, prerequisites and points, and buffs count', async ({ page }) => {
  const errors = await open(page);
  await champion(page);
  await tab(page, 'Equipment');
  await page.locator('[data-slot="9"]').click();
  await page.getByLabel('Item type').selectOption({ label: 'Greatsword' });
  await page.locator('[data-item]').first().click();
  await tab(page, 'Skills');
  await expect(page.getByTestId('skill-points')).toHaveText('75 skill points left');
  // Learning Berserk brings what it needs.
  const berserk = page.locator('[data-skill="84"]');
  await berserk.getByRole('button', { name: 'Raise Berserk level' }).click();
  await expect(page.locator('[data-skill="81"]')).toHaveClass(/known/);
  const speed = await stat(page, 'ASPD');
  await berserk.getByRole('button', { name: 'Switch on' }).click();
  await expect.poll(() => stat(page, 'ASPD')).toBeGreaterThan(speed);
  await expect(page.locator('.sheet')).toContainText('With Berserk running');
  // Giving up the skill below takes it away again.
  await page.locator('[data-skill="81"]').getByRole('button', { name: 'Lower Illusion Slash level' }).click();
  await expect(berserk).not.toHaveClass(/known/);
  await expect(page.locator('.sheet')).not.toContainText('running');
  expect(errors).toEqual([]);
});

test('damage against a monster, and playing an attack', async ({ page }) => {
  const errors = await open(page);
  await champion(page);
  await tab(page, 'Damage');
  await page.getByLabel('Search monsters').fill('Rock Golem');
  await page.locator('[data-monster]').first().click();
  await expect(page.getByTestId('monster')).toContainText('Rock Golem');
  await expect(page.locator('[data-attack]').first()).toContainText('Average');
  await page.getByRole('button', { name: 'Play Bare Hand' }).click();
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});

test('save, compare, link and reload', async ({ page, context }) => {
  const errors = await open(page);
  await champion(page);
  await tab(page, 'Builds');
  await page.getByRole('textbox', { name: 'Name' }).fill('One');
  await page.getByRole('textbox', { name: 'Name' }).press('Tab');
  await page.locator('.panel').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-build="One"] img')).toHaveAttribute('src', /^data:image/);

  await tab(page, 'Character');
  await maxOf(page, 'Strength').click();
  await tab(page, 'Builds');
  await page.getByRole('checkbox', { name: 'Compare One' }).first().check();
  await page.getByRole('checkbox', { name: 'Compare One' }).last().check();
  await page.getByRole('button', { name: 'Compare (2 of 2)' }).click();
  await expect(page.getByRole('dialog').locator('tr', { hasText: 'Strength' })).toContainText('−95');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Nothing changed, so there is nothing new to undo; the arrow keys walk through choices.
  await tab(page, 'Character');
  await page.getByRole('radio', { name: 'Carsise' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Phyllis' })).toBeChecked();
  await page.locator('.top').getByRole('button', { name: 'Undo' }).click();

  await page.locator('.top').getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('status')).toContainText('copied');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await page.reload();
  await expect(page.locator('.top .name')).toHaveText('One');

  const other = await (await context.browser()!.newContext()).newPage();
  await open(other, `${link}.`);
  expect(await stat(other, 'STR')).toBe(100);
  await expect(other.locator('.top .name')).toHaveText('One');
  expect(errors).toEqual([]);
});

test('saved builds survive a second tab and a damaged entry', async ({ page, context }) => {
  await open(page);
  const second = await context.newPage();
  await open(second);
  const save = async (p: Page, name: string) => {
    await tab(p, 'Builds');
    await p.getByRole('textbox', { name: 'Name' }).fill(name);
    await p.getByRole('textbox', { name: 'Name' }).press('Tab');
    await p.locator('.panel').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(p.locator(`[data-build="${name}"] img`)).toBeVisible();
  };
  await save(page, 'A');
  await save(second, 'B');
  await expect(page.locator('[data-build="B"] img')).toBeVisible();
  await expect(second.locator('[data-build="A"] img')).toBeVisible();

  await page.evaluate(() => {
    const key = 'top-simulator.saved';
    localStorage.setItem(key, JSON.stringify([null, ...JSON.parse(localStorage.getItem(key)!)]));
  });
  await page.reload();
  await expect(page.getByRole('status')).toContainText('could not be read');
  await tab(page, 'Builds');
  await expect(page.locator('.saved img')).toHaveCount(2);
  // The open build came from nowhere after the reload, so it does not replace the saved one of the same name.
  await page.locator('.panel').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.saved img')).toHaveCount(3);
});

test('tells when the picture can not be loaded, and tries again', async ({ page }) => {
  await page.route('**/game/mdl/character/**', (r) => r.abort());
  await page.goto('/');
  await expect(page.locator('.broken')).toBeVisible({ timeout: 20_000 });
  await page.unroute('**/game/mdl/character/**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.broken')).toHaveCount(0);
});

test('works on a phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  for (const name of ['Character', 'Equipment', 'Fashion', 'Skills', 'Damage', 'Builds']) {
    await tab(page, name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name).toBe(true);
  }
});
