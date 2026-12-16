import { gzip } from "../../src/format/gzip.ts"

const BLOCK = 512

export type Entry = {
  readonly path: string
  readonly content?: Uint8Array
  /** Text to write over the header, by offset, before the checksum is calculated. */
  readonly header?: Readonly<Record<number, string>>
}

function latin1(text: string): Uint8Array {
  return Uint8Array.from(text, (char) => char.charCodeAt(0))
}

function octal(value: number, digits: number): string {
  return `${value.toString(8).padStart(digits, "0")}\0`
}

function entryBlocks({
  path,
  content = new Uint8Array(),
  header = {},
}: Entry): Uint8Array {
  const size = content.byteLength
  const blocks = new Uint8Array(BLOCK + Math.ceil(size / BLOCK) * BLOCK)
  const fields = {
    0: path,
    100: octal(0o644, 7),
    108: octal(0, 7),
    116: octal(0, 7),
    124: octal(size, 11),
    136: octal(0, 11),
    156: "0",
    257: "ustar\x0000",
    329: octal(0, 7),
    337: octal(0, 7),
    ...header,
    148: " ".repeat(8),
  }
  for (const [offset, text] of Object.entries(fields)) {
    blocks.set(latin1(text), Number(offset))
  }
  const sum = blocks.subarray(0, BLOCK).reduce((total, byte) => total + byte, 0)
  blocks.set(latin1(header[148] ?? `${octal(sum, 6)} `), 148)
  blocks.set(content, BLOCK)
  return blocks
}

/** A tar archive written apart from src/, in the given order and with any header, to test the reader. */
export function tarOf(
  entries: readonly Entry[],
  endBlocks: number = 2,
): Uint8Array {
  return Buffer.concat([
    ...entries.map(entryBlocks),
    new Uint8Array(endBlocks * BLOCK),
  ])
}

export function packOf(
  entries: readonly Entry[],
  endBlocks?: number,
): Uint8Array {
  return gzip(tarOf(entries, endBlocks))
}
