import { createHash, randomBytes } from "node:crypto"
import {
  constants,
  deflateRawSync,
  inflateRawSync,
  crc32 as nodeCrc32,
} from "node:zlib"
import { afterEach, describe, expect, it, vi } from "vitest"
import { crc32 } from "../../src/format/crc32.ts"
import { gunzip } from "../../src/format/gunzip.ts"
import { gunzipStream } from "../../src/format/gunzip-stream.ts"
import { accepted } from "../support/accepted.ts"
import { bomb, gzipMember } from "../support/gzip-member.ts"
import { bytes } from "../support/pack.ts"
import { reasons } from "../support/problems.ts"

const LIMIT = 66_000
const TEXT = bytes("You write ads. ".repeat(50))
const DAMAGED = "has damaged gzip data, or data after the end of it"

function trailerOf(content: Uint8Array): Uint8Array {
  return gzipMember(content).subarray(-8)
}

function sha256(content: Uint8Array): string {
  return createHash("sha256").update(content).digest("hex")
}

describe("crc32", () => {
  it.each([
    ["nothing", new Uint8Array()],
    ["text", TEXT],
    ["random bytes", randomBytes(5000)],
  ])("is the checksum of %s", (_, content) => {
    expect(crc32(content)).toBe(nodeCrc32(content))
  })
})

describe("gunzipStream", () => {
  it.each([
    ["nothing", new Uint8Array()],
    ["text", TEXT],
    ["random bytes, in more than one chunk", randomBytes(60_000)],
  ])("reads %s", async (_, content) => {
    const read = accepted(await gunzipStream(gzipMember(content), LIMIT))
    expect(sha256(read)).toBe(sha256(content))
  })

  it.each([
    ["level 0", { level: 0 }],
    ["fixed codes", { strategy: constants.Z_FIXED }],
    ["literals only", { strategy: constants.Z_HUFFMAN_ONLY }],
  ])("reads data compressed with %s", async (_, options) => {
    const file = gzipMember(TEXT, { deflated: deflateRawSync(TEXT, options) })
    expect(sha256(accepted(await gunzipStream(file, LIMIT)))).toBe(sha256(TEXT))
  })

  it("reads a file that is part of a larger buffer", async () => {
    const around = Buffer.concat([bytes("before"), gzipMember(TEXT), TEXT])
    const file = around.subarray(6, -TEXT.byteLength)
    expect(sha256(accepted(await gunzipStream(file, LIMIT)))).toBe(sha256(TEXT))
  })

  it.each([
    ["is empty", new Uint8Array()],
    ["has another first byte", gzipMember(TEXT, { header: { 0: 0x1e } })],
    ["has a name in the header", gzipMember(TEXT, { header: { 3: 8 } })],
  ])("refuses a file that %s, as gunzip() does", async (_, file) => {
    const read = await gunzipStream(file, LIMIT)
    expect(read.ok).toBe(false)
    expect(read).toEqual(gunzip(file, LIMIT))
  })

  it.each([
    ["checksum", gzipMember(TEXT, { crc: 1 })],
    ["size", gzipMember(TEXT, { size: TEXT.byteLength + 1 })],
    [
      "kind of block",
      gzipMember(TEXT, { deflated: Uint8Array.of(0b111, 0, 0, 0) }),
    ],
  ])("refuses a wrong %s", async (_, file) => {
    expect(reasons(await gunzipStream(file, LIMIT))).toEqual([DAMAGED])
  })

  it("refuses a file that is cut short anywhere after the fourth byte", async () => {
    const file = gzipMember(TEXT)
    for (let end = 4; end < file.byteLength; end++) {
      const read = await gunzipStream(file.subarray(0, end), LIMIT)
      expect(reasons(read)).toEqual([DAMAGED])
    }
  })

  it.each([
    ["a second member", gzipMember(TEXT)],
    ["an empty second member", gzipMember(new Uint8Array())],
    ["one zero", new Uint8Array(1)],
    ["other bytes", bytes("more")],
    ["bytes that end in the same trailer", trailerOf(TEXT)],
    [
      "zeros that end in the same trailer",
      Buffer.concat([new Uint8Array(512), trailerOf(TEXT)]),
    ],
  ])("refuses %s after the data", async (_, extra) => {
    const file = Buffer.concat([gzipMember(TEXT), extra])
    expect(gunzip(file, LIMIT).ok).toBe(false)
    expect(reasons(await gunzipStream(file, LIMIT))).toEqual([DAMAGED])
  })

  it("refuses an empty member before the data", async () => {
    const file = Buffer.concat([gzipMember(new Uint8Array()), gzipMember(TEXT)])
    expect(gunzip(file, LIMIT).ok).toBe(false)
    expect(reasons(await gunzipStream(file, LIMIT))).toEqual([DAMAGED])
  })

  it("accepts data of exactly the limit and refuses one byte more", async () => {
    const file = gzipMember(TEXT)
    expect((await gunzipStream(file, TEXT.byteLength)).ok).toBe(true)
    expect(reasons(await gunzipStream(file, TEXT.byteLength - 1))).toEqual([
      "is larger than 10 MiB when decompressed",
    ])
  })

  it("stops decompressing at the limit, without more memory", async () => {
    const file = bomb()
    const before = process.resourceUsage().maxRSS / 1024
    expect(reasons(await gunzipStream(file, LIMIT))).toEqual([
      "is larger than 10 MiB when decompressed",
    ])
    expect(process.resourceUsage().maxRSS / 1024 - before).toBeLessThan(100)
  })
})

type Place = "same chunk" | "next chunk"

/** A runtime that ignores bytes after the data only in some places. Returns how many bytes it is given. */
function runtimeThatIgnores(...places: readonly Place[]): () => number {
  let given = 0
  class Stream extends TransformStream<Uint8Array, Uint8Array> {
    constructor() {
      const chunks: Uint8Array[] = []
      super({
        transform(chunk) {
          chunks.push(chunk)
          given += chunk.byteLength
        },
        flush(controller) {
          const { buffer, engine } = inflateRawSync(Buffer.concat(chunks), {
            info: true,
          }) as unknown as {
            buffer: Uint8Array
            engine: { bytesWritten: number }
          }
          let start = 0
          for (const { byteLength } of chunks) {
            const place =
              start < engine.bytesWritten ? "same chunk" : "next chunk"
            start += byteLength
            if (start > engine.bytesWritten && !places.includes(place)) {
              throw new TypeError("there are bytes after the data")
            }
          }
          if (buffer.byteLength > 0) controller.enqueue(buffer)
        },
      })
    }
  }
  vi.stubGlobal("DecompressionStream", Stream)
  return () => given
}

/** Deflate data of exactly `size` bytes, in one block that is not compressed. */
function stored(content: Uint8Array): Uint8Array {
  const head = Buffer.alloc(5, 1)
  head.writeUInt16LE(content.byteLength, 1)
  head.writeUInt16LE(0xffff - content.byteLength, 3)
  return Buffer.concat([head, content])
}

describe.each<[string, readonly Place[]]>([
  ["ignores nothing", []],
  ["ignores bytes in the chunk where the data ends", ["same chunk"]],
  ["ignores the chunks after the data", ["next chunk"]],
  ["ignores everything after the data", ["same chunk", "next chunk"]],
])("gunzipStream, in a runtime that %s", (_, places) => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const oneChunk = randomBytes(16 * 1024 - 5)
  const file = gzipMember(oneChunk, { deflated: stored(oneChunk) })

  it("reads what has nothing after the data", async () => {
    runtimeThatIgnores(...places)
    for (const [content, good] of [
      [TEXT, gzipMember(TEXT)],
      [oneChunk, file],
    ] as const) {
      expect(sha256(accepted(await gunzipStream(good, LIMIT)))).toBe(
        sha256(content),
      )
    }
  })

  it("refuses bytes after the data, in its last chunk or in the next one", async () => {
    runtimeThatIgnores(...places)
    for (const good of [gzipMember(TEXT), file]) {
      const extra = Buffer.concat([good, new Uint8Array(1), good.subarray(-8)])
      expect(reasons(await gunzipStream(extra, LIMIT))).toEqual([DAMAGED])
    }
  })

  it("decompresses the data twice only when it has to", async () => {
    const given = runtimeThatIgnores(...places)
    accepted(await gunzipStream(file, LIMIT))
    const times = Math.round(given() / file.byteLength)
    expect(times).toBe(places.length > 0 ? 2 : 1)
  })
})
