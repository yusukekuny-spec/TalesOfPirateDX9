import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SIM = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = resolve(SIM, '..');
export const CLIENT = join(REPO, 'Client');
export const SERVER = join(REPO, 'server/GameServer/resource');
export const OUT = join(SIM, 'public/game');

/** Case-insensitive view of one directory tree: the game was written for Windows. */
export class FileIndex {
  readonly root: string;
  private files = new Map<string, string>();

  constructor(root: string, recursive = false) {
    this.root = root;
    const walk = (dir: string, prefix: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (recursive) walk(join(dir, entry.name), `${prefix}${entry.name.toLowerCase()}/`);
        } else this.files.set(prefix + entry.name.toLowerCase(), join(dir, entry.name));
      }
    };
    walk(root, '');
  }

  find(name: string): string | undefined {
    return this.files.get(name.toLowerCase().replaceAll('\\', '/'));
  }

  names(): string[] {
    return [...this.files.keys()];
  }

  get size(): number {
    return this.files.size;
  }
}

const cp1252 = new TextDecoder('windows-1252');

/** Tab-separated game table; comment and blank lines are dropped. */
export function readTable(path: string): string[][] {
  return cp1252
    .decode(readFileSync(path))
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.startsWith('//'))
    .map((l) => l.split('\t').map((c) => c.trim()));
}

/** Time of the last change in whole milliseconds, which is as fine as a copied time can be. */
export const mtime = (path: string) => Math.trunc(statSync(path).mtimeMs);
