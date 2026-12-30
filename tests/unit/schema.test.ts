import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { parse } from "yaml"
import { readAgentFile } from "../../src/format/agent-file.ts"
import { DESCRIPTION_3, NAME } from "../../src/format/fields.ts"
import { FORMATS, type Format } from "../../src/format/limits.ts"
import {
  BLANK_TEXTS,
  DESCRIPTIONS,
  LONE_SURROGATES,
  MODELS,
  manifestReasons,
  manifestText,
  NAMES,
  NOT_DESCRIPTIONS,
  NOT_MODELS,
  NOT_NAMES,
  NOT_SEMVER,
  NOT_SLUGS,
  SEMVER_VALID,
  SLUGS,
  WINDOWS_DEVICES,
} from "../support/manifest-cases.ts"
import { bytes } from "../support/pack.ts"
import { reasons } from "../support/problems.ts"
import {
  acceptedBy,
  agentFileAcceptedBy,
  MATCHES,
  MATCHES_AGENT_FILE,
} from "../support/schemas.ts"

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

const LONE_SURROGATE = /\p{Cs}/u

/** Characters over U+FFFF that do not show: the pattern of format 3 takes one alone for text. */
const HIDDEN_OVER_FFFF =
  /[\u{13430}-\u{13442}\u{16FE4}\u{1BCA0}-\u{1BCA3}\u{1D159}\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}\p{Noncharacter_Code_Point}]/gu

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

  it.each([
    ...FORMATS.filter((other) => other !== format),
    4,
    0,
    String(format),
    format + 0.5,
    null,
  ])("refuse the format %j", (other) => {
    expect(acceptedBy(format, { ...VALID, format: other })).toEqual([])
  })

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
        description: near(
          fc
            .string({ unit: "binary", maxLength: 300 })
            .map((text) => text.replace(HIDDEN_OVER_FFFF, "a")),
        ),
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

describe("a blank description", () => {
  it.each(BLANK_TEXTS)("is refused only in format 3: %s", (_, description) => {
    const by = (format: Format) =>
      acceptedBy(format, { format, ...VALID, description })
    expect(by(1)).toEqual(["schema", "reader"])
    expect(by(2)).toEqual(["schema", "reader"])
    expect(by(3)).toEqual([])
  })

  it("is the same for both on every character up to U+FFFF", () => {
    const differ: string[] = []
    for (let code = 0; code <= 0xffff; code++) {
      const description = String.fromCharCode(code)
      if (LONE_SURROGATE.test(description)) continue
      const reader = DESCRIPTION_3.check(description) === undefined
      const value = { format: 3, ...VALID, description }
      if (MATCHES[3](value) !== reader) differ.push(description)
    }
    expect(differ).toEqual([])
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

  it.each(VALID_SETTINGS.slice(1))(
    "is invalid in formats 1 and 3, with %s",
    (_, value) => {
      expect(acceptedBy(1, { format: 1, ...(value as object) })).toEqual([])
      expect(acceptedBy(3, { format: 3, ...(value as object) })).toEqual([])
    },
  )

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

/** The smallest agent.yaml. */
const AGENT_FILE = { name: "Copywriter" }

function inAgentFile(cases: readonly Case[]): Case[] {
  return cases.map(([what, fields]) => [
    what,
    { ...AGENT_FILE, ...(fields as object) },
  ])
}

const VALID_AGENT_FILES = inAgentFile([
  ["only a name", {}],
  ...MODELS.map(([what, model]) => [what, { default_model: model }] as const),
  ["no capability", { capabilities: {} }],
  ["files to read", { capabilities: { files: "read", shell: false } }],
  ["files and a shell", { capabilities: { files: "write", shell: true } }],
  ["no limit", { limits: {} }],
  ["the lowest limits", { limits: { steps: 1, turn_ms: 1, command_ms: 1 } }],
  [
    "the highest limits",
    { limits: { steps: 10_000, turn_ms: 86_400_000, command_ms: 86_400_000 } },
  ],
  ...NAMES.map(([what, name]) => [`the name with ${what}`, { name }] as const),
])

/** Where a hidden character is, and the ones over U+FFFF: a pattern for every tool sees neither. */
const ONLY_THE_READER_REFUSES: readonly string[] = [
  "a sentence in tag characters",
  "a zero width space inside",
  "ZWNJ in Latin",
  "ZWJ in Latin",
  "ZWNJ twice",
  "ZWNJ after a space",
  "ZWJ after the last emoji",
  "ZWJ between an emoji and a letter",
  "a selector after a letter",
  "two selectors",
  "a selector after a digit alone",
  "a Han variant after a letter",
  "two Han variants",
  "a Mongolian selector in Latin",
  "the flag of Scotland",
]

const INVALID_AGENT_FILES = inAgentFile([
  ["no name", { name: undefined }],
  ["a number as the name", { name: 1 }],
  ...[
    ...NOT_NAMES.filter(([what]) => !ONLY_THE_READER_REFUSES.includes(what)),
    ...NOT_DESCRIPTIONS.slice(3),
  ].map(([what, name]) => [`the name with ${what}`, { name }] as const),
  ["an unknown field", { email: "someone@example.com" }],
  ["the model of format 2", { model: "example/large-1" }],
  ["a field in camelCase", { defaultModel: "example/large-1" }],
  ...NOT_MODELS.map(
    ([what, model]) => [what, { default_model: model }] as const,
  ),
  ["capabilities as a list", { capabilities: ["shell"] }],
  ["an unknown capability", { capabilities: { network: true } }],
  [
    "a shell with files to read",
    { capabilities: { files: "read", shell: true } },
  ],
  ["limits as a number", { limits: 40 }],
  ["a limit of format 2", { limits: { maxSteps: 40 } }],
  ["a limit in camelCase", { limits: { turnMs: 40 } }],
  ...["steps", "turn_ms", "command_ms"].flatMap((limit) =>
    [0, -1, 1.5, "40", null, 86_400_001].map(
      (value) => [`${limit} ${value}`, { limits: { [limit]: value } }] as const,
    ),
  ),
  ["10001 steps", { limits: { steps: 10_001 } }],
])

describe("agent-3.schema.json and the reader of agent.yaml", () => {
  it.each(VALID_AGENT_FILES)("accept %s", (_, value) => {
    expect(agentFileAcceptedBy(value)).toEqual(["schema", "reader"])
  })

  it.each(INVALID_AGENT_FILES)("refuse %s", (_, value) => {
    expect(agentFileAcceptedBy(value)).toEqual([])
  })

  it.each([
    ["a list", [AGENT_FILE]],
    ["null", null],
    ["text", "Copywriter"],
  ])("refuse %s as the file", (_, value) => {
    expect(agentFileAcceptedBy(value)).toEqual([])
  })

  it("agree on any agent.yaml, valid or almost", () => {
    const near = (...values: readonly unknown[]) =>
      fc.oneof(
        { weight: 9, arbitrary: fc.constantFrom(...values) },
        fc.jsonValue({ maxDepth: 1 }),
      )
    const optional = { requiredKeys: [] }
    const file = fc.record(
      {
        name: near(
          ...["Copywriter", "Ad writer", "a".repeat(80), "a".repeat(81), ""],
          ...["a\nb", " ", "a\u3164", "\u{1F469}\u200D\u{1F4BB}"],
        ),
        default_model: near("example/large-1", "a:b", "a b", "", "12:30"),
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
              steps: near(1, 40, 10_000, 10_001, 0),
              turn_ms: near(1, 600_000, 86_400_000, 86_400_001),
              command_ms: near(1, 60_000, 86_400_000, 86_400_001),
            },
            optional,
          ),
          near({}),
        ),
      },
      { requiredKeys: ["name"] },
    )
    let valid = 0
    fc.assert(
      fc.property(file, (value) => {
        const accepted = agentFileAcceptedBy(value)
        expect(accepted).not.toHaveLength(1)
        valid += accepted.length / 2
      }),
      { numRuns: 3000 },
    )
    expect(valid).toBeGreaterThan(300)
  })

  it.each(NOT_NAMES.filter(([what]) => ONLY_THE_READER_REFUSES.includes(what)))(
    "do not agree on the name with %s",
    (_, name) => {
      expect(agentFileAcceptedBy({ name })).toEqual(["schema"])
    },
  )

  it("agree on every character up to U+FFFF as a name, alone or after a letter", () => {
    const inSomePlace =
      /[\u180B-\u180F]|[\u200B-\u200D]|[\uFE00-\uFE02]|\uFE0E|\uFE0F/
    const differ: string[] = []
    for (let code = 0; code <= 0xffff; code++) {
      const char = String.fromCharCode(code)
      if (LONE_SURROGATE.test(char)) continue
      for (const name of inSomePlace.test(char) ? [char] : [char, `a${char}`]) {
        const reader = NAME.check(name) === undefined
        if (MATCHES_AGENT_FILE({ name }) !== reader) differ.push(name)
      }
    }
    expect(differ).toEqual([])
  })

  it.each([
    [
      "a repeated field",
      "name: a\nname: b\n",
      "2 name is in agent.yaml more than once",
    ],
    ["an anchor", "name: &a Copywriter\n", "1 has a YAML anchor, &a"],
    [
      "how a limit is written",
      "name: a\nlimits: { steps: 40.0 }\n",
      "2 steps must be a whole number from 1 to 10000, with only digits and no quotes",
    ],
    [
      "a plain word that YAML 1.1 reads as a boolean",
      "name: yes\n",
      '1 name is not text for every YAML reader: write "yes", with quotes',
    ],
  ])("does not see %s", (_, yaml, reason) => {
    const value: unknown = parse(yaml, { uniqueKeys: false })
    expect(MATCHES_AGENT_FILE(value)).toBe(true)
    const file = readAgentFile("agent.yaml", bytes(yaml))
    expect(reasons(file)).toEqual([`agent.yaml:${reason}`])
  })
})
