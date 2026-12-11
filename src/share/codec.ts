// Low-level byte helpers for the share format: unsigned/zigzag varints and base64url.

export class ByteWriter {
  private bytes: number[] = []
  u8(v: number) {
    this.bytes.push(v & 0xff)
  }
  /** Unsigned LEB128 varint (non-negative integers up to 2^53). */
  uvar(v: number) {
    if (!Number.isInteger(v) || v < 0) throw new RangeError(`uvar: ${v}`)
    while (v >= 0x80) {
      this.bytes.push((v % 0x80) | 0x80)
      v = Math.floor(v / 0x80)
    }
    this.bytes.push(v)
  }
  /** Signed integer via zigzag. */
  svar(v: number) {
    this.uvar(v >= 0 ? v * 2 : -v * 2 - 1)
  }
  toBytes(): Uint8Array {
    return Uint8Array.from(this.bytes)
  }
}

export class ByteReader {
  private i = 0
  constructor(private readonly b: Uint8Array) {}
  get done() {
    return this.i >= this.b.length
  }
  u8(): number {
    if (this.i >= this.b.length) throw new RangeError('unexpected end of data')
    return this.b[this.i++]
  }
  uvar(): number {
    let v = 0, mul = 1
    for (let n = 0; n < 8; n++) {
      const byte = this.u8()
      v += (byte & 0x7f) * mul
      if (byte < 0x80) return v
      mul *= 0x80
    }
    throw new RangeError('varint too long')
  }
  svar(): number {
    const z = this.uvar()
    return z % 2 === 0 ? z / 2 : -(z + 1) / 2
  }
}

export function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(s: string): Uint8Array {
  const clean = s.trim().replace(/-/g, '+').replace(/_/g, '/')
  if (!/^[A-Za-z0-9+/]*$/.test(clean)) throw new Error('invalid characters in share code')
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4)
  const bin = atob(padded)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** 16-bit FNV-1a style hash of strings (used to detect schedule changes between encode/decode). */
export function hash16(parts: string[]): number {
  let h = 0x811c9dc5
  for (const p of parts) {
    for (let i = 0; i < p.length; i++) {
      h ^= p.charCodeAt(i)
      h = Math.imul(h, 0x01000193) >>> 0
    }
    h ^= 0x2c
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return (h ^ (h >>> 16)) & 0xffff
}
