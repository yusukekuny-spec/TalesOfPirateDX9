import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { loadEngine } from '../load.ts';
import { record } from './record.ts';
import { playScenarios } from './scenarios.ts';

const file = new URL('./lua51.json', import.meta.url);

/** The server runs its scripts in Lua 5.1, the page in Lua 5.4: both have to give the same answers. */
test('the page answers like the Lua version of the server', async () => {
  if (process.env.GOLDEN_CALLS) {
    await record(process.env.GOLDEN_CALLS);
    return;
  }
  expect(existsSync(file)).toBe(true);
  const golden = JSON.parse(readFileSync(file, 'utf8')) as { calls: string; answers: string[] };
  const seen: { code: string; answer: string }[] = [];
  playScenarios(
    await loadEngine((run) => (code) => {
      const answer = run(code);
      seen.push({ code, answer });
      return answer;
    }),
  );
  const hash = createHash('sha256').update(seen.map((s) => s.code).join('\n')).digest('hex');
  expect(hash, 'the calls changed: make lua51.json again (see tests/golden/lua51.py)').toBe(golden.calls);
  const digest = (text: string) => createHash('sha256').update(canonical(text)).digest('hex').slice(0, 16);
  const wrong = seen.filter((s, i) => digest(s.answer) !== golden.answers[i]);
  expect(wrong.slice(0, 3)).toEqual([]);
}, 120_000);

/** Same text for the same answer: keys in order, numbers to nine digits. */
function canonical(text: string): string {
  if (!text) return '';
  const walk = (v: unknown): string => {
    if (typeof v === 'number') return Number(v.toPrecision(9)).toExponential(8);
    if (Array.isArray(v)) return `[${v.map(walk).join()}]`;
    if (v && typeof v === 'object') {
      return `{${Object.keys(v).sort().map((k) => `${k}:${walk((v as Record<string, unknown>)[k])}`).join()}}`;
    }
    return String(v);
  };
  try {
    return walk(JSON.parse(text));
  } catch {
    return text;
  }
}
