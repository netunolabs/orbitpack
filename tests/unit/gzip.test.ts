import { createHash, randomBytes } from "node:crypto"
import { constants, deflateRawSync, gunzipSync } from "node:zlib"
import { describe, expect, it } from "vitest"
import { gunzip } from "../../src/format/gunzip.ts"
import { gunzipStart, gzip } from "../../src/format/gzip.ts"
import { accepted } from "../support/accepted.ts"
import { bomb, gzipMember } from "../support/gzip-member.ts"
import { bytes } from "../support/pack.ts"
import { reasons } from "../support/problems.ts"

const LIMIT = 66_000
const TEXT = bytes("You write ads. ".repeat(50))
const FTEXT = 1
const FHCRC = 2
const FEXTRA = 4
const FNAME = 8
const FCOMMENT = 16

function hex(content: Uint8Array): string {
  return Buffer.from(content).toString("hex")
}

/** In MiB, since the start of the process. */
function peakMemory(): number {
  return process.resourceUsage().maxRSS / 1024
}

describe("gzip", () => {
  it("writes a header with no options, time 0, no extra flags and system 255", () => {
    expect(hex(gzip(TEXT).subarray(0, 10))).toBe("1f8b08000000000000ff")
  })

  it.each([
    ["nothing", new Uint8Array()],
    ["text", TEXT],
    ["zeros", new Uint8Array(1024 * 1024)],
    ["random bytes", randomBytes(200_000)],
  ])("writes %s so that another reader gets the same bytes", (_, content) => {
    expect(gunzipSync(gzip(content)).equals(content)).toBe(true)
  })
})

describe("gunzip", () => {
  it.each([
    ["level 0", { level: 0 }],
    ["level 1", { level: 1 }],
    ["level 9", { level: 9 }],
    ["fixed codes", { strategy: constants.Z_FIXED }],
    ["literals only", { strategy: constants.Z_HUFFMAN_ONLY }],
  ])("reads data compressed with %s", (_, options) => {
    const deflated = deflateRawSync(TEXT, options)
    const result = gunzip(gzipMember(TEXT, { deflated }), LIMIT)
    expect(hex(accepted(result))).toBe(hex(TEXT))
  })

  it.each([
    ["time", { 4: 1, 5: 2, 6: 3, 7: 4 }],
    ["extra flags", { 8: 0x99 }],
    ["operating system", { 9: 3 }],
  ])("reads a header with any %s", (_, header) => {
    const result = gunzip(gzipMember(TEXT, { header }), LIMIT)
    expect(hex(accepted(result))).toBe(hex(TEXT))
  })

  it("reads a file that is part of a larger buffer", () => {
    const around = Buffer.concat([bytes("before"), gzipMember(TEXT), TEXT])
    const result = gunzip(around.subarray(6, -TEXT.byteLength), LIMIT)
    expect(hex(accepted(result))).toBe(hex(TEXT))
  })

  it.each([
    ["is empty", new Uint8Array()],
    ["has another first byte", gzipMember(TEXT, { header: { 0: 0x1e } })],
    ["has another second byte", gzipMember(TEXT, { header: { 1: 0x8a } })],
    ["has another method", gzipMember(TEXT, { header: { 2: 7 } })],
    ["ends after two bytes", gzipMember(TEXT).subarray(0, 2)],
  ])("refuses a file that %s", (_, file) => {
    expect(reasons(gunzip(file, LIMIT))).toEqual([
      "is not a .pack file: give a .pack file, or the folder that has pack.yaml",
    ])
  })

  it.each([
    ["FTEXT", FTEXT, ""],
    ["FHCRC", FHCRC, "\0\0"],
    ["FEXTRA", FEXTRA, "\x02\0ab"],
    ["FNAME", FNAME, "marketing.tar\0"],
    ["FCOMMENT", FCOMMENT, "hello\0"],
    ["the first reserved bit", 32, ""],
    ["the last reserved bit", 128, ""],
  ])("refuses a header with %s", (_, flag, field) => {
    const header = { 3: flag }
    const file = gzipMember(TEXT, { header, fields: bytes(field) })
    expect(reasons(gunzip(file, LIMIT))).toEqual([
      "has optional fields in the gzip header",
    ])
  })

  it.each([
    ["checksum", gzipMember(TEXT, { crc: 1 })],
    ["size", gzipMember(TEXT, { size: TEXT.byteLength + 1 })],
    [
      "kind of block",
      gzipMember(TEXT, { deflated: Uint8Array.of(0b111, 0, 0, 0) }),
    ],
  ])("refuses a wrong %s", (_, file) => {
    expect(reasons(gunzip(file, LIMIT))).toEqual(["has damaged gzip data"])
  })

  it("refuses a file that is cut short anywhere after the fourth byte", () => {
    const file = gzipMember(TEXT)
    for (let end = 4; end < file.byteLength; end++) {
      expect(reasons(gunzip(file.subarray(0, end), LIMIT))).toEqual([
        "has damaged gzip data",
      ])
    }
  })

  it("does not say that a file of three bytes has optional fields", () => {
    const file = gzipMember(TEXT).subarray(0, 3)
    expect(reasons(gunzip(file, LIMIT))).toEqual(["has damaged gzip data"])
  })

  it.each([
    ["a second member", gzipMember(TEXT)],
    ["an empty second member", gzipMember(new Uint8Array())],
    ["one zero", new Uint8Array(1)],
    ["a block of zeros", new Uint8Array(512)],
    ["other bytes", bytes("more")],
  ])("refuses %s after the data", (_, extra) => {
    const file = Buffer.concat([gzipMember(TEXT), extra])
    expect(reasons(gunzip(file, LIMIT))).toEqual([
      "has data after the end of the gzip data",
    ])
  })

  it("accepts data of exactly the limit and refuses one byte more", () => {
    const file = gzipMember(TEXT)
    expect(gunzip(file, TEXT.byteLength).ok).toBe(true)
    expect(reasons(gunzip(file, TEXT.byteLength - 1))).toEqual([
      "is larger than 10 MiB when decompressed",
    ])
  })

  it("stops decompressing at the limit, without more memory", () => {
    const file = bomb()
    const before = peakMemory()
    expect(reasons(gunzip(file, LIMIT))).toEqual([
      "is larger than 10 MiB when decompressed",
    ])
    expect(peakMemory() - before).toBeLessThan(100)
  })
})

describe("gunzipStart", () => {
  const hashes = Array.from({ length: 400 }, (_, index) =>
    createHash("sha256").update(String(index)).digest("base64"),
  )
  const content = bytes(hashes.join(""))
  const start = hex(content.subarray(0, 5000))

  it.each([
    ["a plain file", gzipMember(content)],
    [
      "a header with every optional field",
      gzipMember(content, {
        header: { 3: FTEXT | FHCRC | FEXTRA | FNAME | FCOMMENT },
        fields: bytes("\x02\0abname\0comment\0\0\0"),
      }),
    ],
    [
      "a header longer than what is read at a time",
      gzipMember(content, {
        header: { 3: FNAME | FCOMMENT },
        fields: bytes(`${"n".repeat(3000)}\0${"c".repeat(3000)}\0`),
      }),
    ],
    [
      "two members",
      Buffer.concat([
        gzipMember(content.subarray(0, 100)),
        gzipMember(content.subarray(100)),
      ]),
    ],
    ["a wrong checksum", gzipMember(content, { crc: 1, size: 1 })],
    ["a file that is cut short", gzipMember(content).subarray(0, 7000)],
    [
      "a file that is damaged after that",
      gzipMember(content).fill(0xff, 8000, 9000),
    ],
  ])("returns the first bytes of %s", (_, file) => {
    expect(hex(gunzipStart(file, 5000))).toBe(start)
  })

  it("returns all the bytes when there are fewer than asked", () => {
    expect(hex(gunzipStart(gzipMember(TEXT), LIMIT))).toBe(hex(TEXT))
  })

  it.each([
    ["an empty file", new Uint8Array()],
    ["another kind of file", content],
    ["a header alone", gzipMember(TEXT).subarray(0, 10)],
  ])("returns nothing for %s", (_, file) => {
    expect(gunzipStart(file, LIMIT).byteLength).toBe(0)
  })

  it("stops at the bytes it was asked for, without more memory", () => {
    const file = bomb()
    const before = peakMemory()
    expect(gunzipStart(file, LIMIT).byteLength).toBe(LIMIT)
    expect(peakMemory() - before).toBeLessThan(100)
  })

  it("is fast when the name in the header never ends", {
    timeout: 1000,
  }, () => {
    const file = gzipMember(new Uint8Array(), {
      header: { 3: FNAME },
      fields: new Uint8Array(3 * 1024 * 1024).fill(0x61),
    })
    expect(gunzipStart(file, LIMIT).byteLength).toBe(0)
  })
})
