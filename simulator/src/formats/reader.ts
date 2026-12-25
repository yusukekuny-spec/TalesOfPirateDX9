/** Little-endian cursor over a binary file. Reads past the end throw instead of returning junk. */
export class Reader {
  readonly view: DataView;
  pos = 0;

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get length() {
    return this.bytes.byteLength;
  }
  get remaining() {
    return this.length - this.pos;
  }

  private take(n: number) {
    if (n < 0 || this.pos + n > this.length) {
      throw new Error(`unexpected end of file: need ${n} bytes at ${this.pos} of ${this.length}`);
    }
    const at = this.pos;
    this.pos += n;
    return at;
  }

  skip(n: number) {
    this.take(n);
  }
  u8() {
    return this.view.getUint8(this.take(1));
  }
  bool() {
    return this.u8() !== 0;
  }
  u16() {
    return this.view.getUint16(this.take(2), true);
  }
  u32() {
    return this.view.getUint32(this.take(4), true);
  }
  i32() {
    return this.view.getInt32(this.take(4), true);
  }
  f32() {
    return this.view.getFloat32(this.take(4), true);
  }
  f32s(n: number) {
    const at = this.take(n * 4);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = this.view.getFloat32(at + i * 4, true);
    return out;
  }
  u32s(n: number) {
    const at = this.take(n * 4);
    const out = new Uint32Array(n);
    for (let i = 0; i < n; i++) out[i] = this.view.getUint32(at + i * 4, true);
    return out;
  }
  u8s(n: number) {
    const at = this.take(n);
    return this.bytes.slice(at, at + n);
  }
  /** Fixed-width, NUL-terminated string. Names in the game files are plain ASCII or GBK; bytes are kept 1:1. */
  str(n: number) {
    const at = this.take(n);
    let s = '';
    for (let i = at; i < at + n && this.bytes[i] !== 0; i++) s += String.fromCharCode(this.bytes[i]);
    return s;
  }
}
