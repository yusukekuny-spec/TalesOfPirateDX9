/** Metadata part of the packed model, skeleton and effect files. */

export interface ModelMaterial {
  /** File below `tex/`, empty when the picture is missing or unreadable. */
  texture: string;
  opacity: number;
  /** Blend preset of the client: 0 none, 1 add, 2 colour-add, 3 screen, 4 alpha, 5 subtract. */
  transp: number;
  alphaTest: boolean;
  alphaBlend: boolean;
  srcBlend: number;
  destBlend: number;
  /** D3DCULL: 1 none, 2 clockwise, otherwise the default. */
  cull: number;
  unlit: boolean;
  diffuse: [number, number, number, number];
  emissive: [number, number, number];
}

export interface ModelMeta {
  matrix: number[] | null;
  /** Triangle ranges into the index array; the entry number is the material number. */
  subsets: { start: number; count: number }[];
  materials: ModelMaterial[];
  dummies: { id: number; matrix: number[] }[];
  skinned: boolean;
  matrixFrames: number;
  uvAnims: { subset: number; frames: number }[];
  texAnims: { subset: number; textures: string[] }[];
  opacityAnims: { subset: number; keys: [number, number][] }[];
}

export interface SkeletonMeta {
  bones: { name: string; parent: number }[];
  dummies: { id: number; bone: number; matrix: number[] }[];
  frames: number;
  /** Per bone: position is stored per frame (true) or once (false). */
  moving: boolean[];
  /** Bones that keep whole matrices in `shape`, nine numbers per frame, because they are stretched, slanted or mirrored. */
  shaped: number[];
  /** Action number → [first frame, last frame, key frames...]. */
  actions: Record<number, number[]>;
}
