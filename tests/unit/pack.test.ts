import { createHash, randomBytes } from "node:crypto"
import { deflateRawSync, gunzipSync } from "node:zlib"
import { describe, expect, it } from "vitest"
import * as orbitpack from "../../src/index.ts"
import { decodePack, encodePack, type Files } from "../../src/index.ts"
import { accepted } from "../support/accepted.ts"
import { contents } from "../support/contents.ts"
import { gzipMember } from "../support/gzip-member.ts"
import { bytes, MANIFEST, MANIFEST_2, packFiles } from "../support/pack.ts"
import { reasons } from "../support/problems.ts"
import { type Entry, packOf, tarOf } from "../support/tar.ts"

const MAX_PACK = 10 * 1024 * 1024
const MAX_PROMPT = 256 * 1024
const FORMAT_3 =
  "pack.yaml:1 format 4 is not supported by this version of orbitpack, which reads formats 1, 2 and 3"

/** The files of a valid pack whose tar archive has exactly this size, which must be close to 10 MiB. */
function filesOfTarSize(size: number): Map<string, Uint8Array> {
  const slugs = Array.from({ length: 40 }, (_, index) => `a${index}`)
  const manifest = `format: 1\nname: large\nversion: 1.0.0\nagents: [${slugs.join()}]\n`
  const headers = 512 * (1 + slugs.length)
  const last = size - headers - 512 - 1024 - MAX_PROMPT * (slugs.length - 1)
  const files = new Map([["pack.yaml", bytes(manifest)]])
  for (const slug of slugs) {
    const prompt = "a".repeat(slug === "a39" ? last : MAX_PROMPT)
    files.set(`agents/${slug}/prompt.md`, bytes(prompt))
  }
  return files
}

/** Deflate blocks without compression. The ones after the content are empty, and only make the file larger. */
function storedBlocks(content: Uint8Array, count: number): Uint8Array {
  const blocks = Array.from({ length: count }, (_, index) => {
    const part = content.subarray(index * 65_535, (index + 1) * 65_535)
    const header = Buffer.alloc(5)
    header.writeUInt8(index === count - 1 ? 1 : 0)
    header.writeUInt16LE(part.byteLength, 1)
    header.writeUInt16LE(0xffff - part.byteLength, 3)
    return Buffer.concat([header, part])
  })
  return Buffer.concat(blocks)
}

describe("the package", () => {
  it("exports the seven functions and nothing else", () => {
    expect(Object.keys(orbitpack).sort()).toEqual([
      "decodePack",
      "encodePack",
      "openAgent",
      "openPack",
      "readAgent",
      "readPack",
      "readPackFile",
    ])
  })
})

describe("encodePack", () => {
  it("always writes the same bytes for the same files", () => {
    const file = accepted(encodePack(packFiles()))
    expect(createHash("sha256").update(file).digest("hex")).toBe(
      "98dc025c6cfbaf769fa4be81667e23e4b045895c43a6842883617f5847817531",
    )
  })

  it("does not depend on the order in which it gets the files", () => {
    const files = packFiles({
      "pack.yaml": MANIFEST.replace("  - ads\n", "  - ads\n  - a\n  - a-b\n"),
      "agents/a/prompt.md": "a",
      "agents/a-b/prompt.md": "a-b",
    })
    const file = accepted(encodePack(files))
    const reversed = accepted(encodePack(new Map([...files].toReversed())))
    expect(Buffer.from(reversed).equals(file)).toBe(true)
    expect([...accepted(decodePack(reversed)).files.keys()]).toEqual([
      "pack.yaml",
      "agents/a-b/prompt.md",
      "agents/a/prompt.md",
      "agents/ads/prompt.md",
    ])
  })

  it.each<[string, Files, string[]]>([
    ["no files", new Map(), ["pack.yaml is missing"]],
    [
      "no manifest",
      packFiles({ "pack.yaml": undefined }),
      ["pack.yaml is missing"],
    ],
    [
      "an agent in the list that has no prompt",
      packFiles({ "agents/ads/prompt.md": undefined }),
      ['pack.yaml:5 agent "ads" is in the list, but there is no agents/ads'],
    ],
    [
      "an agent that is not in the list",
      packFiles({ "agents/seo/prompt.md": "You check pages." }),
      ['agents/seo agent "seo" is not in the agents list of pack.yaml'],
    ],
    [
      "a prompt over 256 KiB",
      packFiles({ "agents/ads/prompt.md": new Uint8Array(MAX_PROMPT + 1) }),
      ["agents/ads/prompt.md is larger than 256 KiB"],
    ],
    [
      "an invalid manifest and an empty prompt",
      packFiles({
        "pack.yaml": MANIFEST.replace("1.0.0", "v1"),
        "agents/ads/prompt.md": "",
      }),
      [
        'pack.yaml:3 version "v1" is not a full SemVer version, such as "1.0.0"',
        "agents/ads/prompt.md is empty",
      ],
    ],
  ])("refuses %s", (_, files, expected) => {
    expect(reasons(encodePack(files))).toEqual(expected)
  })

  it("gives an unknown format as the only reason", () => {
    const files = packFiles({
      "pack.yaml": "format: 4\nname: Marketing\nworkflows: []\n",
      "agents/Seo/prompt.md": "",
      "workflows/launch.yaml": "steps: []\n",
    })
    expect(reasons(encodePack(files))).toEqual([FORMAT_3])
  })

  it("accepts an archive of exactly 10 MiB and refuses one byte of content more", () => {
    const files = filesOfTarSize(MAX_PACK)
    const file = accepted(encodePack(files))
    expect(gunzipSync(file).byteLength).toBe(MAX_PACK)
    expect(accepted(decodePack(file)).agents).toHaveLength(40)

    const last = files.get("agents/a39/prompt.md")?.byteLength ?? 0
    files.set("agents/a39/prompt.md", bytes("a".repeat(last + 1)))
    expect(reasons(encodePack(files))).toEqual(["is larger than 10 MiB"])
  })
})

describe("decodePack", () => {
  it("returns the files, the manifest and the agents that were encoded", () => {
    const prompt = "---\na: 1\n---\r\nA cafe\u0301\tis not na\u00efve"
    const files = packFiles({ "agents/ads/prompt.md": prompt })
    const pack = accepted(decodePack(accepted(encodePack(files))))
    expect(pack.manifest).toEqual({
      format: 1,
      name: "marketing",
      version: "1.0.0",
      agents: ["ads"],
    })
    expect(pack.agents).toEqual([{ slug: "ads", prompt }])
    expect(contents(pack.files)).toEqual(contents(files))
  })

  it("returns what the agents of format 2 ask for", () => {
    const files = packFiles({ "pack.yaml": MANIFEST_2 })
    const pack = accepted(decodePack(accepted(encodePack(files))))
    expect(pack.manifest.format).toBe(2)
    expect(pack.agents).toEqual([
      {
        slug: "ads",
        prompt: "You write ads.\n",
        defaultModel: "example/large-1",
        capabilities: { files: "write", shell: true },
        limits: { steps: 40, commandMs: 60_000 },
      },
    ])
  })

  it("reads a file that another tool compressed, at any level", () => {
    const file = accepted(encodePack(packFiles()))
    const header = { 4: 99, 8: 4, 9: 3 }
    const other = gzipMember(gunzipSync(file), { header })
    expect(Buffer.from(other).equals(file)).toBe(false)
    expect(contents(accepted(decodePack(other)).files)).toEqual(
      contents(packFiles()),
    )
  })

  it("accepts a file of exactly 10 MiB and refuses one byte more", () => {
    const tar = gunzipSync(
      accepted(encodePack(filesOfTarSize(MAX_PACK - 2048))),
    )
    const deflated = storedBlocks(tar, (2048 - 18) / 5)
    const file = gzipMember(tar, { deflated })
    expect(file.byteLength).toBe(MAX_PACK)
    expect(accepted(decodePack(file)).agents).toHaveLength(40)

    const larger = Buffer.concat([file, new Uint8Array(1)])
    expect(reasons(decodePack(larger))).toEqual(["is larger than 10 MiB"])
  })

  it("refuses an archive of one byte over 10 MiB", () => {
    const tar = gunzipSync(accepted(encodePack(filesOfTarSize(MAX_PACK))))
    const larger = Buffer.concat([tar, new Uint8Array(1)])
    expect(reasons(decodePack(gzipMember(larger)))).toEqual([
      "is larger than 10 MiB when decompressed",
    ])
  })
})

describe("decodePack, with a format that it does not know", () => {
  const manifest: Entry = {
    path: "pack.yaml",
    content: bytes("format: 4\nworkflows: [Launch]\n"),
  }
  const entries: Entry[] = [
    manifest,
    { path: "workflows/Launch.yaml", content: bytes("steps: []\n") },
  ]
  const of64KiB = bytes("format: 4\n".padEnd(64 * 1024, "#"))
  const tar = tarOf(entries)
  const file = gzipMember(tar)
  const large = tarOf([
    ...entries,
    { path: "media", content: randomBytes(11 * 1024 * 1024) },
  ])

  it.each<[string, Uint8Array]>([
    ["nothing else wrong", file],
    [
      "optional fields in the gzip header",
      gzipMember(tar, { header: { 3: 8 }, fields: bytes("a.tar\0") }),
    ],
    [
      "two gzip members",
      Buffer.concat([
        gzipMember(tar.subarray(0, 100)),
        gzipMember(tar.subarray(100)),
      ]),
    ],
    ["a wrong checksum", gzipMember(tar, { crc: 1, size: 1 })],
    ["bytes after the gzip data", Buffer.concat([file, bytes("more")])],
    ["the end of the file missing", file.subarray(0, -20)],
    [
      "the magic of GNU",
      packOf([{ ...manifest, header: { 257: "ustar  \0" } }]),
    ],
    [
      "no magic, as in the oldest archives",
      packOf([{ ...manifest, header: { 257: "\0".repeat(8) } }]),
    ],
    [
      "a size that ends with a space, as bsdtar writes it",
      packOf([{ ...manifest, header: { 124: "00000000036 " } }]),
    ],
    [
      "other kinds of entry after the manifest",
      packOf([
        ...entries,
        { path: "x", header: { 156: "x" } },
        { path: "workflows/", header: { 156: "5" } },
      ]),
    ],
    ["no end in the archive", gzipMember(tarOf(entries, 0))],
    [
      "an archive over 10 MiB",
      gzipMember(
        tarOf([
          ...entries,
          { path: "zeros", content: new Uint8Array(11 * 1024 * 1024) },
        ]),
      ),
    ],
    [
      "a file over 10 MiB",
      gzipMember(large, { deflated: deflateRawSync(large, { level: 1 }) }),
    ],
    [
      "a manifest of exactly 64 KiB and a wrong checksum",
      gzipMember(tarOf([{ path: "pack.yaml", content: of64KiB }]), { crc: 1 }),
    ],
  ])("gives it as the only reason, with %s", (_, hostile) => {
    expect(reasons(decodePack(hostile))).toEqual([FORMAT_3])
  })

  it("reads the format only from the manifest", () => {
    const other = { path: "a.yaml", content: bytes("format: 4\n") }
    const format1 = { path: "pack.yaml", content: bytes(MANIFEST) }
    expect(reasons(decodePack(packOf([other, format1])))).toEqual([
      'pack.yaml:5 agent "ads" is in the list, but there is no agents/ads',
      "a.yaml is not part of the pack format",
    ])
  })

  it("applies the rules of format 1 to a manifest over 64 KiB", () => {
    const content = Buffer.concat([of64KiB, bytes("#")])
    const result = decodePack(packOf([{ path: "pack.yaml", content }]))
    expect(reasons(result)).toEqual(["pack.yaml is larger than 64 KiB"])
  })
})
