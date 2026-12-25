/** Conditions and actions of the quest and NPC scripts, in words. */
import type { ComponentChildren } from 'preact';
import { npcs, quests } from './game.ts';
import type { Rule } from './types.ts';
import { BeingLink, BODIES, className, gold, ItemLink, percent, QuestLink, Rich, SkillLink, StateName, whole } from './ui.tsx';

const num = (r: Rule, i: number) => (typeof r[i] === 'number' ? (r[i] as number) : 0);
const bodies = (r: Rule) => (Array.isArray(r[1]) ? r[1] : [num(r, 1)]).map((b) => BODIES[b] ?? b).join(', ');
/** Says "experience" the way the action adds it: a fixed amount or a range. */
const amount = (r: Rule, i: number) => (num(r, i + 1) > num(r, i) ? `${whole(num(r, i))}–${whole(num(r, i + 1))}` : whole(num(r, i)));
const COMPARE: Record<string, string> = { '>': 'above', '<': 'below', '=': 'exactly', '>=': 'at least', '<=': 'at most' };

/** Rules that only guard the script's own bookkeeping say nothing to a player. */
const SILENT = new Set([
  'NoMission', 'HasMission', 'AlwaysFailure', 'AddMission', 'ClearMission', 'SetRecord', 'AddTrigger', 'ClearTrigger', 'SetFlag', 'RefreshCompleteFlag', 'NoMisssionFailure', 'SystemNotice',
  'HasFlag', 'NoFlag', 'ObligeAcceptMission', 'ClearRecord', 'XmasNotice', 'JumpPage', 'KitbagLock', 'CloseTalk', 'NoRecord',
  'Starteffect', 'ZSSTART', 'ShuangZiSS', 'ShuangZiHD', 'ShuangZiCZ', 'JINNiuSS', 'JINNiuHD', 'JINNiuCZ', 'CpHuojiNum', 'CpMiluNum', 'CpXuerenNum', 'AddChaItem4', 'AddChaItem5',
]);

const SAY: Record<string, (r: Rule) => ComponentChildren> = {
  LvCheck: (r) => `Level ${COMPARE[String(r[1])] ?? r[1]} ${num(r, 2)}`,
  HasRecord: (r) => <>Finished {[...quests.values()].filter((q) => q.ends.some((e) => e.acts.some((a) => a[0] === 'SetRecord' && a[1] === r[1]))).slice(0, 1).map((q) => <QuestLink key={q.id} id={q.id} />)}</>,
  PfEqual: (r) => `Class: ${className(num(r, 1))}`,
  NoPfEqual: (r) => `Not a ${className(num(r, 1))}`,
  IsCategory: (r) => `Character: ${bodies(r)}`,
  AddChaItem2: () => <>The <ItemLink id={2911} /> becomes a <ItemLink id={2912} />, which notes the time</>,
  CheckXSZCh: (r) => <><ItemLink id={3289} /> with at least {num(r, 1)} filled in</>,
  CreatBBBB: (r) => <><BeingLink id={num(r, 1)} /> appears and follows you</>,
  CheckBBBB: () => 'The one you escort is near you',
  CTypeCheck: (r) => `Character: ${bodies(r)}`,
  IsChaType: (r) => `Character: ${bodies(r)}`,
  NoChaType: (r) => `Not for ${bodies(r)}`,
  HasItem: (r) => <>Have <ItemLink id={num(r, 1)} count={num(r, 2) || 1} /></>,
  NoItem: (r) => <>Do not have <ItemLink id={num(r, 1)} /></>,
  HasNoItem: (r) => <>Do not have <ItemLink id={num(r, 1)} /></>,
  HaveNoItem: (r) => <>Do not have <ItemLink id={num(r, 1)} /></>,
  BankNoItem: (r) => <>None in the bank: <ItemLink id={num(r, 1)} /></>,
  EquipNoItem: (r) => <>Not wearing <ItemLink id={num(r, 1)} /></>,
  CheckBag: (r) => <>Carry <ItemLink id={num(r, 1)} count={num(r, 3) || 1} /> in place {num(r, 2) + 1} of the inventory</>,
  CheckItem: (r) => <>Have <ItemLink id={num(r, 1)} /> and <ItemLink id={num(r, 2)} /></>,
  CheckBagEmp: (r) => `Place ${num(r, 1) + 1} of the inventory is empty`,
  CheckPoint: (r) => <>Have <ItemLink id={num(r, 1)} /> with at least 41 deaths on it</>,
  CheckHJ: () => <>Have an empty <ItemLink id={2967} /></>,
  LessTime: (r) => <><ItemLink id={2912} /> less than {Math.round(num(r, 1) / 60)} minutes old</>,
  MoreTime: (r) => <><ItemLink id={2912} /> more than {Math.round(num(r, 1) / 60)} minutes old</>,
  HasMoney: (r) => `Have ${gold(num(r, 1))}`,
  HasCredit: (r) => `Have ${whole(num(r, 1))} reputation`,
  LessCredit: (r) => `Less than ${whole(num(r, 1))} reputation`,
  HasHonorPoint: (r) => `Have ${whole(num(r, 1))} honor points`,
  HasFightingPoint: (r) => `Have ${whole(num(r, 1))} fighting points`,
  HasOffer: (r) => `Have ${whole(num(r, 1))} party contribution`,
  CheckZS: () => 'Has been reborn',
  HasNOZSExp: () => 'Has not been reborn',
  CheckSecondAdv: () => 'Has the second class',
  CheckConvertProfession: (r) => `Can become a ${className(num(r, 1))}`,
  HasNavyGuild: () => 'In a navy guild',
  HasPirateGuild: () => 'In a pirate guild',
  NoNavyGuild: () => 'Not in a navy guild',
  NoPirateGuild: () => 'Not in a pirate guild',
  NoGuild: () => 'Not in a guild',
  HasGuild: () => 'In a guild',
  HasGuildLevel: (r) => `Guild level ${num(r, 1)}`,
  HasState: (r) => <>Under the effect <StateName id={num(r, 1)} /></>,
  TradeItemLevelCheck: (r) => `Commerce permit level ${COMPARE[String(r[1])] ?? r[1]} ${num(r, 2)}`,
  TradeItemDataCheck: (r) => `Tax points on the commerce permit ${COMPARE[String(r[1])] ?? r[1]} ${num(r, 2)}`,
  HasReadExp: () => 'Enough reading experience',
  CheckEnergy: () => 'The item is charged',
  CheckSpeed: (r) => `Movement speed at least ${num(r, 1)}`,
  CheckTeam1: (r) => `Party of at least ${num(r, 1)}`,
  HexaTeamCheck: () => 'In a party of the right kind',
  HexatlonTime: () => 'During the hexathlon, which this server has switched off',
  CheckRightNum: () => 'Enough right answers',
  CheckErroNum: () => 'Few enough wrong answers',
  Checksailexpmore: (r) => `At least ${whole(num(r, 1))} rebirth experience`,
  BaiyangOn: () => 'While the Aries event runs',
  CheckWangTime: () => 'At the hours of the event',

  GiveItem: (r) => <ItemLink id={num(r, 1)} count={num(r, 2) || 1} />,
  GiveFor: (r) => <><ItemLink id={num(r, 1)} count={num(r, 2) || 1} /> as {className(num(r, 3))}</>,
  TakeItem: (r) => <>Hands over <ItemLink id={num(r, 1)} count={num(r, 2) || 1} /></>,
  AddMoney: (r) => `${amount(r, 1)} gold`,
  TakeMoney: (r) => `Pays ${gold(num(r, 1))}`,
  AddExp: (r) => `${amount(r, 1)} experience`,
  AddExpAndType: (r) => `${amount(r, 2)} ${['experience', 'rebirth experience', 'life skill experience'][num(r, 1)] || 'experience'}`,
  AddLifeExp: (r) => `${amount(r, 1)} life skill experience`,
  AddPetExp: (r) => `${amount(r, 1)} pet experience`,
  AddSailExp: (r) => `${amount(r, 1)} rebirth experience`,
  AddExpPer: (r) => `${num(r, 1)}% of the experience to the next level`,
  AddCredit: (r) => `${whole(num(r, 1))} reputation`,
  DelRoleCredit: (r) => `Costs ${whole(num(r, 1))} reputation`,
  TakeFightingPoint: (r) => `Costs ${whole(num(r, 1))} fighting points`,
  TakeHonorPoint: (r) => `Costs ${whole(num(r, 1))} honor points`,
  TakeOffer: (r) => `Costs ${whole(num(r, 1))} party contribution`,
  SetProfession: (r) => `You become a ${className(num(r, 1))}`,
  ClearFightSkill: (r) => <>You forget <SkillLink id={num(r, 1)} /></>,
  SetTradeItemLevel: (r) => `Commerce permit rises to level ${num(r, 1)}`,
  AddExpNextLv1: () => 'Experience up to the next level',
  AddExpNextLv2: () => 'Experience up to the next level',
};
/** AddExp_1 to AddExp_6: share of the experience to the next level at level 1-20, 21-30, … 61-70 and above. */
const SHARES = [
  [1, 0.8, 0.2, 0.2, 0.1, 0.05, 0.03], [1, 0.9, 0.3, 0.22, 0.11, 0.055, 0.033], [1.2, 1, 0.5, 0.24, 0.078, 0.0083, 0.0045],
  [1.4, 1, 0.8, 0.4, 0.2, 0.1, 0.06], [1.6, 1.1, 1, 0.44, 0.22, 0.11, 0.066], [1.8, 1.2, 1.2, 0.5, 0.25, 0.125, 0.075],
];
const BRACKETS = ['level 1–20', '21–30', '31–40', '41–50', '51–60', '61–70', '71 and above'];
SHARES.forEach((list, i) => { SAY[`AddExp_${i + 1}`] = () => `Experience, as a share of what the next level takes: ${list.map((s, k) => `${percent(s)} at ${BRACKETS[k]}`).join(', ')}`; });

export function sayRule(r: Rule): ComponentChildren | null {
  if (SILENT.has(r[0])) return null;
  return SAY[r[0]]?.(r) ?? null;
}
export const isKnown = (name: string) => SILENT.has(name) || name in SAY;

export function Rules({ list }: { list: Rule[] }) {
  // A long row of "not a …" reads better in one line.
  const shut = list.filter((r) => r[0] === 'NoPfEqual').map((r) => num(r, 1));
  const seen = new Set<string>();
  const lines = list.filter((r) => {
    const key = JSON.stringify(r);
    if ((r[0] === 'NoPfEqual' && shut.length > 1) || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((r) => [r, sayRule(r)] as const).filter(([, s]) => s !== null);
  if (shut.length > 1) {
    const open = [0, 1, 2, 4, 5, 8, 9, 12, 13, 14, 16].filter((c) => !shut.includes(c));
    lines.unshift([['NoPfEqual'], `Class: ${open.length ? open.map(className).join(', ') : 'none'}`]);
  }
  if (!lines.length) return null;
  return <ul class="lines">{lines.map(([, s], i) => <li key={i}>{s}</li>)}</ul>;
}
export const npcName = (id: number) => npcs.get(id)?.name ?? '';
export { Rich };
