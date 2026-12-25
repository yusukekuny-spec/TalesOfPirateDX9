import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { GameData, Manifest } from '../../src/data.ts';
import { newBuild } from '../../src/engine/build.ts';
import { CLASSES, mayBecome, wearProblem } from '../../src/engine/rules.ts';
import { GEAR_SLOTS, LOOK_SLOTS, type SlotId } from '../../src/engine/slots.ts';
import { encodeBuild } from '../../src/share.ts';

const read = <T>(name: string) => JSON.parse(readFileSync(new URL(`../../public/game/${name}`, import.meta.url), 'utf8')) as T;
const data = read<GameData>('data.json');
const manifest = read<Manifest>('manifest.json');
const models = new Set([...manifest.models.character, ...manifest.models.item]);

/** Something wearable with a picture for as many slots as fit together. */
function dressed(character: number, job: number) {
  const b = { ...newBuild(character), name: `${data.classNames[job]} ${character}`, job, level: 80 };
  const taken = new Set<number>();
  for (const slot of [...GEAR_SLOTS, ...LOOK_SLOTS] as SlotId[]) {
    const item = data.items.find(
      (i) =>
        i.slots.includes(slot) && i.id !== 32767 && i.type !== 28 && wearProblem(b, i, data) === null && !taken.has(slot) && !i.uses.some((u) => taken.has(u)) &&
        (![0, 1, 2, 3, 4, 6, 9, 19, 20, 21, 22, 23, 26, 27, 28, 29, 30, 31, 32, 33].includes(slot) || models.has(i.models[character - 1])),
    );
    if (!item) continue;
    b.gear[slot] = { id: item.id, roll: {}, sockets: 0, gems: [], level: 0 };
    taken.add(slot);
    for (const u of item.uses) taken.add(u);
  }
  return { build: b, count: Object.keys(b.gear).length };
}

for (const job of CLASSES) {
  test(`${data.classNames[job]}: every slot loads on every character`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    for (const character of [1, 2, 3, 4].filter((c) => mayBecome(c, job))) {
      const { build, count } = dressed(character, job);
      expect(count).toBeGreaterThan(20);
      await page.goto('about:blank');
      await page.goto(`/#b=${await encodeBuild(build)}`);
      await expect(page.locator('.top .name')).toHaveText(build.name, { timeout: 20_000 });
      const worn = (slots: SlotId[]) => slots.filter((slot) => build.gear[slot]).length;
      expect(worn(GEAR_SLOTS) + worn(LOOK_SLOTS)).toBe(count);
      await page.getByRole('tab', { name: 'Equipment' }).click();
      await expect(page.locator('.slots .filled')).toHaveCount(worn(GEAR_SLOTS));
      await page.getByRole('tab', { name: 'Fashion' }).click();
      await expect(page.locator('.slots .filled')).toHaveCount(worn(LOOK_SLOTS));
      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: 'Freeze' }).click();
      await expect(page.locator('.missing')).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });
}
