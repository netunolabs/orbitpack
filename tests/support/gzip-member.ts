import { constants, crc32, deflateRawSync } from "node:zlib"

type Changes = {
  /** Bytes to write over the ten fixed ones of the header, by offset. */
  readonly header?: Readonly<Record<number, number>>
  /** What follows the fixed header, such as a file name. */
  readonly fields?: Uint8Array
  readonly deflated?: Uint8Array
  readonly crc?: number
  readonly size?: number
}

/** A gzip member written apart from src/, with any header and trailer, to test the reader. */
export function gzipMember(
  content: Uint8Array,
  {
    header = {},
    fields = new Uint8Array(),
    deflated = deflateRawSync(content),
    crc = crc32(content),
    size = content.byteLength,
  }: Changes = {},
): Uint8Array {
  const start = Uint8Array.of(0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 255)
  for (const [offset, byte] of Object.entries(header)) {
    start[Number(offset)] = byte
  }
  const trailer = Buffer.alloc(8)
  trailer.writeUInt32LE(crc, 0)
  trailer.writeUInt32LE(size, 4)
  return Buffer.concat([start, fields, deflated, trailer])
}

/** A file of 9 MiB that would be 9 GiB of zeros: a reader that does not stop at its limit never ends. */
export function bomb(): Uint8Array {
  const mebibyte = deflateRawSync(new Uint8Array(1024 * 1024), {
    finishFlush: constants.Z_FULL_FLUSH,
  })
  const deflated = Buffer.concat(Array<Uint8Array>(9 * 1024).fill(mebibyte))
  return gzipMember(new Uint8Array(), { deflated })
}
