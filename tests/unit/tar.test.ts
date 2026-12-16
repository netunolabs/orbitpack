import { createHash } from "node:crypto"
import { describe, expect, it } from "vitest"
import {
  byArchiveOrder,
  isOnlyEncoding,
  readFirstFile,
  readTar,
  tarSize,
  writeTar,
} from "../../src/format/tar.ts"
import { accepted } from "../support/accepted.ts"
import { bytes, packFiles } from "../support/pack.ts"
import { reasons } from "../support/problems.ts"
import { type Entry, tarOf } from "../support/tar.ts"

const FIRST = "pack.yaml"
const ENDS_EARLY = "has a tar archive that ends too early"
const REBUILD =
  "has a tar archive that is not encoded as the format requires: build it again from its folder"

function zeros(count: number): string {
  return "\0".repeat(count)
}

function text(content: Uint8Array): string {
  return Buffer.from(content).toString("latin1")
}

describe("writeTar", () => {
  it("writes each header field as the table of the format says", () => {
    const expected: [string, string][] = [
      ["name", `pack.yaml${zeros(91)}`],
      ["mode", "0000644\0"],
      ["uid", "0000000\0"],
      ["gid", "0000000\0"],
      ["size", "00000000071\0"],
      ["mtime", "00000000000\0"],
      ["chksum", "011005\0 "],
      ["typeflag", "0"],
      ["linkname", zeros(100)],
      ["magic", "ustar\0"],
      ["version", "00"],
      ["uname", zeros(32)],
      ["gname", zeros(32)],
      ["devmajor", "0000000\0"],
      ["devminor", "0000000\0"],
      ["prefix", zeros(155)],
      ["end of the block", zeros(12)],
    ]
    const header = text(writeTar(packFiles(), FIRST).subarray(0, 512))
    let offset = 0
    const written = expected.map(([field, { length }]) => {
      offset += length
      return [field, header.slice(offset - length, offset)]
    })
    expect(written).toEqual(expected)
    expect(offset).toBe(512)
  })

  it.each([
    { size: 0, padded: 0 },
    { size: 1, padded: 512 },
    { size: 511, padded: 512 },
    { size: 512, padded: 512 },
    { size: 513, padded: 1024 },
  ])(
    "fills $size bytes of content with zeros up to $padded, and ends with two blocks of zeros",
    ({ size, padded }) => {
      const files = new Map([[FIRST, bytes("x".repeat(size))]])
      const tar = writeTar(files, FIRST)
      const rest = text(tar.subarray(512))
      expect(rest).toBe("x".repeat(size) + zeros(padded - size + 1024))
      expect(tarSize(files)).toBe(tar.byteLength)
    },
  )

  it("puts the manifest first and the other paths in byte order", () => {
    const order = [
      FIRST,
      "agents/a-b/prompt.md",
      "agents/a/prompt.md",
      "agents/a0/prompt.md",
      "agents/b/prompt.md",
    ]
    const files = new Map(order.toReversed().map((path) => [path, bytes(path)]))
    const tar = writeTar(files, FIRST)
    expect([...accepted(readTar(tar)).keys()]).toEqual(order)
  })

  it("writes the archive that another program wrote from the same rules", () => {
    const tar = writeTar(packFiles(), FIRST)
    expect(createHash("sha256").update(tar).digest("hex")).toBe(
      "c3951cf01302aba2130336dad5ec6f6f0e3ba3525e51f70cdc569f16a764aaed",
    )
  })
})

describe("byArchiveOrder", () => {
  it("puts upper case before lower case, and the given path before both", () => {
    const paths = ["b", "pack.yaml", "a", "B", "pack.yaml", "A"]
    expect(paths.sort(byArchiveOrder(FIRST))).toEqual([
      "pack.yaml",
      "pack.yaml",
      "A",
      "B",
      "a",
      "b",
    ])
  })
})

describe("readTar", () => {
  it("returns the files in the order of the archive, without the padding", () => {
    const entries = [0, 1, 512, 513].map((size) => ({
      path: `file-${size}`,
      content: bytes("x".repeat(size)),
    }))
    const files = [...accepted(readTar(tarOf(entries)))]
    expect(files.map(([path, content]) => [path, text(content)])).toEqual(
      entries.map(({ path, content }) => [path, text(content)]),
    )
  })

  it("stops at the first block of zeros", () => {
    const tar = Buffer.concat([
      tarOf([{ path: "a" }], 1),
      tarOf([{ path: "b" }]),
    ])
    expect([...accepted(readTar(tar)).keys()]).toEqual(["a"])
  })

  it.each([
    ["no bytes", new Uint8Array(), ENDS_EARLY],
    ["less than one block", new Uint8Array(511), ENDS_EARLY],
    ["no block of zeros at the end", tarOf([{ path: "a" }], 0), ENDS_EARLY],
    [
      "content that is cut short",
      tarOf([{ path: "a", content: bytes("abc") }], 0).subarray(0, 514),
      ENDS_EARLY,
    ],
    [
      "a declared size of 8 GiB",
      tarOf([{ path: "a", header: { 124: "77777777777\0" } }]),
      ENDS_EARLY,
    ],
    ["a block that is not a header", bytes("hello".repeat(200)), REBUILD],
    [
      "a size in base-256",
      tarOf([{ path: "a", header: { 124: `\x80${zeros(11)}` } }]),
      REBUILD,
    ],
    [
      "a path twice",
      tarOf([{ path: "a" }, { path: "b" }, { path: "a" }]),
      'has "a" more than once',
    ],
  ])("refuses %s", (_, tar, reason) => {
    expect(reasons(readTar(tar))).toEqual([reason])
  })

  it.each([
    ["an old regular file", "\0"],
    ["a hard link", "1"],
    ["a symbolic link", "2"],
    ["a character device", "3"],
    ["a block device", "4"],
    ["a folder", "5"],
    ["a FIFO", "6"],
    ["a contiguous file", "7"],
    ["a pax header", "x"],
    ["a global pax header", "g"],
    ["a GNU long name", "L"],
    ["a GNU long link", "K"],
    ["a GNU sparse file", "S"],
  ])("refuses %s", (_, type) => {
    const entry: Entry = {
      path: "agents/\x1b[2J",
      header: { 156: type, 157: "/etc/passwd" },
    }
    expect(reasons(readTar(tarOf([{ path: "a" }, entry])))).toEqual([
      'has a tar entry that is not a regular file, "agents/\\u{001B}[2J": build it again from its folder',
    ])
  })
})

describe("readFirstFile", () => {
  const entries = [
    { path: FIRST, content: bytes("format: 1\n") },
    { path: "a", content: bytes("a") },
  ]
  const tar = tarOf(entries)

  it("returns the file when the archive ends right after it", () => {
    for (const end of [512 + 10, 1024, 1500, tar.byteLength]) {
      const first = readFirstFile(tar.subarray(0, end), FIRST)
      expect(first && text(first)).toBe("format: 1\n")
    }
  })

  it.each([
    ["it is not the first", tarOf(entries.toReversed())],
    ["it is cut short", tar.subarray(0, 512 + 9)],
    ["its header is cut short", tar.subarray(0, 200)],
    ["the bytes are not an archive", bytes("pack.yaml")],
    ["there are no bytes", new Uint8Array()],
  ])("returns nothing when %s", (_, cut) => {
    expect(readFirstFile(cut, FIRST)).toBeUndefined()
  })
})

describe("isOnlyEncoding", () => {
  const files = packFiles()
  const tar = writeTar(files, FIRST)

  it("accepts the archive that writeTar() gives", () => {
    expect(isOnlyEncoding(tar, files, FIRST)).toBe(true)
  })

  it.each([
    ["is shorter", tar.subarray(0, -1)],
    ["is longer", Buffer.concat([tar, new Uint8Array(1)])],
    ["has another last byte", Buffer.concat([tar.subarray(0, -1), bytes("x")])],
  ])("refuses an archive that %s", (_, other) => {
    expect(isOnlyEncoding(other, files, FIRST)).toBe(false)
  })
})
