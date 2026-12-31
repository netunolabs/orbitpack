import { spawnSync } from "node:child_process"
import { gunzipSync } from "node:zlib"
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { decodePack } from "../../src/format/decode-pack.ts"
import { encodePack } from "../../src/format/pack.ts"
import { readPackFile } from "../../src/format/read-pack-file.ts"
import { accepted } from "../support/accepted.ts"
import { contents } from "../support/contents.ts"
import { gzipMember } from "../support/gzip-member.ts"
import { NAMES } from "../support/manifest-cases.ts"
import { bytes, packFiles } from "../support/pack.ts"
import { packOf } from "../support/tar.ts"

const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/
/** What a description does not have, and what YAML needs as an escape. */
const NOT_PLAIN =
  /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff\ufffe\uffff]/gu

const slugs = fc
  .stringMatching(/^[a-z0-9]{1,6}(?:-[a-z0-9]{1,6}){0,3}$/)
  .filter((slug) => !RESERVED.test(slug))

const prompts = fc
  .string({ unit: "binary" })
  .map((text) => text.replace(/[^\P{Cc}\t\r\n]/gu, "\n"))
  .map((text) => `${text}.`)
  .filter((text) => !text.startsWith("\ufeff"))

const descriptions = fc
  .string({ unit: "binary", minLength: 1, maxLength: 280 })
  .map((text) => `${text.replace(NOT_PLAIN, " ").slice(0, 279)}.`)

type Settings = {
  model?: string
  capabilities?: object
  limits?: { maxSteps: number }
}

const settings: fc.Arbitrary<Settings> = fc.record(
  {
    model: fc.stringMatching(/^[A-Za-z0-9@~][A-Za-z0-9._:/@~-]{0,20}$/),
    capabilities: fc.constantFrom(
      ...[{}, { files: "read" }, { shell: true }, { files: "write" }],
    ),
    limits: fc.record({ maxSteps: fc.integer({ min: 1, max: 10_000 }) }),
  },
  { requiredKeys: [] },
)

/** The fields of `settings`, with the words of agent.yaml. */
function agentYaml(name: string, asked: Settings): string {
  const { model, capabilities, limits } = asked
  return JSON.stringify({
    name,
    ...(model !== undefined && { default_model: model }),
    ...(capabilities && { capabilities }),
    ...(limits && { limits: { steps: limits.maxSteps, turn_ms: 1 } }),
  })
}

const packs = fc
  .record({
    format: fc.constantFrom(1, 2, 3),
    name: slugs,
    description: descriptions,
    agents: fc.dictionary(slugs, prompts, { minKeys: 1, maxKeys: 5 }),
    settings,
    job: fc.constantFrom(...NAMES.map(([, job]) => job)),
  })
  .map(({ format, name, description, agents, settings, job }) => {
    const version = "1.0.0"
    const list = Object.keys(agents).map((slug) =>
      format === 2 ? { slug, ...settings } : slug,
    )
    const manifest = { format, name, version, description, agents: list }
    const files = new Map([["pack.yaml", bytes(JSON.stringify(manifest))]])
    for (const [slug, prompt] of Object.entries(agents)) {
      files.set(`agents/${slug}/prompt.md`, bytes(prompt))
      if (format !== 3) continue
      const yaml = agentYaml(job, settings)
      files.set(`agents/${slug}/agent.yaml`, bytes(yaml))
    }
    return files
  })

/** decodePack() returns Buffers, and readPackFile() plain arrays: only the bytes are the same. */
function hexOf(files: Iterable<[string, Uint8Array]>) {
  return [...files].map(([path, content]) => [
    path,
    Buffer.from(content).toString("hex"),
  ])
}

type Edit = { at: number; removed: number; inserted: Uint8Array }

/** One byte changed, inserted or removed. `at` wraps around, because the size is not known here. */
const edits = fc.record<Edit>({
  at: fc.nat(),
  removed: fc.nat({ max: 1 }),
  inserted: fc.uint8Array({ maxLength: 1 }),
})

function edited(original: Uint8Array, { at, removed, inserted }: Edit) {
  const offset = at % (original.byteLength + 1)
  return Buffer.concat([
    original.subarray(0, offset),
    inserted,
    original.subarray(offset + removed),
  ])
}

describe("encodePack and decodePack", () => {
  it("give back the files of any valid pack", () => {
    fc.assert(
      fc.property(packs, (files) => {
        const pack = accepted(decodePack(accepted(encodePack(files))))
        expect(contents(pack.files)).toEqual(contents(files))
        const agents = pack.agents.map(
          ({ slug, prompt }) =>
            [`agents/${slug}/prompt.md`, bytes(prompt)] as const,
        )
        const each = pack.manifest.format === 3 ? 2 : 1
        expect(agents).toHaveLength((files.size - 1) / each)
        expect(contents(files)).toMatchObject(contents(new Map(agents)))
      }),
    )
  })

  it("write the same bytes for the files in any order", () => {
    const shuffled = packs.chain((files) =>
      fc.tuple(
        fc.constant(files),
        fc.shuffledSubarray([...files], { minLength: files.size }),
      ),
    )
    fc.assert(
      fc.property(shuffled, ([files, entries]) => {
        const file = accepted(encodePack(files))
        const other = accepted(encodePack(new Map(entries)))
        expect(Buffer.from(other).equals(file)).toBe(true)
      }),
    )
  })
})

describe("decodePack", () => {
  it("gives a reason, and never throws, for any bytes", () => {
    const hostile = fc
      .uint8Array({ maxLength: 2000 })
      .chain((content) =>
        fc.constantFrom(
          content,
          gzipMember(content),
          gzipMember(content, { deflated: content }),
        ),
      )
    fc.assert(
      fc.property(hostile, (file) => {
        const result = decodePack(file)
        expect(!result.ok && result.problems.length).toBeGreaterThan(0)
      }),
      { numRuns: 500 },
    )
  })

  it("gives a reason, and never throws, for any wrong entry", () => {
    const entry = fc.record({
      path: fc.oneof(
        fc.string({ unit: "binary-ascii", maxLength: 100 }),
        fc.constantFrom("pack.yaml", "agents/ads/prompt.md", "agents/../x"),
      ),
      content: fc.uint8Array({ maxLength: 600 }),
    })
    const valid = [...packFiles()].map(([path, content]) => ({ path, content }))
    fc.assert(
      fc.property(fc.array(entry, { minLength: 1 }), (wrong) => {
        const result = decodePack(packOf([...valid, ...wrong]))
        expect(!result.ok && result.problems.length).toBeGreaterThan(0)
      }),
      { numRuns: 500 },
    )
  })

  it("never finds other files in a pack with one byte changed", () => {
    fc.assert(
      fc.property(packs, edits, (files, edit) => {
        const file = accepted(encodePack(files))
        const result = decodePack(edited(file, edit))
        if (!result.ok) return
        expect(contents(result.value.files)).toEqual(contents(files))
        expect(result.value.manifest).toEqual(
          accepted(decodePack(file)).manifest,
        )
      }),
      { numRuns: 1000 },
    )
  })

  it("accepts an archive only when it is the one that encodePack() writes", () => {
    fc.assert(
      fc.property(packs, edits, (files, edit) => {
        const original = gunzipSync(accepted(encodePack(files)))
        const tar = edited(original, edit)
        const result = decodePack(gzipMember(tar))
        if (!result.ok) return
        const only = gunzipSync(accepted(encodePack(result.value.files)))
        expect(only.equals(tar)).toBe(true)
      }),
      { numRuns: 1000 },
    )
  })
})

describe("readPackFile", () => {
  it("decides as decodePack() does, for a pack with one byte changed", async () => {
    await fc.assert(
      fc.asyncProperty(packs, edits, async (files, edit) => {
        const file = accepted(encodePack(files))
        for (const one of [file, edited(file, edit)]) {
          const read = await readPackFile(one)
          const decoded = decodePack(one)
          expect(read.ok).toBe(decoded.ok)
          if (read.ok && decoded.ok) {
            expect(read.value.agents).toEqual(decoded.value.agents)
            expect(read.value.manifest).toEqual(decoded.value.manifest)
            expect(hexOf(read.value.files)).toEqual(hexOf(decoded.value.files))
          }
        }
      }),
      { numRuns: 500 },
    )
  })

  it("refuses a file over the limit and a format that it does not know", async () => {
    const large = new Uint8Array(10 * 1024 * 1024 + 1)
    expect(await readPackFile(large)).toEqual(decodePack(large))
    const manifest = bytes("format: 99\nother: rules\n")
    const newer = packOf([{ path: "pack.yaml", content: manifest }])
    const read = await readPackFile(newer)
    expect(read.ok).toBe(false)
    expect(read).toEqual(decodePack(newer))
  })
})

describe.skipIf(spawnSync("tar", ["--version"]).status !== 0)(
  "the tar command of the system",
  () => {
    it("reads what encodePack() writes", () => {
      fc.assert(
        fc.property(packs, (files) => {
          const input = accepted(encodePack(files))
          const sorted = accepted(decodePack(input)).files
          const list = spawnSync("tar", ["-tzf", "-"], { input })
          expect(list.stdout.toString().split("\n")).toEqual([
            ...sorted.keys(),
            "",
          ])
          const extracted = spawnSync("tar", ["-xOzf", "-"], { input })
          const all = Buffer.concat([...sorted.values()])
          expect(extracted.stdout.equals(all)).toBe(true)
          const errors = Buffer.concat([list.stderr, extracted.stderr])
          expect(errors.toString()).toBe("")
        }),
        { numRuns: 10 },
      )
    })
  },
)
