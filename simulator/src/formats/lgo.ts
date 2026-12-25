import { Reader } from './reader.ts';

/**
 * Parser for the client's `.lgo` geometry files.
 * Follows `lwGeomObjInfo::Load` in sources/Engine/src/lwExpObj.cpp, including the older mesh and
 * material layouts that the client still accepts.
 */

/** Values of `transp_type` after the client's own remapping. */
export const Transp = {
  Filter: 0,
  Additive: 1,
  Additive1: 2,
  Additive2: 3,
  Additive3: 4,
  Subtractive: 5,
} as const;

const D3DRS = { ALPHATESTENABLE: 15, SRCBLEND: 19, DESTBLEND: 20, CULLMODE: 22, ALPHABLENDENABLE: 27, LIGHTING: 137 };
const FVF = { NORMAL: 0x10, DIFFUSE: 0x40, TEXMASK: 0xf00, LASTBETA_UBYTE4: 0x1000 };
const NONE = 0xffffffff;

export interface LgoMaterial {
  opacity: number;
  transp: number;
  diffuse: [number, number, number, number];
  emissive: [number, number, number];
  texture: string;
  /** ARGB colour made transparent when the texture is loaded, 0 when unused. */
  colorKey: number;
  alphaTest: boolean;
  alphaBlend: boolean;
  srcBlend: number;
  destBlend: number;
  cull: number;
  unlit: boolean;
}

export interface LgoSubset {
  primitives: number;
  start: number;
  vertices: number;
  minIndex: number;
}

export interface LgoDummy {
  id: number;
  matrix: Float32Array;
}

/** Texture-coordinate animation of one subset (one 4x4 matrix per frame). */
export interface LgoUvAnim {
  subset: number;
  stage: number;
  frames: number;
  matrices: Float32Array;
}

export interface LgoTexAnim {
  subset: number;
  stage: number;
  textures: string[];
}

export interface LgoOpacityAnim {
  subset: number;
  keys: { key: number; value: number }[];
}

export interface Lgo {
  version: number;
  matrix: Float32Array;
  materials: LgoMaterial[];
  primitiveType: number;
  positions: Float32Array;
  normals: Float32Array | null;
  uvs: Float32Array[];
  colors: Uint32Array | null;
  /** 4 local bone slots per vertex; look them up in `bones`. */
  skinIndex: Uint8Array | null;
  skinWeight: Float32Array | null;
  bones: Uint32Array;
  influences: number;
  indices: Uint32Array;
  subsets: LgoSubset[];
  dummies: LgoDummy[];
  /** Whole-object animation, one 4x3 matrix per frame. */
  matrixAnim: { frames: number; matrices: Float32Array } | null;
  uvAnims: LgoUvAnim[];
  texAnims: LgoTexAnim[];
  opacityAnims: LgoOpacityAnim[];
  warnings: string[];
}

export function parseLgo(bytes: Uint8Array): Lgo {
  const r = new Reader(bytes);
  const version = r.u32();
  if (version !== 0 && (version < 0x1000 || version > 0x1005)) {
    throw new Error(`unknown geometry version 0x${version.toString(16)}`);
  }
  r.skip(12); // id, parent id, type
  const out: Lgo = {
    version,
    matrix: r.f32s(16),
    materials: [],
    primitiveType: 4,
    positions: new Float32Array(),
    normals: null,
    uvs: [],
    colors: null,
    skinIndex: null,
    skinWeight: null,
    bones: new Uint32Array(),
    influences: 0,
    indices: new Uint32Array(),
    subsets: [],
    dummies: [],
    matrixAnim: null,
    uvAnims: [],
    texAnims: [],
    opacityAnims: [],
    warnings: [],
  };
  r.skip(16 + 8); // render control, state control
  const [materialSize, meshSize, helperSize, animSize] = r.u32s(4);
  if (materialSize > 100000) throw new Error('material block too large');

  let at = r.pos;
  if (materialSize) readMaterials(r, version, materialSize, out);
  at += materialSize;
  if (r.pos !== at) out.warnings.push(`material block: read to ${r.pos}, header says ${at}`);
  r.pos = at;

  if (meshSize) readMesh(r, version, out);
  if (r.pos !== at + meshSize) out.warnings.push(`mesh block: read to ${r.pos}, header says ${at + meshSize}`);
  // Many modded models carry stale sizes. The client reads block after block without using them,
  // so the position reached by reading wins.
  at = r.pos;

  // Attachment points and animations are extras: a damaged one must not lose the mesh.
  try {
    if (helperSize) readHelpers(r, version, out);
    if (helperSize) r.pos = at + helperSize;
    if (animSize) readAnims(r, version, out);
  } catch (e) {
    out.warnings.push(`helper/animation block: ${(e as Error).message}`);
  }
  return out;
}

function readMaterials(r: Reader, fileVersion: number, size: number, out: Lgo) {
  let version = fileVersion;
  if (version === 0) version = r.u32();
  else version = 2;
  const count = r.u32();
  const headBytes = fileVersion === 0 ? 8 : 4;
  if (!count) return;
  const stride = (size - headBytes) / count;
  const expected = version === 2 ? 1004 : version === 1 ? 1164 : 1028;
  if (stride !== expected) out.warnings.push(`material stride ${stride}, expected ${expected}`);
  for (let i = 0; i < count; i++) {
    const m: LgoMaterial = {
      opacity: 1,
      transp: Transp.Filter,
      diffuse: [1, 1, 1, 1],
      emissive: [0, 0, 0],
      texture: '',
      colorKey: 0,
      alphaTest: false,
      alphaBlend: false,
      srcBlend: 0,
      destBlend: 0,
      cull: 0,
      unlit: false,
    };
    if (version > 0) {
      m.opacity = r.f32();
      m.transp = r.u32();
    }
    const mtl = r.f32s(17); // diffuse, ambient, specular, emissive (rgba each), power
    m.diffuse = [mtl[0], mtl[1], mtl[2], mtl[3]];
    m.emissive = [mtl[12], mtl[13], mtl[14]];
    const states: [number, number][] = [];
    if (version === 2) {
      for (let k = 0; k < 8; k++) {
        states.push([r.u32(), r.u32()]);
        r.skip(4); // value to restore afterwards
      }
    } else {
      for (let k = 0; k < 8; k++) states.push([r.u32(), r.u32()]);
      r.skip(64); // second state set, unused by the client
    }
    let additive = false;
    for (const [state, value] of states) {
      if (state === NONE) break;
      if (state === D3DRS.ALPHATESTENABLE) m.alphaTest = value !== 0;
      if (state === D3DRS.ALPHABLENDENABLE) m.alphaBlend = value !== 0;
      if (state === D3DRS.SRCBLEND) m.srcBlend = value;
      if (state === D3DRS.DESTBLEND) {
        m.destBlend = value;
        if (value === 2 || value === 4) additive = true; // ONE or INVSRCCOLOR: the client turns lighting off
      }
      if (state === D3DRS.CULLMODE) m.cull = value;
      if (state === D3DRS.LIGHTING) m.unlit = value === 0;
    }
    if (additive) m.unlit = true;
    if (m.transp === 2) m.transp = Transp.Subtractive;
    for (let s = 0; s < 4; s++) {
      const stage = r.u32();
      let colorKey: number;
      if (version === 0) {
        r.skip(4);
        colorKey = r.u32();
        r.skip(4);
      } else {
        r.skip(4 * 8);
        r.skip(4);
        colorKey = r.u32();
      }
      const file = r.str(64);
      if (version > 0) r.skip(4);
      r.skip(version === 2 ? 96 : 128);
      if (s === 0 && stage !== NONE) {
        m.texture = file;
        m.colorKey = colorKey;
      }
    }
    out.materials.push(m);
  }
}

function readMesh(r: Reader, fileVersion: number, out: Lgo) {
  const version = fileVersion === 0 ? r.u32() : fileVersion;
  const fvf = r.u32();
  out.primitiveType = r.u32();
  const vertexCount = r.u32();
  const indexCount = r.u32();
  const subsetCount = r.u32();
  const boneCount = r.u32();
  const modern = version >= 0x1004;
  let elements = 0;
  if (modern) {
    out.influences = r.u32();
    elements = r.u32();
    r.skip(96);
  } else {
    out.influences = boneCount ? 2 : 0;
    r.skip(version === 0 ? 128 : 96);
  }
  if (vertexCount > 200000 || indexCount > 1000000 || subsetCount > 64) throw new Error('implausible mesh header');
  const readSubsets = () => {
    for (let i = 0; i < subsetCount; i++) {
      out.subsets.push({ primitives: r.u32(), start: r.u32(), vertices: r.u32(), minIndex: r.u32() });
    }
  };
  if (modern) r.skip(elements * 8);
  else readSubsets();

  out.positions = r.f32s(vertexCount * 3);
  if (fvf & FVF.NORMAL) out.normals = r.f32s(vertexCount * 3);
  const sets = (fvf & FVF.TEXMASK) >> 8;
  for (let i = 0; i < Math.min(sets, 4); i++) out.uvs.push(r.f32s(vertexCount * 2));
  if (fvf & FVF.DIFFUSE) out.colors = r.u32s(vertexCount);
  if (modern ? boneCount > 0 : (fvf & FVF.LASTBETA_UBYTE4) !== 0) {
    out.skinIndex = new Uint8Array(vertexCount * 4);
    out.skinWeight = new Float32Array(vertexCount * 4);
    for (let v = 0; v < vertexCount; v++) {
      for (let k = 0; k < 4; k++) out.skinIndex[v * 4 + k] = r.u8();
      for (let k = 0; k < 4; k++) out.skinWeight[v * 4 + k] = r.f32();
    }
    out.bones = modern ? r.u32s(boneCount) : Uint32Array.from(r.u8s(boneCount));
  }
  out.indices = r.u32s(indexCount);
  if (modern) readSubsets();
  for (const i of out.indices) if (i >= vertexCount) throw new Error(`index ${i} outside ${vertexCount} vertices`);
}

function readHelpers(r: Reader, fileVersion: number, out: Lgo) {
  if (fileVersion === 0) r.skip(4);
  const type = r.u32();
  if (!(type & 1)) return;
  const count = r.u32();
  if (count > 1000) throw new Error(`implausible dummy count ${count}`);
  for (let i = 0; i < count; i++) {
    const id = r.u32();
    out.dummies.push({ id, matrix: r.f32s(16) });
    if (fileVersion >= 0x1001) r.skip(64 + 8); // local matrix, parent type and id
  }
}

function readAnims(r: Reader, fileVersion: number, out: Lgo) {
  if (fileVersion === 0) r.skip(4);
  const SUBSETS = 16;
  const STAGES = 4;
  const boneSize = r.u32();
  const matrixSize = r.u32();
  const opacity = fileVersion >= 0x1005 ? r.u32s(SUBSETS) : new Uint32Array(SUBSETS);
  const uv = r.u32s(SUBSETS * STAGES);
  const img = r.u32s(SUBSETS * STAGES);
  if (boneSize) throw new Error('embedded bone animation is not used by equipment');
  if (matrixSize) {
    const frames = r.u32();
    out.matrixAnim = { frames, matrices: r.f32s(frames * 12) };
  }
  for (let i = 0; i < SUBSETS; i++) {
    if (!opacity[i]) continue;
    const keys = [];
    for (let n = r.u32(); n > 0; n--) {
      const key = r.u32();
      r.skip(4); // interpolation type, always linear here
      keys.push({ key, value: r.f32() });
    }
    out.opacityAnims.push({ subset: i, keys });
  }
  for (let i = 0; i < SUBSETS * STAGES; i++) {
    if (!uv[i]) continue;
    const frames = r.u32();
    out.uvAnims.push({ subset: i >> 2, stage: i & 3, frames, matrices: r.f32s(frames * 16) });
  }
  for (let i = 0; i < SUBSETS * STAGES; i++) {
    if (!img[i]) continue;
    const textures: string[] = [];
    for (let n = r.u32(); n > 0; n--) {
      r.skip(44);
      textures.push(r.str(64));
      r.skip(4 + 96);
    }
    out.texAnims.push({ subset: i >> 2, stage: i & 3, textures });
  }
}
