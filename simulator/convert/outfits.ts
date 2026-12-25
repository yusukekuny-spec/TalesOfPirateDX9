import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Item, Outfit } from '../src/data.ts';
import { SERVER } from './paths.ts';

/** Look slots of the hat, body, gloves and shoes. */
const CLOTHES = [19, 21, 22, 23];
const place = (item: Item) => item.slots.find((s) => CLOTHES.includes(s));

/** Words that tell the pieces of one outfit apart; without them their names are the same. */
const PIECE = /\b(robe|garb|gown|costume|armou?r|frock|vests?|torso|body|gloves?|boots?|shoes|cap|hat|hood|helm|helmet|crown|head|of|the)\b/gi;
const family = (item: Item) => item.name.replace(PIECE, '').replace(/[^\p{L}\d']+/gu, ' ').trim().toLowerCase();

const bodies = (item: Item) => (item.bodies.length ? item.bodies : [1, 2, 3, 4]);

interface Pack {
  name: string;
  price: number;
  /** Characters the shop offers it to. */
  characters: number[];
  items: Item[];
}

const SHOP_TABS: Record<string, number[]> = { SubTabName7: [1], SubTabName8: [2], SubTabName9: [3], SubTabName10: [4], SubTabName11: [1, 2, 3, 4] };

function readShop(items: Map<number, Item>): Pack[] {
  const text = readFileSync(join(SERVER, 'script/shop/apparels.lua'), 'latin1');
  const line = /^\s*IGS\.Category\[MainTabName\]\[(SubTabName\d+)\]\.Packs\[(\d+)\].*?AddMallPack\(\s*"([^"]*)",\s*"[^"]*",\s*(\d+),\s*\d+,\s*\{([\d,\s]*)\}/gm;
  // A place in a tab that is filled twice shows only what was put there last.
  const shown = new Map([...text.matchAll(line)].map((m) => [`${m[1]}/${m[2]}`, m]));
  return [...shown.values()].flatMap(([, tab, , name, price, ids]) => {
    const characters = SHOP_TABS[tab];
    if (!characters) return [];
    return [{ name: name.trim(), price: Number(price), characters, items: ids.split(',').flatMap((id) => items.get(Number(id)) ?? []) }];
  });
}

/**
 * Whole outfits: the clothes that the server's shop sells together, then the ones it does not sell, matched by name.
 * A few packs of the shop hold a piece twice, or one that their character can not wear. Those pieces are
 * dropped, and a gap is filled with the piece of the same name that no pack has.
 */
export function readOutfits(all: Item[]): Outfit[] {
  const packs = readShop(new Map(all.map((i) => [i.id, i])));
  const sold = new Set(packs.flatMap((p) => p.items));
  const spare = new Map<string, Item[]>();
  for (const i of all) if (place(i) !== undefined && !sold.has(i) && family(i)) spare.set(family(i), [...(spare.get(family(i)) ?? []), i]);

  const out: Outfit[] = [];
  const seen = new Set<string>();
  const add = (name: string, price: number | null, pieces: Map<number, Item>, extra: number[] = []) => {
    const items = CLOTHES.flatMap((s) => pieces.get(s)?.id ?? []);
    if (items.length < 2 || seen.has(items.join())) return;
    seen.add(items.join());
    out.push({ name, price, items, extra });
  };

  const used = new Set<Item>();
  for (const pack of packs) {
    const pieces = new Map<number, Item>();
    for (const item of pack.items) {
      const slot = place(item);
      if (slot !== undefined && !pieces.has(slot) && pack.characters.some((c) => bodies(item).includes(c))) pieces.set(slot, item);
    }
    if (pieces.size < 2) continue;
    const names = new Set([...pieces.values()].map(family));
    const extra: number[] = [];
    for (const item of [...names].flatMap((n) => spare.get(n) ?? [])) {
      const slot = place(item)!;
      if (pieces.has(slot) || !pack.characters.some((c) => bodies(item).includes(c))) continue;
      pieces.set(slot, item);
      used.add(item);
      extra.push(item.id);
    }
    add(pack.name.replace(/\s+Apparels?$/i, ''), pack.price, pieces, extra);
  }

  for (const items of spare.values()) {
    // The same name can stand for two outfits: a piece for a place that is taken starts the next one.
    let pieces = new Map<number, Item>();
    const sets = [pieces];
    for (const item of items.filter((i) => !used.has(i))) {
      if (pieces.has(place(item)!)) sets.push((pieces = new Map()));
      pieces.set(place(item)!, item);
    }
    for (const set of sets) {
      const first = [...set.values()][0];
      if (first) add(title(first), null, set);
    }
  }
  // A pack that only lacks pieces of another one with the same name adds nothing.
  const less = (a: Outfit, b: Outfit) => a !== b && a.name === b.name && a.items.length < b.items.length && a.items.every((i) => b.items.includes(i));
  return out.filter((a) => !out.some((b) => less(a, b))).sort((a, b) => a.name.localeCompare(b.name));
}

const title = (item: Item) => item.name.replace(PIECE, '').replace(/\s*-\s*/g, ' ').replace(/\s+/g, ' ').trim();
