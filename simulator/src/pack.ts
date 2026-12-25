/**
 * Small binary container shared by the converter and the page: a JSON header followed by typed
 * arrays, each aligned to 4 bytes.
 */

const KINDS = {
  f32: Float32Array, u32: Uint32Array, i16: Int16Array, u16: Uint16Array, u8: Uint8Array, i8: Int8Array,
} as const;
type Kind = keyof typeof KINDS;
export type PackArray = Float32Array | Uint32Array | Int16Array | Uint16Array | Uint8Array | Int8Array;

interface Header {
  meta: unknown;
  arrays: Record<string, [Kind, number, number]>;
}

export function pack(meta: unknown, arrays: Record<string, PackArray>): Uint8Array {
  const views: Header['arrays'] = {};
  let size = 0;
  for (const [name, a] of Object.entries(arrays)) {
    const kind = (Object.keys(KINDS) as Kind[]).find((k) => a instanceof KINDS[k])!;
    views[name] = [kind, size, a.length];
    size += (a.byteLength + 3) & ~3;
  }
  let head = JSON.stringify({ meta, arrays: views } satisfies Header);
  let bytes = new TextEncoder().encode(head);
  while (bytes.length & 3) bytes = new TextEncoder().encode((head += ' '));
  const out = new Uint8Array(4 + bytes.length + size);
  new DataView(out.buffer).setUint32(0, bytes.length, true);
  out.set(bytes, 4);
  for (const [name, a] of Object.entries(arrays)) {
    out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), 4 + bytes.length + views[name][1]);
  }
  return out;
}

export interface Unpacked<M> {
  meta: M;
  get<T extends PackArray>(name: string): T;
  has(name: string): boolean;
}

export function unpack<M>(buffer: ArrayBuffer): Unpacked<M> {
  const length = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as Header;
  const base = 4 + length;
  return {
    meta: header.meta as M,
    has: (name) => name in header.arrays,
    get: <T extends PackArray>(name: string) => {
      const view = header.arrays[name];
      if (!view) throw new Error(`packed file has no "${name}"`);
      return new KINDS[view[0]](buffer, base + view[1], view[2]) as PackArray as T;
    },
  };
}
