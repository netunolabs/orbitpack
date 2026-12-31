import { invalid, type Result, valid } from "./problem.ts"
import { quote } from "./text.ts"

const BLOCK = 512
const END_BLOCKS = 2
const REGULAR_FILE = "0"
const ASCII = new TextEncoder()
export const WRONG_ENCODING =
  "has a tar archive that is not encoded as the format requires: build it again from its folder"
const UTF8 = new TextDecoder("utf-8", { ignoreBOM: true })

export type Files = ReadonlyMap<string, Uint8Array>

/** Byte order, with the manifest in front so that a reader finds it without reading the rest. */
export function byArchiveOrder(first: string) {
  return (a: string, b: string): number => {
    if (a === b) return 0
    if (a === first) return -1
    if (b === first) return 1
    return a < b ? -1 : 1
  }
}

function padded(size: number): number {
  return Math.ceil(size / BLOCK) * BLOCK
}

/** The header and the content of one file. */
export function entrySize({ byteLength }: Uint8Array): number {
  return BLOCK + padded(byteLength)
}

export function tarSize(files: Files): number {
  let size = END_BLOCKS * BLOCK
  for (const bytes of files.values()) size += entrySize(bytes)
  return size
}

function octal(value: number, digits: number): string {
  return `${value.toString(8).padStart(digits, "0")}\0`
}

/** The only header that the format allows for this path and size. */
function writeHeader(header: Uint8Array, path: string, size: number): void {
  const write = (offset: number, text: string) => {
    ASCII.encodeInto(text, header.subarray(offset))
  }
  write(0, path)
  write(100, octal(0o644, 7))
  write(108, octal(0, 7))
  write(116, octal(0, 7))
  write(124, octal(size, 11))
  write(136, octal(0, 11))
  write(148, " ".repeat(8))
  write(156, REGULAR_FILE)
  write(257, "ustar\x0000")
  write(329, octal(0, 7))
  write(337, octal(0, 7))
  write(148, `${octal(sum(header), 6)} `)
}

function sum(header: Uint8Array): number {
  return header.reduce((total, byte) => total + byte, 0)
}

export function writeTar(files: Files, first: string): Uint8Array {
  const tar = new Uint8Array(tarSize(files))
  let offset = 0
  for (const path of [...files.keys()].sort(byArchiveOrder(first))) {
    const bytes = files.get(path) ?? new Uint8Array()
    writeHeader(tar.subarray(offset, offset + BLOCK), path, bytes.byteLength)
    tar.set(bytes, offset + BLOCK)
    offset += entrySize(bytes)
  }
  return tar
}

type Header = {
  readonly path: string
  readonly size: number
  readonly type: string
}

function readHeader(header: Uint8Array): Header | undefined {
  const field = (start: number, end: number) =>
    UTF8.decode(header.subarray(start, end)).replace(/\0.*$/s, "")
  const size = field(124, 136)
  if (!/^[0-7]+ *$/.test(size)) return undefined
  return {
    path: field(0, 100),
    size: Number.parseInt(size, 8),
    type: String.fromCharCode(header[156] ?? 0),
  }
}

/** Reads the entries without judging their encoding: isOnlyEncoding() does it. */
export function readTar(tar: Uint8Array): Result<Files> {
  const files = new Map<string, Uint8Array>()
  let offset = 0
  while (offset + BLOCK <= tar.byteLength) {
    const block = tar.subarray(offset, offset + BLOCK)
    if (block.every((byte) => byte === 0)) return valid(files)
    const header = readHeader(block)
    if (!header) {
      return invalid({ code: "bad-tar", message: WRONG_ENCODING })
    }
    const { path, size, type } = header
    if (type !== REGULAR_FILE) {
      const message = `has a tar entry that is not a regular file, ${quote(path)}: build it again from its folder`
      return invalid({ code: "bad-tar", message })
    }
    if (files.has(path)) {
      return invalid({
        code: "bad-tar",
        message: `has ${quote(path)} more than once`,
      })
    }
    const start = offset + BLOCK
    files.set(path, tar.subarray(start, start + size))
    offset = start + padded(size)
  }
  return invalid({
    code: "bad-tar",
    message: "has a tar archive that ends too early",
  })
}

/** The first file of an archive that may be cut short, or undefined. */
export function readFirstFile(
  tar: Uint8Array,
  path: string,
): Uint8Array | undefined {
  const header = readHeader(tar.subarray(0, BLOCK))
  if (header?.path !== path || header.size > tar.byteLength - BLOCK) {
    return undefined
  }
  return tar.subarray(BLOCK, BLOCK + header.size)
}

/** The format allows one encoding of the same files, so that two readers never see two packs. */
export function isOnlyEncoding(
  tar: Uint8Array,
  files: Files,
  first: string,
): boolean {
  const only = writeTar(files, first)
  return (
    only.byteLength === tar.byteLength &&
    only.every((byte, index) => byte === tar[index])
  )
}
