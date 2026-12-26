import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { GameData, Manifest, Monster } from '../src/data.ts';
import { SIM } from './paths.ts';

export interface ItemResult {
  id: number;
  name: string;
  kind: string;
  type: string;
  icon: boolean;
  status: 'converted' | 'partly' | 'no preview' | 'left out';
  notes: string[];
}

interface Extra {
  manifest: Manifest;
  failures: Record<string, Map<string, string>>;
  effectProblems: Map<string, string[]>;
  data: GameData;
  monsterParts: (m: Monster) => string[];
}

const csv = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));

/** Write `coverage/items.csv` (every row of the item table) and `coverage/README.md` (the totals). */
export async function writeCoverage(results: ItemResult[], extra: Extra) {
  const dir = join(SIM, 'coverage');
  await mkdir(dir, { recursive: true });
  const rows = results.map((r) => [r.id, r.name, r.kind, r.type, r.status, r.icon ? 'yes' : 'no', r.notes.join('; ')].map(csv).join(','));
  await writeFile(join(dir, 'items.csv'), `id,name,kind,type,status,icon,notes\n${rows.join('\n')}\n`);

  const count = (kind: string, status?: string) => results.filter((r) => r.kind === kind && (!status || r.status === status)).length;
  const table = ['equipment', 'hair', 'gem'].map(
    (k) => `| ${k} | ${count(k)} | ${count(k, 'converted')} | ${count(k, 'partly')} | ${count(k, 'no preview')} |`,
  );
  const left = [...new Set(results.filter((r) => r.status === 'left out').map((r) => r.kind))].map((k) => `| ${k} | ${count(k)} |`);
  const usedEffects = new Set(extra.data.effects.map((e) => e.file).filter((f) => /\.(par|eff)$/.test(f)));
  const missingEffects = [...usedEffects].filter((f) => !extra.manifest.effects.includes(f)).sort();
  const monsters = extra.data.monsters.filter((m) => {
    const parts = extra.monsterParts(m);
    return parts.length > 0 && parts.every((p) => extra.manifest.models.character.includes(p)) && extra.manifest.skeletons.includes(String(m.model).padStart(4, '0'));
  }).length;
  const wantedIcons = results.filter((r) => r.status !== 'left out');

  await writeFile(
    join(dir, 'README.md'),
    `# Asset coverage

Written by \`npm run convert -- --coverage\`. Every row of the item table is listed in [items.csv](items.csv) with its status and the reason
when something is missing.

| Items | In the table | Converted | Partly | No preview |
| --- | ---: | ---: | ---: | ---: |
${table.join('\n')}

"Partly" means that at least one character has a working model, but a model or picture is missing or unreadable for another
one. "No preview" means that the client has no usable model; the item still has its stats and icon in the simulator.

| Left out of the first version | Items |
| --- | ---: |
${left.join('\n')}

| Other assets | Converted | Referred to by the tables |
| --- | ---: | ---: |
| Character models (all parts, monsters included) | ${extra.manifest.models.character.length} | ${extra.manifest.models.character.length + extra.failures.character.size} |
| Weapon and shield models | ${extra.manifest.models.item.length} | ${extra.manifest.models.item.length + extra.failures.item.size} |
| Effects | ${usedEffects.size - missingEffects.length} | ${usedEffects.size} |
| Icons of the listed items | ${wantedIcons.filter((r) => r.icon).length} | ${wantedIcons.length} |
| Monsters with a 3D model | ${monsters} | ${extra.data.monsters.length} |

Effects that the client's table names but does not contain: ${missingEffects.join(', ') || 'none'}.
`,
  );
}

export function totals(results: ItemResult[]): string {
  const t = (s: ItemResult['status']) => results.filter((r) => r.status === s).length;
  return `items: ${t('converted')} converted, ${t('partly')} partly, ${t('no preview')} without preview, ${t('left out')} left out`;
}
