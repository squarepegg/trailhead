/**
 * A 64-bit hash of sim state, bit for bit: every number goes in as its eight IEEE-754 bytes, so two states hash the same only if every
 * value is identical (not merely close). Two FNV-1a style lanes over the two 32-bit halves of each double. Not cryptographic: it is
 * for noticing that two runs went apart, and on which tick.
 */
export class Digest {
  #a = 0x811c9dc5;
  #b = 0x01000193 ^ 0x9e3779b9;
  readonly #f = new Float64Array(1);
  readonly #u = new Uint32Array(this.#f.buffer);

  num(x: number): this {
    this.#f[0] = x;
    this.#word(this.#u[0]!);
    this.#word(this.#u[1]!);
    return this;
  }

  bool(x: boolean): this {
    return this.#word(x ? 1 : 2);
  }

  /** A string, null or undefined (each distinct from the others and from every number). */
  str(s: string | null | undefined): this {
    if (s === null) return this.#word(3);
    if (s === undefined) return this.#word(4);
    this.#word(5 + s.length);
    for (let i = 0; i < s.length; i++) this.#word(s.charCodeAt(i));
    return this;
  }

  /** Any JSON-able value, through its JSON text (which round-trips numbers exactly). */
  json(v: unknown): this {
    return this.str(v === undefined ? undefined : JSON.stringify(v));
  }

  #word(w: number): this {
    this.#a = Math.imul(this.#a ^ w, 0x01000193);
    this.#b = Math.imul(this.#b ^ ((w << 13) | (w >>> 19)), 0x5bd1e995);
    this.#b ^= this.#b >>> 15;
    return this;
  }

  /** The hash so far, 16 hex digits. */
  hex(): string {
    return (this.#a >>> 0).toString(16).padStart(8, '0') + (this.#b >>> 0).toString(16).padStart(8, '0');
  }
}
