import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { parse } from "yaml"
import { FORMATS, type Format } from "../../src/format/limits.ts"
import {
  DESCRIPTIONS,
  LONE_SURROGATES,
  MODELS,
  manifestReasons,
  manifestText,
  NOT_DESCRIPTIONS,
  NOT_MODELS,
  NOT_SEMVER,
  NOT_SLUGS,
  SEMVER_VALID,
  SLUGS,
  WINDOWS_DEVICES,
} from "../support/manifest-cases.ts"
import { acceptedBy, MATCHES } from "../support/schemas.ts"

/** The smallest manifest. The format comes from the test. */
const VALID = { name: "marketing", version: "1.0.0", agents: ["ads"] }

type Case = readonly [what: string, value: unknown, ...unknown[]]

function inField(field: string, cases: readonly Case[]): Case[] {
  return cases.map(([what, value]) => [what, { ...VALID, [field]: value }])
}

/** Agents in a list that also has a slug alone. */
function inAgent(cases: readonly Case[]): Case[] {
  return cases.map(([what, fields]) => {
    const agent = { slug: "seo", ...(fields as object) }
    return [what, { ...VALID, agents: ["ads", agent] }]
  })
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
  ["an unknown field", { ...VALID, author: "someone" }],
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

const VALID_SETTINGS = inAgent([
  ["only a slug", {}],
  ...MODELS.map(([what, model]) => [what, { model }] as const),
  ["no capability", { capabilities: {} }],
  ["files to read", { capabilities: { files: "read" } }],
  [
    "files to read, no shell",
    { capabilities: { files: "read", shell: false } },
  ],
  ["files to write", { capabilities: { files: "write", shell: false } }],
  ["a shell", { capabilities: { shell: true } }],
  ["files and a shell", { capabilities: { files: "write", shell: true } }],
  ["no limit", { limits: {} }],
  ["the lowest limits", { limits: { maxSteps: 1, commandDeadlineMs: 1 } }],
  [
    "the highest limits",
    { limits: { maxSteps: 10_000, commandDeadlineMs: 86_400_000 } },
  ],
])

const INVALID_SETTINGS = inAgent([
  ["no slug", { slug: undefined }],
  ["a bad slug", { slug: "Ads" }],
  ["an unknown field", { prompt: "Hi" }],
  ...NOT_MODELS.map(([what, model]) => [what, { model }] as const),
  ["201 characters", { model: "a".repeat(201) }],
  ["a number as the model", { model: 4.1 }],
  ["capabilities as a list", { capabilities: ["shell"] }],
  ["null as the capabilities", { capabilities: null }],
  ["an unknown capability", { capabilities: { network: true } }],
  ["other files", { capabilities: { files: "all" } }],
  ["files as a boolean", { capabilities: { files: true } }],
  ["a shell in quotes", { capabilities: { shell: "true" } }],
  ["a shell as a number", { capabilities: { shell: 1 } }],
  [
    "a shell with files to read",
    { capabilities: { files: "read", shell: true } },
  ],
  ["limits as a number", { limits: 40 }],
  ["an unknown limit", { limits: { maxTokens: 40 } }],
  ...["maxSteps", "commandDeadlineMs"].flatMap((limit) =>
    [0, -1, 1.5, "40", null, 86_400_001].map(
      (value) => [`${limit} ${value}`, { limits: { [limit]: value } }] as const,
    ),
  ),
])

describe.each(FORMATS)("pack-%i.schema.json and readManifest", (format) => {
  it.each(VALID_CASES)("accept %j", (_, value) => {
    expect(acceptedBy(format, { format, ...(value as object) })).toEqual([
      "schema",
      "reader",
    ])
  })

  it.each(INVALID_CASES)("refuse %j", (_, value) => {
    expect(acceptedBy(format, { format, ...(value as object) })).toEqual([])
  })

  it.each([
    ["no fields", {}],
    ["a list", [{ format, ...VALID }]],
    ["null", null],
  ])("refuse %s as the manifest", (_, value) => {
    expect(acceptedBy(format, value)).toEqual([])
  })

  it.each([3 - format, 3, 0, String(format), format + 0.5, null])(
    "refuse the format %j",
    (other) => {
      expect(acceptedBy(format, { ...VALID, format: other })).toEqual([])
    },
  )

  it.each(["format", "name", "version", "agents"])("require %s", (field) => {
    const value = { format, ...VALID, [field]: undefined }
    expect(acceptedBy(format, value)).toEqual([])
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
        format: near(fc.constant(format)),
        name: near(slug),
        version: near(version),
        description: near(fc.string({ unit: "binary", maxLength: 300 })),
        agents: near(fc.array(slug, { maxLength: 3 })),
      },
      { requiredKeys: ["format", "name", "version"] },
    )
    fc.assert(
      fc.property(manifest, (value) => {
        expect(acceptedBy(format, value)).not.toHaveLength(1)
      }),
      { numRuns: 3000 },
    )
  })
})

describe("what an agent asks for, in pack-2.schema.json and readManifest", () => {
  it.each(VALID_SETTINGS)("is valid with %s", (_, value) => {
    const manifest = { format: 2, ...(value as object) }
    expect(acceptedBy(2, manifest)).toEqual(["schema", "reader"])
  })

  it.each(INVALID_SETTINGS)("is invalid with %s", (_, value) => {
    expect(acceptedBy(2, { format: 2, ...(value as object) })).toEqual([])
  })

  it.each(VALID_SETTINGS)("is invalid in format 1, with %s", (_, value) => {
    expect(acceptedBy(1, { format: 1, ...(value as object) })).toEqual([])
  })

  it("is the same for both, valid or almost", () => {
    const near = (...values: readonly unknown[]) =>
      fc.oneof(
        { weight: 9, arbitrary: fc.constantFrom(...values) },
        fc.jsonValue({ maxDepth: 1 }),
      )
    const optional = { requiredKeys: [] }
    const agent = fc.record(
      {
        slug: near("seo", "code-review", "500"),
        model: near("example/large-1", "a:b", "a b", "", "12:30"),
        capabilities: fc.oneof(
          fc.record(
            { files: near("read", "write"), shell: near(true, false) },
            optional,
          ),
          near({}),
        ),
        limits: fc.oneof(
          fc.record(
            {
              maxSteps: near(1, 40, 10_000, 10_001, 0),
              commandDeadlineMs: near(1, 60_000, 86_400_000, 86_400_001),
            },
            optional,
          ),
          near({}),
        ),
      },
      { requiredKeys: ["slug"] },
    )
    let valid = 0
    fc.assert(
      fc.property(agent, (value) => {
        const accepted = acceptedBy(2, { format: 2, ...VALID, agents: [value] })
        expect(accepted).not.toHaveLength(1)
        valid += accepted.length / 2
      }),
      { numRuns: 3000 },
    )
    expect(valid).toBeGreaterThan(300)
  })
})

describe.each(FORMATS)("what pack-%i.schema.json cannot say", (number) => {
  const format: Format = number
  const text = (changes: Readonly<Record<string, string>> = {}) =>
    manifestText({ format: String(format), ...changes })

  it.each(LONE_SURROGATES)(
    "accepts %s, because a pattern that refuses it refuses emoji in some tools",
    (_, description) => {
      const value = { format, ...VALID, description }
      expect(acceptedBy(format, value)).toEqual(["schema"])
    },
  )

  it.each([
    [
      "how the number is written: a dot",
      text({ format: `${format}.0` }),
      `1 format must be ${format}, without quotes`,
    ],
    [
      "how the number is written: 0x",
      text({ format: `0x${format}` }),
      `1 format must be ${format}, without quotes`,
    ],
    [
      "a repeated field",
      `name: ads\n${text()}`,
      "3 name is in the manifest more than once",
    ],
    ["an anchor", text({ name: "&a ads" }), "2 has a YAML anchor, &a"],
    [
      "a tag",
      text({ name: "!!str 123" }),
      "2 has a YAML tag, tag:yaml.org,2002:str",
    ],
    [
      "a byte order mark",
      `\uFEFF${text()}`,
      "1 starts with a byte order mark: save it as plain UTF-8",
    ],
  ])(
    "does not see %s, because it gets the value that YAML read",
    (_, manifest, reason) => {
      const value: unknown = parse(manifest, { uniqueKeys: false })
      expect(MATCHES[format](value)).toBe(true)
      expect(manifestReasons(manifest)).toEqual([`pack.yaml:${reason}`])
    },
  )

  it("does not see the size of the file", () => {
    const agents = Array.from({ length: 10_000 }, (_, index) => `a${index}`)
    expect(acceptedBy(format, { format, ...VALID, agents })).toEqual(["schema"])
  })
})

describe("what only pack-2.schema.json cannot say", () => {
  it.each([
    [
      "the same agent in two forms",
      "[ads, { slug: ads }]",
      '4 agent "ads" is in the list more than once',
    ],
    [
      "how a limit is written",
      "[{ slug: ads, limits: { maxSteps: 40.0 } }]",
      "4 maxSteps must be a whole number from 1 to 10000, with only digits and no quotes",
    ],
    [
      "how a boolean is written",
      "[{ slug: ads, capabilities: { shell: True } }]",
      "4 shell must be true or false, in lowercase and without quotes",
    ],
  ])("does not see %s", (_, agents, reason) => {
    const manifest = manifestText({ format: "2", agents })
    expect(MATCHES[2](parse(manifest))).toBe(true)
    expect(manifestReasons(manifest)).toEqual([`pack.yaml:${reason}`])
  })
})
