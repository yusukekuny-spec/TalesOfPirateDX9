/** Writes every Lua call of the scenarios to a file, for `lua51.py` to answer. */
import { writeFileSync } from 'node:fs';
import { host, START } from '../../src/engine/lua.ts';
import { loadEngine, readGame } from '../load.ts';
import { playScenarios } from './scenarios.ts';

export async function record(file: string): Promise<number> {
  const calls: string[] = [];
  const engine = await loadEngine((run) => (code) => {
    calls.push(code);
    return run(code);
  });
  playScenarios(engine);
  writeFileSync(file, JSON.stringify({ host, start: START, files: readGame('scripts.json'), calls }));
  return calls.length;
}
