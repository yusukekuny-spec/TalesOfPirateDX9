import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, rename, utimes, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { applyColorKey, decodePicture, encodePicture, ScrambledTexture } from './images.ts';
import { CLIENT, FileIndex, mtime, OUT } from './paths.ts';

export type TextureFolder = 'character' | 'item' | 'effect' | 'lit';

export interface TextureUse {
  /** Path below `tex/` or empty. */
  file: string;
  /** Why the picture could not be used. */
  problem: string;
}

/** Decodes textures once, on demand, in the form that the material needs. */
export class TextureStore {
  private folders = new Map<string, FileIndex>();
  private done = new Map<string, Promise<TextureUse>>();
  readonly written = new Set<string>();

  private folder(name: TextureFolder) {
    let index = this.folders.get(name);
    if (!index) this.folders.set(name, (index = new FileIndex(join(CLIENT, 'texture', name))));
    return index;
  }

  /** The client looks for a `.dds` with the same name first, then for the named file. */
  resolve(folder: TextureFolder, name: string): string | undefined {
    const index = this.folder(folder);
    const bare = name.replace(/\.[^.]*$/, '');
    const direct = index.find(`${bare}.dds`) ?? index.find(name);
    if (direct) return direct;
    // Effect files name their textures without a reliable extension.
    for (const ext of ['tga', 'bmp', 'png', 'jpg']) {
      const hit = index.find(`${bare}.${ext}`);
      if (hit) return hit;
    }
    return undefined;
  }

  request(folder: TextureFolder, name: string, alpha: boolean, colorKey = 0): Promise<TextureUse> {
    if (!name) return Promise.resolve({ file: '', problem: '' });
    const key = `${folder}/${name.toLowerCase()}|${alpha}|${alpha ? colorKey : 0}`;
    let job = this.done.get(key);
    if (!job) this.done.set(key, (job = this.convert(folder, name, alpha, alpha ? colorKey : 0)));
    return job;
  }

  private async convert(folder: TextureFolder, name: string, alpha: boolean, colorKey: number): Promise<TextureUse> {
    const path = this.resolve(folder, name);
    if (!path) return { file: '', problem: `texture ${name} is not in the client` };
    const bare = name.toLowerCase().replace(/\.[^.]*$/, '').replace(/[^a-z0-9_-]/g, (c) => `~${c.codePointAt(0)!.toString(16)}`);
    const suffix = alpha ? (colorKey ? `.k${(colorKey >>> 0).toString(16)}` : '.a') : '';
    const file = `${folder}/${bare}${extname(path).toLowerCase() === '.dds' ? '.d' : ''}${suffix}.webp`;
    const target = join(OUT, 'tex', file);
    this.written.add(file);
    if (existsSync(target) && mtime(target) === mtime(path)) return { file, problem: '' };
    try {
      let picture = await decodePicture(readFileSync(path), extname(path).toLowerCase());
      if (alpha && !path.toLowerCase().endsWith('.dds')) picture = applyColorKey(picture, colorKey);
      const bytes = await encodePicture(picture, alpha);
      await mkdir(join(OUT, 'tex', folder), { recursive: true });
      // The finished file carries the time of its source, so neither an older replacement nor half a file passes for current.
      await writeFile(`${target}.part`, bytes);
      const { atime, mtime: time } = statSync(path);
      await utimes(`${target}.part`, atime, time);
      await rename(`${target}.part`, target);
      return { file, problem: '' };
    } catch (e) {
      this.written.delete(file);
      const why = e instanceof ScrambledTexture ? 'is scrambled' : `cannot be read (${(e as Error).message})`;
      return { file: '', problem: `texture ${name} ${why}` };
    }
  }
}

export const hash = (data: Uint8Array | string) => createHash('sha1').update(data).digest('hex').slice(0, 12);
