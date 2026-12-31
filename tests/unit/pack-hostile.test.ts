import { describe, expect, it } from "vitest"
import { decodePack } from "../../src/format/decode-pack.ts"
import { encodePack } from "../../src/format/pack.ts"
import { bomb, gzipMember } from "../support/gzip-member.ts"
import { bytes, packFiles } from "../support/pack.ts"
import { reasons } from "../support/problems.ts"
import { type Entry, packOf, tarOf } from "../support/tar.ts"

const REBUILD =
  "has a tar archive that is not encoded as the format requires: build it again from its folder"
const ENDS_EARLY = "has a tar archive that ends too early"
const NO_PLACE = "is not part of the pack format"
const NO_SLUG =
  'is not a slug: use lowercase letters, digits and single hyphens, such as "social-media"'

function entriesOf(files: ReadonlyMap<string, Uint8Array>): Entry[] {
  return [...files].map(([path, content]) => ({ path, content }))
}

const VALID = entriesOf(packFiles())
const VALID_TAR = tarOf(VALID)

function withHeader(header: Entry["header"] = {}): Entry[] {
  return VALID.map((entry, index) =>
    index === 0 ? { ...entry, header } : entry,
  )
}

/** The valid archive with one byte changed, and the checksum of the first header made right again. */
function withByte(offset: number, change: number): Uint8Array {
  const tar = Uint8Array.from(VALID_TAR)
  tar[offset] = (tar[offset] ?? 0) ^ change
  if (offset >= 148 && offset < 156) return tar
  tar.fill(0x20, 148, 156)
  const sum = tar.subarray(0, 512).reduce((total, byte) => total + byte, 0)
  tar.set(bytes(`${sum.toString(8).padStart(6, "0")}\0 `), 148)
  return tar
}

describe("a file that has no place in a pack", () => {
  const table: [string, string][] = [
    "README.md",
    "Pack.yaml",
    "/pack.yaml",
    "./pack.yaml",
    "../pack.yaml",
    "pack.yaml/",
    ".DS_Store",
    "._pack.yaml",
    "agents",
    "agents/.DS_Store",
    "agents/prompt.md",
    "agents//prompt.md",
    "agents/../x",
    "agents/ads/.DS_Store",
    "agents/ads/Prompt.md",
    "agents/ads/notes.md",
    "agents/ads/./prompt.md",
    "agents/ads/../../../x",
    "Agents/ads/prompt.md",
    "/agents/ads/prompt.md",
    "agents\\ads\\prompt.md",
    "C:\\pack.yaml",
  ].map((path) => [path, `${path} ${NO_PLACE}`])
  const long = "a".repeat(65)
  table.push(
    ["agents/../prompt.md", `agents/.. agent ".." ${NO_SLUG}`],
    ["agents/.git/prompt.md", `agents/.git agent ".git" ${NO_SLUG}`],
    ["agents/Ads/prompt.md", `agents/Ads agent "Ads" ${NO_SLUG}`],
    ["agents/a\\b/prompt.md", `agents/a\\b agent "a\\b" ${NO_SLUG}`],
    [
      "agents/\x1b[2J/prompt.md",
      `agents/\x1b[2J agent "\\u{001B}[2J" ${NO_SLUG}`,
    ],
    [
      "agents/con/prompt.md",
      'agents/con agent "con" is a name that Windows reserves',
    ],
    [
      `agents/${long}/prompt.md`,
      `agents/${long} agent "${long}" has more than 64 characters`,
    ],
  )

  it.each(table)(
    "is refused by the writer and by the reader: %j",
    (path, reason) => {
      const files = packFiles({ [path]: "x" })
      expect(reasons(encodePack(files))).toEqual([reason])
      expect(reasons(decodePack(packOf(entriesOf(files))))).toEqual([reason])
    },
  )

  it("gives a reason for the first of them, without overflowing the stack", () => {
    const paths = Array.from({ length: 200_000 }, (_, index) => `x${index}`)
    const files = packFiles(Object.fromEntries(paths.map((path) => [path, ""])))
    const found = reasons(encodePack(files))
    expect(found).toHaveLength(1001)
    expect(found[1]).toBe("x0 is not part of the pack format")
  })

  it("has its name in the message as a person wrote it", () => {
    const path = Buffer.from("agents/caf\u00e9/prompt.md").toString("latin1")
    const file = packOf([...VALID, { path, content: bytes("x") }])
    expect(reasons(decodePack(file))).toEqual([
      `agents/caf\u00e9 agent "caf\u00e9" ${NO_SLUG}`,
    ])
  })
})

describe("decodePack, with a tar archive that is not the only encoding", () => {
  it("accepts the same entries when nothing is changed", () => {
    expect(reasons(decodePack(packOf(VALID)))).toEqual([])
  })

  it.each<[string, Entry["header"]]>([
    ["text after the NUL of the name", { 0: "pack.yaml\0../evil" }],
    ["another mode", { 100: "0000755\0" }],
    ["a mode that ends with a space", { 100: "000644 \0" }],
    ["a user", { 108: "0000765\0" }],
    ["a group", { 116: "0000024\0" }],
    ["a size that ends with a space", { 124: "00000000071 " }],
    ["a size in base-256", { 124: "\x80\0\0\0\0\0\0\0\0\0\0\x39" }],
    ["a time", { 136: "14371573000\0" }],
    ["a wrong checksum", { 148: "000000\0 " }],
    ["a checksum that ends in another way", { 148: "0011005\0" }],
    ["a link name", { 157: "/etc/passwd" }],
    ["the magic of GNU", { 257: "ustar  \0" }],
    ["no magic", { 257: "\0".repeat(8) }],
    ["another version", { 263: "01" }],
    ["a user name", { 265: "root" }],
    ["a group name", { 297: "wheel" }],
    ["a device number", { 329: "0000001\0" }],
    ["no device numbers", { 329: "\0".repeat(16) }],
    ["a path prefix", { 345: "evil" }],
    ["bytes at the end of the header", { 500: "x" }],
  ])("refuses a header with %s", (_, header) => {
    expect(reasons(decodePack(packOf(withHeader(header))))).toEqual([REBUILD])
  })

  it("refuses a change to any byte of a header", () => {
    for (let offset = 0; offset < 512; offset++) {
      for (const change of [0x01, 0x80]) {
        const result = decodePack(gzipMember(withByte(offset, change)))
        expect(result.ok, `byte ${offset}`).toBe(false)
      }
    }
  })

  it.each<[string, Uint8Array, string]>([
    ["no entries", tarOf([]), "pack.yaml is missing"],
    ["no bytes", new Uint8Array(), ENDS_EARLY],
    ["no blocks of zeros at the end", tarOf(VALID, 0), ENDS_EARLY],
    ["one block of zeros at the end", tarOf(VALID, 1), REBUILD],
    ["three blocks of zeros at the end", tarOf(VALID, 3), REBUILD],
    ["the padding of other tools", tarOf(VALID, 16), REBUILD],
    ["a byte after the end", Buffer.concat([VALID_TAR, bytes("x")]), REBUILD],
    ["a byte in the last block", withByte(VALID_TAR.length - 1, 1), REBUILD],
    ["a byte in the padding of the content", withByte(1023, 1), REBUILD],
    [
      "an entry after a block of zeros",
      Buffer.concat([tarOf(VALID, 1), tarOf([{ path: "evil" }])]),
      REBUILD,
    ],
    ["the manifest after the agents", tarOf(VALID.toReversed()), REBUILD],
    [
      "a manifest twice",
      tarOf([...VALID, ...VALID.slice(0, 1)]),
      'has "pack.yaml" more than once',
    ],
    [
      "an entry for a folder",
      tarOf([
        ...VALID.slice(0, 1),
        { path: "agents/", header: { 156: "5" } },
        ...VALID.slice(1),
      ]),
      'has a tar entry that is not a regular file, "agents/": build it again from its folder',
    ],
    [
      "a pax header that renames the next file",
      tarOf([
        { path: "x", content: bytes("12 path=abc\n"), header: { 156: "x" } },
        ...VALID,
      ]),
      'has a tar entry that is not a regular file, "x": build it again from its folder',
    ],
    [
      "a declared size of 8 GiB",
      tarOf(withHeader({ 124: "77777777777\0" })),
      ENDS_EARLY,
    ],
  ])("refuses an archive with %s", (_, tar, reason) => {
    expect(reasons(decodePack(gzipMember(tar)))).toEqual([reason])
  })

  it("refuses the order of the slugs, which is not the order of the paths", () => {
    const files = packFiles({
      "pack.yaml": "format: 1\nname: x\nversion: 1.0.0\nagents: [a, a-b]\n",
      "agents/ads/prompt.md": undefined,
      "agents/a/prompt.md": "a",
      "agents/a-b/prompt.md": "a-b",
    })
    expect(encodePack(files).ok).toBe(true)
    expect(reasons(decodePack(packOf(entriesOf(files))))).toEqual([REBUILD])
  })

  it("refuses an archive that is cut short anywhere", () => {
    for (let end = 0; end < VALID_TAR.byteLength; end++) {
      const result = decodePack(gzipMember(VALID_TAR.subarray(0, end)))
      expect(result.ok, `${end} bytes`).toBe(false)
    }
  })

  it("stops at the limit in an archive full of wrong entries", () => {
    const wrong = Array.from({ length: 20_000 }, (_, index) => ({
      path: `agents/A${index}/prompt.md`,
    }))
    const result = decodePack(packOf([...VALID, ...wrong]))
    expect(reasons(result)).toHaveLength(1001)
  })
})

describe("decodePack, with a gzip file that is not one plain member", () => {
  const file = gzipMember(VALID_TAR)

  it.each<[string, Uint8Array, string]>([
    [
      "no bytes",
      new Uint8Array(),
      "is not a .pack file: give a .pack file, or the folder that has pack.yaml",
    ],
    [
      "an archive that is not compressed",
      VALID_TAR,
      "is not a .pack file: give a .pack file, or the folder that has pack.yaml",
    ],
    [
      "a file name in the header",
      gzipMember(VALID_TAR, { header: { 3: 8 }, fields: bytes("a.tar\0") }),
      "has optional fields in the gzip header",
    ],
    [
      "the archive in two members",
      Buffer.concat([
        gzipMember(VALID_TAR.subarray(0, 512)),
        gzipMember(VALID_TAR.subarray(512)),
      ]),
      "has data after the end of the gzip data",
    ],
    [
      "zeros at the end",
      Buffer.concat([file, new Uint8Array(64)]),
      "has data after the end of the gzip data",
    ],
    [
      "a wrong checksum",
      gzipMember(VALID_TAR, { crc: 0 }),
      "has damaged gzip data",
    ],
    ["its last byte missing", file.subarray(0, -1), "has damaged gzip data"],
    ["a bomb inside", bomb(), "is larger than 10 MiB when decompressed"],
  ])("refuses a file with %s", (_, hostile, reason) => {
    expect(reasons(decodePack(hostile))).toEqual([reason])
  })
})
