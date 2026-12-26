/** Equipment slots as numbered by the server (`enumEQUIP`). */
export const Slot = {
  Head: 0, Face: 1, Body: 2, Gloves: 3, Shoes: 4, Neck: 5, Left: 6, Ring1: 7, Ring2: 8, Right: 9,
  Bracelet1: 10, Bracelet2: 11, Belt: 12, Handguard: 13, Wing: 14, Cloak: 15,
  HeadApp: 19, FaceApp: 20, BodyApp: 21, GlovesApp: 22, ShoesApp: 23, Glow: 25, DaggerApp: 26, GunApp: 27, SwordRightApp: 28,
  GreatswordApp: 29, StaffApp: 30, BowApp: 31, SwordLeftApp: 32, ShieldApp: 33,
} as const;
export type SlotId = (typeof Slot)[keyof typeof Slot];

export const SLOT_NAMES: Record<number, string> = {
  0: 'Head', 1: 'Face', 2: 'Body', 3: 'Gloves', 4: 'Shoes', 5: 'Necklace', 6: 'Left hand', 7: 'Ring 1', 8: 'Ring 2', 9: 'Right hand',
  10: 'Bracelet 1', 11: 'Bracelet 2', 12: 'Belt', 13: 'Handguard', 14: 'Wings', 15: 'Cloak',
  19: 'Head look', 20: 'Face look', 21: 'Body look', 22: 'Gloves look', 23: 'Shoes look', 25: 'Aura', 26: 'Dagger look', 27: 'Gun look',
  28: 'Sword look', 29: 'Greatsword look', 30: 'Staff look', 31: 'Bow look', 32: 'Left sword look', 33: 'Shield look',
};

export const GEAR_SLOTS: SlotId[] = [0, 1, 2, 3, 4, 9, 6, 5, 7, 8, 10, 11, 12, 13, 14, 15];
export const LOOK_SLOTS: SlotId[] = [19, 21, 22, 23, 25, 28, 32, 29, 31, 27, 26, 30, 33];
/** The look slots that an outfit fills. */
export const OUTFIT_SLOTS: SlotId[] = [19, 21, 22, 23];

export const ItemType = {
  Sword: 1, Greatsword: 2, Bow: 3, Gun: 4, Blade: 5, Fists: 6, Dagger: 7, Pouch: 8, Staff: 9, Hammer: 10, Shield: 11, Arrow: 12, Bullet: 13,
  Shovel: 17, Axe: 18, Pickaxe: 19, Hat: 20, Face: 21, Armor: 22, Gloves: 23, Shoes: 24, Necklace: 25, Ring: 26, Tattoo: 27, Hair: 28,
  Coral: 29, Wing: 44, Gem: 49, RefiningGem: 50, Cloak: 88,
} as const;

/** Weapon slot whose look replaces a weapon, by weapon type and hand. */
export function weaponLookSlot(type: number, hand: 'left' | 'right'): SlotId | null {
  switch (type) {
    case ItemType.Sword: return hand === 'left' ? Slot.SwordLeftApp : Slot.SwordRightApp;
    case ItemType.Greatsword: return Slot.GreatswordApp;
    case ItemType.Bow: return Slot.BowApp;
    case ItemType.Gun: return Slot.GunApp;
    case ItemType.Dagger: return Slot.DaggerApp;
    case ItemType.Staff: return Slot.StaffApp;
    case ItemType.Shield: return Slot.ShieldApp;
    default: return null;
  }
}

/** The hand and weapon type that a weapon look covers. */
export function coveredBy(slot: SlotId): { type: number; hand: 'left' | 'right' } | null {
  for (const hand of ['right', 'left'] as const) {
    for (const type of Object.values(ItemType)) if (weaponLookSlot(type, hand) === slot) return { type, hand: LEFT_LOOKS.includes(slot) ? 'left' : hand };
  }
  return null;
}
const LEFT_LOOKS: SlotId[] = [Slot.SwordLeftApp, Slot.BowApp, Slot.ShieldApp];

/** Column of the pose table for the weapons in hand (`__wield_state` in CharacterModel.cpp). */
export function stanceOf(left: number, right: number): number {
  const { Sword, Greatsword, Bow, Gun, Blade, Dagger, Staff, Hammer, Shield, Axe, Shovel } = ItemType;
  if (left === 0 || left === Shield) {
    if (right === Sword) return 1;
    if (left === 0) {
      if (([Blade, Staff, Hammer, Axe, Shovel] as number[]).includes(right)) return 1;
      if (right === Greatsword) return 2;
      if (right === Gun) return 4;
      if (right === Dagger) return 6;
    }
  }
  if (left === Sword && right === Sword) return 3;
  if (left === Bow && right === 0) return 5;
  return 0;
}

/** Attachment point on the back for a weapon that is not in use (`GetWeaponBackDummy`). */
export function backPoint(type: number, hand: 'left' | 'right'): number {
  if ([2, 5, 9, 10].includes(type)) return 21;
  if (type === 1) return hand === 'left' ? 22 : 21;
  if (type === 3 || type === 11) return 22;
  if (type === 18 || type === 19) return hand === 'left' ? -1 : 22;
  if ([4, 7, 8].includes(type)) return 23;
  return -1;
}
