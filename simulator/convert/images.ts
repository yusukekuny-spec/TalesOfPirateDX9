import sharp from 'sharp';

/** Decoded picture, 8-bit RGBA, top row first. */
export interface Picture {
  width: number;
  height: number;
  data: Uint8Array;
  /** False when every pixel is opaque. */
  hasAlpha: boolean;
}

/** A texture whose bytes were scrambled in a way that this client has no code to undo. */
export class ScrambledTexture extends Error {}

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

/**
 * Undo the client's texture packing (`lwTex` "mp.x" trailer): the first and last 44 bytes are
 * swapped and a 4-byte mark is appended.
 */
export function unpackTexture(bytes: Uint8Array): Uint8Array {
  const mark = ascii(bytes, bytes.length - 4, 4);
  if (mark === 'mp.y') throw new ScrambledTexture('scrambled with a key that is not in this client');
  if (mark !== 'mp.x') return bytes;
  const out = bytes.slice(0, bytes.length - 4);
  const head = out.slice(0, 44);
  out.copyWithin(0, out.length - 44);
  out.set(head, out.length - 44);
  return out;
}

const u16 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u32 = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const i32 = (b: Uint8Array, i: number) => u32(b, i) | 0;

function finish(width: number, height: number, data: Uint8Array): Picture {
  let hasAlpha = false;
  let anyVisible = false;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) hasAlpha = true;
    if (data[i] !== 0) anyVisible = true;
  }
  if (!anyVisible) {
    // Exporters often leave the unused fourth byte at zero.
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
    hasAlpha = false;
  }
  return { width, height, data, hasAlpha };
}

function checkSize(w: number, h: number) {
  if (!(w > 0 && h > 0 && w <= 8192 && h <= 8192)) throw new Error(`implausible picture size ${w}x${h}`);
}

export function decodeBmp(b: Uint8Array): Picture {
  const offset = u32(b, 10);
  const headerSize = u32(b, 14);
  const w = i32(b, 18);
  const rawH = i32(b, 22);
  const h = Math.abs(rawH);
  const bits = u16(b, 28);
  const compression = u32(b, 30);
  checkSize(w, h);
  const out = new Uint8Array(w * h * 4);
  const row = (y: number) => (rawH > 0 ? h - 1 - y : y);

  if (bits <= 8) {
    const paletteAt = 14 + headerSize;
    const palette = (i: number, o: number) => {
      const p = paletteAt + i * 4;
      out[o] = b[p + 2];
      out[o + 1] = b[p + 1];
      out[o + 2] = b[p];
      out[o + 3] = 255;
    };
    if (compression === 1) {
      for (let i = 0; i < w * h; i++) palette(0, i * 4);
      let x = 0;
      let y = 0;
      for (let p = offset; p + 1 < b.length && y < h; ) {
        const n = b[p++];
        const v = b[p++];
        if (n > 0) {
          for (let i = 0; i < n && x < w; i++) palette(v, (row(y) * w + x++) * 4);
        } else if (v === 0) {
          x = 0;
          y++;
        } else if (v === 1) {
          break;
        } else if (v === 2) {
          x += b[p++];
          y += b[p++];
        } else {
          for (let i = 0; i < v; i++) if (x < w) palette(b[p + i], (row(y) * w + x++) * 4);
          p += v + (v & 1);
        }
      }
      return finish(w, h, out);
    }
    if (compression !== 0) throw new Error(`BMP compression ${compression}`);
    const stride = ((w * bits + 31) >> 5) * 4;
    if (offset + stride * h > b.length + 4) throw new Error('BMP is cut short');
    const mask = (1 << bits) - 1;
    for (let y = 0; y < h; y++) {
      const src = offset + y * stride;
      for (let x = 0; x < w; x++) {
        const bit = x * bits;
        const v = (b[src + (bit >> 3)] >> (8 - bits - (bit & 7))) & mask;
        palette(v, (row(y) * w + x) * 4);
      }
    }
    return finish(w, h, out);
  }

  const bytes = bits >> 3;
  const stride = (w * bytes + 3) & ~3;
  if (offset + stride * h > b.length + 4) throw new Error('BMP is cut short');
  let masks: number[];
  if (compression === 3 || compression === 6) {
    masks = [u32(b, 54), u32(b, 58), u32(b, 62), headerSize >= 56 || compression === 6 ? u32(b, 66) : 0];
  } else if (bits === 16) masks = [0x7c00, 0x3e0, 0x1f, 0];
  else masks = [0xff0000, 0xff00, 0xff, bits === 32 ? 0xff000000 : 0];
  const channel = masks.map((m) => {
    if (!m) return null;
    const shift = 31 - Math.clz32(m & -m);
    return { mask: m, shift, max: (m >>> shift) >>> 0 };
  });
  for (let y = 0; y < h; y++) {
    const src = offset + y * stride;
    for (let x = 0; x < w; x++) {
      const p = src + x * bytes;
      const v = bytes === 2 ? u16(b, p) : bytes === 3 ? b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) : u32(b, p);
      const o = (row(y) * w + x) * 4;
      for (let c = 0; c < 4; c++) {
        const ch = channel[c];
        out[o + c] = ch ? Math.round((((v & ch.mask) >>> ch.shift) * 255) / ch.max) : c === 3 ? 255 : 0;
      }
    }
  }
  return finish(w, h, out);
}

export function decodeTga(b: Uint8Array): Picture {
  const idLength = b[0];
  const type = b[2];
  const base = type & 7;
  const rle = (type & 8) !== 0;
  if (![1, 2, 3].includes(base) || type > 11) throw new Error(`TGA type ${type}`);
  const mapLength = b[1] ? u16(b, 5) : 0;
  const mapFirst = u16(b, 3);
  const mapBits = b[7];
  const w = u16(b, 12);
  const h = u16(b, 14);
  const bits = b[16];
  const topDown = (b[17] & 0x20) !== 0;
  const rightLeft = (b[17] & 0x10) !== 0;
  checkSize(w, h);
  const mapAt = 18 + idLength;
  let p = mapAt + mapLength * ((mapBits + 7) >> 3);
  const size = (bits + 7) >> 3;
  if (size < 1 || size > 4) throw new Error(`TGA with ${bits} bits`);
  const out = new Uint8Array(w * h * 4);
  const colour = (at: number, depth: number, o: number) => {
    if (depth === 15 || depth === 16) {
      const v = u16(b, at);
      out[o] = (((v >> 10) & 31) * 255) / 31;
      out[o + 1] = (((v >> 5) & 31) * 255) / 31;
      out[o + 2] = ((v & 31) * 255) / 31;
      out[o + 3] = 255;
    } else {
      out[o] = b[at + 2];
      out[o + 1] = b[at + 1];
      out[o + 2] = b[at];
      out[o + 3] = depth === 32 ? b[at + 3] : 255;
    }
  };
  const write = (index: number, at: number) => {
    if (index >= w * h) return;
    const x = index % w;
    const y = (index / w) | 0;
    const o = ((topDown ? y : h - 1 - y) * w + (rightLeft ? w - 1 - x : x)) * 4;
    if (base === 2) colour(at, bits, o);
    else if (base === 1) {
      const i = (size === 2 ? u16(b, at) : b[at]) - mapFirst;
      colour(mapAt + i * ((mapBits + 7) >> 3), mapBits, o);
    } else {
      out[o] = out[o + 1] = out[o + 2] = b[at];
      out[o + 3] = 255;
    }
  };
  const total = w * h;
  if (!rle) {
    if (p + total * size > b.length) throw new Error('TGA is cut short');
    for (let i = 0; i < total; i++, p += size) write(i, p);
  } else {
    for (let i = 0; i < total && p < b.length; ) {
      const head = b[p++];
      const n = (head & 127) + 1;
      if (head & 128) {
        for (let k = 0; k < n; k++) write(i++, p);
        p += size;
      } else {
        for (let k = 0; k < n; k++, p += size) write(i++, p);
      }
    }
  }
  return finish(w, h, out);
}

export function decodeDds(b: Uint8Array): Picture {
  const h = u32(b, 12);
  const w = u32(b, 16);
  checkSize(w, h);
  const code = ascii(b, 84, 4);
  const out = new Uint8Array(w * h * 4);
  let p = 128;
  if (code === 'DXT1' || code === 'DXT3' || code === 'DXT5') {
    const c = new Uint8Array(16);
    const alpha = new Uint8Array(16);
    for (let by = 0; by < h; by += 4) {
      for (let bx = 0; bx < w; bx += 4) {
        alpha.fill(255);
        if (code === 'DXT3') {
          for (let i = 0; i < 16; i++) alpha[i] = ((b[p + (i >> 1)] >> ((i & 1) * 4)) & 15) * 17;
          p += 8;
        } else if (code === 'DXT5') {
          const a0 = b[p];
          const a1 = b[p + 1];
          const table = [a0, a1];
          if (a0 > a1) for (let i = 1; i < 7; i++) table.push(((7 - i) * a0 + i * a1) / 7);
          else {
            for (let i = 1; i < 5; i++) table.push(((5 - i) * a0 + i * a1) / 5);
            table.push(0, 255);
          }
          for (let half = 0; half < 2; half++) {
            const v = b[p + 2 + half * 3] | (b[p + 3 + half * 3] << 8) | (b[p + 4 + half * 3] << 16);
            for (let i = 0; i < 8; i++) alpha[half * 8 + i] = table[(v >> (i * 3)) & 7];
          }
          p += 8;
        }
        const c0 = u16(b, p);
        const c1 = u16(b, p + 2);
        const lookup = u32(b, p + 4);
        p += 8;
        for (const [k, v] of [c0, c1].entries()) {
          c[k * 4] = (((v >> 11) & 31) * 255) / 31;
          c[k * 4 + 1] = (((v >> 5) & 63) * 255) / 63;
          c[k * 4 + 2] = ((v & 31) * 255) / 31;
          c[k * 4 + 3] = 255;
        }
        const four = c0 > c1 || code !== 'DXT1';
        for (let k = 0; k < 3; k++) {
          c[8 + k] = four ? (2 * c[k] + c[4 + k]) / 3 : (c[k] + c[4 + k]) / 2;
          c[12 + k] = four ? (c[k] + 2 * c[4 + k]) / 3 : 0;
        }
        c[11] = 255;
        c[15] = four ? 255 : 0;
        for (let i = 0; i < 16; i++) {
          const x = bx + (i & 3);
          const y = by + (i >> 2);
          if (x >= w || y >= h) continue;
          const k = ((lookup >>> (i * 2)) & 3) * 4;
          const o = (y * w + x) * 4;
          out[o] = c[k];
          out[o + 1] = c[k + 1];
          out[o + 2] = c[k + 2];
          out[o + 3] = code === 'DXT1' ? c[k + 3] : alpha[i];
        }
      }
    }
    return finish(w, h, out);
  }
  throw new Error(`DDS format "${code}"`);
}

/** Decode by content, not by extension: several files in the client carry the wrong extension. */
export async function decodePicture(raw: Uint8Array, extension: string): Promise<Picture> {
  if (raw.length < 32) throw new Error('empty file');
  const b = unpackTexture(raw);
  if (b[0] === 0x42 && b[1] === 0x4d) return decodeBmp(b);
  if (ascii(b, 0, 4) === 'DDS ') return decodeDds(b);
  if (ascii(b, 1, 3) === 'PNG' || (b[0] === 0xff && b[1] === 0xd8)) {
    const { data, info } = await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return finish(info.width, info.height, new Uint8Array(data.buffer, data.byteOffset, data.length));
  }
  if (extension === '.tga') return decodeTga(b);
  throw new Error('unknown picture format');
}

/**
 * Turn the colour-keyed pixels transparent (as D3DX does while loading) and give them the colour
 * of their neighbours, so that filtering does not bleed the key colour into the edges.
 */
export function applyColorKey(pic: Picture, key: number): Picture {
  if (!key) return pic;
  const r = (key >>> 16) & 255;
  const g = (key >>> 8) & 255;
  const bl = key & 255;
  const data = pic.data.slice();
  let hit = false;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] === r && data[i + 1] === g && data[i + 2] === bl && data[i + 3] === 255) {
      data[i + 3] = 0;
      hit = true;
    }
  }
  return hit ? { ...pic, data: spreadColour(data, pic.width, pic.height), hasAlpha: true } : pic;
}

/** Grow visible colours a few pixels into fully transparent areas; the rest gets the mean colour. */
export function spreadColour(data: Uint8Array, w: number, h: number): Uint8Array {
  const known = new Uint8Array(w * h);
  let mean = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < w * h; i++) {
    if (data[i * 4 + 3] > 0) {
      known[i] = 1;
      count++;
      for (let c = 0; c < 3; c++) mean[c] += data[i * 4 + c];
    }
  }
  if (!count || count === w * h) return data;
  mean = mean.map((v) => Math.round(v / count));
  for (let i = 0; i < w * h; i++) if (!known[i]) for (let c = 0; c < 3; c++) data[i * 4 + c] = mean[c];
  for (let pass = 0; pass < 6; pass++) {
    const add: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (known[i]) continue;
        let n = 0;
        const sum = [0, 0, 0];
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h || !known[yy * w + xx]) continue;
            n++;
            for (let c = 0; c < 3; c++) sum[c] += data[(yy * w + xx) * 4 + c];
          }
        }
        if (n) add.push(i, sum[0] / n, sum[1] / n, sum[2] / n);
      }
    }
    for (let k = 0; k < add.length; k += 4) {
      known[add[k]] = 1;
      for (let c = 0; c < 3; c++) data[add[k] * 4 + c] = add[k + 1 + c];
    }
  }
  return data;
}

/** Encode for the browser. The alpha-free form is smaller and is used by opaque materials. */
export async function encodePicture(pic: Picture, alpha: boolean): Promise<Uint8Array> {
  const image = sharp(pic.data, { raw: { width: pic.width, height: pic.height, channels: 4 } });
  const withAlpha = alpha && pic.hasAlpha;
  return (withAlpha ? image : image.removeAlpha())
    .webp({ quality: 90, alphaQuality: 100, exact: true, smartSubsample: true, effort: 3 })
    .toBuffer();
}
