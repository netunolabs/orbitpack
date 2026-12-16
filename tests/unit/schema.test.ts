import { Ajv } from "ajv"
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { parse } from "yaml"
import schema from "../../schema/pack-1.schema.json" with { type: "json" }
import { readManifest } from "../../src/format/manifest.ts"
import {
  DESCRIPTIONS,
  LONE_SURROGATES,
  manifestReasons,
  manifestText,
  NOT_DESCRIPTIONS,
  NOT_SEMVER,
  NOT_SLUGS,
  SEMVER_VALID,
  SLUGS,
  WINDOWS_DEVICES,
} from "../support/manifest-cases.ts"
import { bytes, MANIFEST } from "../support/pack.ts"

const matchesSchema = new Ajv().compile(schema)

const VALID = {
  format: 1,
  name: "marketing",
  version: "1.0.0",
  agents: ["ads"],
}

/** Who accepts the value. The reader gets it as JSON, which is also YAML. */
function acceptedBy(value: unknown): string[] {
  const accepted = {
    schema: matchesSchema(value),
    reader: readManifest(bytes(JSON.stringify(value))).manifest !== undefined,
  }
  return Object.entries(accepted).flatMap(([who, yes]) => (yes ? [who] : []))
}

type Case = readonly [what: string, value: unknown, ...unknown[]]

function inField(field: string, cases: readonly Case[]): Case[] {
  return cases.map(([what, value]) => [what, { ...VALID, [field]: value }])
}

const VALID_CASES: readonly Case[] = [
  ["the smallest manifest", VALID],
  ["many agents", { ...VALID, agents: ["social-media", "ads", "123"] }],
  ["256 characters", { ...VALID, version: `1.0.0-${"a".repeat(250)}` }],
  ...inField("name", SLUGS),
  ...inField(
    "version",
    SEMVER_VALID.map((version) => [version, version]),
  ),
  ...inField("description", DESCRIPTIONS),
]

const INVALID_CASES: readonly Case[] = [
  ["no fields", {}],
  ["a list", [VALID]],
  ["null", null],
  ["an unknown field", { ...VALID, author: "someone" }],
  ["format 2", { ...VALID, format: 2 }],
  ["format 1 as text", { ...VALID, format: "1" }],
  ["format 1.5", { ...VALID, format: 1.5 }],
  ["a number as the name", { ...VALID, name: 123 }],
  ["a number as the version", { ...VALID, version: 1 }],
  ["null as the description", { ...VALID, description: null }],
  ["one agent outside a list", { ...VALID, agents: "ads" }],
  ["no agents", { ...VALID, agents: [] }],
  ["an agent twice", { ...VALID, agents: ["ads", "social", "ads"] }],
  ["a number as an agent", { ...VALID, agents: ["ads", 1] }],
  ["a slug of 65 characters", { ...VALID, agents: ["a".repeat(65)] }],
  ["257 characters", { ...VALID, version: `1.0.0-${"a".repeat(251)}` }],
  ...inField("name", NOT_SLUGS),
  ...inField(
    "agents",
    WINDOWS_DEVICES.map((device) => [device, [device]]),
  ),
  ...inField(
    "version",
    NOT_SEMVER.map((version) => [version, version]),
  ),
  ...inField("description", NOT_DESCRIPTIONS),
]

describe("pack-1.schema.json and readManifest", () => {
  it.each(VALID_CASES)("accept %j", (_, value) => {
    expect(acceptedBy(value)).toEqual(["schema", "reader"])
  })

  it.each(INVALID_CASES)("refuse %j", (_, value) => {
    expect(acceptedBy(value)).toEqual([])
  })

  it.each(["format", "name", "version", "agents"])("require %s", (field) => {
    expect(acceptedBy({ ...VALID, [field]: undefined })).toEqual([])
  })

  it("agree on any manifest, valid or almost", () => {
    const part = fc.string({ unit: fc.constantFrom(..."az09"), maxLength: 4 })
    const slug = fc.oneof(
      { weight: 4, arbitrary: fc.stringMatching(/^[a-z0-9]{1,9}$/) },
      fc.array(part, { maxLength: 3 }).map((parts) => parts.join("-")),
      fc.constantFrom(...WINDOWS_DEVICES),
      fc.string({ unit: "binary", maxLength: 3 }),
    )
    const identifiers = fc
      .array(fc.constantFrom("0", "01", "a", "-", "", "1a"), { maxLength: 3 })
      .map((parts) => parts.join("."))
    const version = fc
      .tuple(
        fc.constantFrom("1.0.0", "0.10.2", "01.0.0", "1.0", "v1.0.0"),
        fc.constantFrom("", "-", "+"),
        identifiers,
      )
      .map((parts) => parts.join(""))
    const anything = fc.jsonValue({ maxDepth: 1 })
    const near = <T>(value: fc.Arbitrary<T>): fc.Arbitrary<unknown> =>
      fc.oneof({ weight: 15, arbitrary: value }, anything)
    const manifest = fc.record(
      {
        format: near(fc.constant(1)),
        name: near(slug),
        version: near(version),
        description: near(fc.string({ unit: "binary", maxLength: 300 })),
        agents: near(fc.array(slug, { maxLength: 3 })),
      },
      { requiredKeys: ["format", "name", "version"] },
    )
    fc.assert(
      fc.property(manifest, (value) => {
        expect(acceptedBy(value)).not.toHaveLength(1)
      }),
      { numRuns: 3000 },
    )
  })
})

describe("what pack-1.schema.json cannot say", () => {
  it.each(LONE_SURROGATES)(
    "accepts %s, because a pattern that refuses it refuses emoji in some tools",
    (_, description) => {
      expect(acceptedBy({ ...VALID, description })).toEqual(["schema"])
    },
  )

  it.each([
    [
      "how the number is written: 1.0",
      manifestText({ format: "1.0" }),
      "1 format must be 1, without quotes",
    ],
    [
      "how the number is written: 0x1",
      manifestText({ format: "0x1" }),
      "1 format must be 1, without quotes",
    ],
    [
      "a repeated field",
      `name: ads\n${MANIFEST}`,
      "3 name is in the manifest more than once",
    ],
    ["an anchor", manifestText({ name: "&a ads" }), "2 has a YAML anchor, &a"],
    [
      "a tag",
      manifestText({ name: "!!str 123" }),
      "2 has a YAML tag, tag:yaml.org,2002:str",
    ],
    [
      "a byte order mark",
      `\uFEFF${MANIFEST}`,
      "1 starts with a byte order mark: save it as plain UTF-8",
    ],
  ])(
    "does not see %s, because it gets the value that YAML read",
    (_, text, reason) => {
      expect(matchesSchema(parse(text, { uniqueKeys: false }))).toBe(true)
      expect(manifestReasons(text)).toEqual([`pack.yaml:${reason}`])
    },
  )

  it("does not see the size of the file", () => {
    const agents = Array.from({ length: 10_000 }, (_, index) => `a${index}`)
    expect(acceptedBy({ ...VALID, agents })).toEqual(["schema"])
  })
})
