import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { readManifest } from "../../src/format/manifest.ts"
import {
  manifestReasons,
  manifestText,
  NOT_DESCRIPTIONS,
  WINDOWS_DEVICES,
} from "../support/manifest-cases.ts"
import { bytes, MANIFEST, MANIFEST_2 } from "../support/pack.ts"

const NOT_FORMAT_1 = "pack.yaml:1 format must be 1, without quotes"
const NOT_FORMAT_2 = "pack.yaml:1 format must be 2, without quotes"
const NOT_A_FORMAT = "pack.yaml:1 format must be 1, 2 or 3, without quotes"
const UNKNOWN_FORMAT =
  "is not supported by this version of orbitpack, which reads formats 1, 2 and 3"
const NOT_A_SLUG =
  'is not a slug: use lowercase letters, digits and single hyphens, such as "social-media"'
const NOT_A_VERSION = 'is not a full SemVer version, such as "1.0.0"'

describe("readManifest", () => {
  it("returns the fields, and the line of each agent", () => {
    const text = manifestText({
      description: "Agents for content.",
      agents: "\n  - social-media\n\n  - ads",
    })
    expect(readManifest(bytes(text))).toEqual({
      manifest: {
        format: 1,
        name: "marketing",
        version: "1.0.0",
        description: "Agents for content.",
        agents: ["social-media", "ads"],
      },
      agents: new Map([
        ["social-media", { line: 5, settings: {} }],
        ["ads", { line: 7, settings: {} }],
      ]),
      problems: [],
      unknownFormat: false,
      format: 1,
    })
  })

  it("leaves out the description that the manifest does not have", () => {
    const { manifest } = readManifest(bytes(manifestText()))
    expect(manifest).toStrictEqual({
      format: 1,
      name: "marketing",
      version: "1.0.0",
      agents: ["ads"],
    })
  })

  it("reads the fields in any order", () => {
    const lines = manifestText().trimEnd().split("\n")
    const text = [...lines.slice(3), ...lines.slice(0, 3)].join("\n")
    expect(manifestReasons(text)).toEqual([])
  })

  it.each(['"no"', "'on'", '"2024-01-15"', '"123"', "'true'", "nope"])(
    "reads %s as text, without converting it",
    (yaml) => {
      const text = manifestText({ name: yaml, agents: `[${yaml}]` })
      const slug = yaml.replace(/["']/g, "")
      expect(readManifest(bytes(text)).manifest).toMatchObject({
        name: slug,
        agents: [slug],
      })
    },
  )

  it("does not normalize the description", () => {
    const description = "\u00E9 e\u0301  \u{1F600}"
    const { manifest } = readManifest(bytes(manifestText({ description })))
    expect(manifest?.description).toBe(description)
  })

  it.each(["format", "name", "version", "agents"])("requires %s", (field) => {
    const text = manifestText({ agents: "[ads]" })
    const without = text.replace(new RegExp(`${field}: .*\n`), "")
    expect(manifestReasons(without)).toEqual([`pack.yaml ${field} is missing`])
  })

  it("reports everything that is wrong at once", () => {
    const text = `format: "1"
name: Marketing
version: 1.0
description: >
  Agents for content.
agents:
  - ads
  - 123
  - ads
  - con
  -
author: someone
`
    expect(manifestReasons(text)).toEqual([
      NOT_FORMAT_1,
      'pack.yaml:12 "author" is not a field of format 1',
      `pack.yaml:2 name "Marketing" ${NOT_A_SLUG}`,
      "pack.yaml:3 version must be text, and YAML reads 1.0 as a number: write 1.0.0",
      'pack.yaml:4 description has a line break: keep it on one line (in YAML, use ">-" instead of ">" or "|")',
      'pack.yaml:8 agent must be text, and YAML reads 123 as a number: write "123", with quotes',
      'pack.yaml:9 agent "ads" is in the list more than once',
      'pack.yaml:10 agent "con" is a name that Windows reserves',
      "pack.yaml:11 agent is empty",
    ])
  })

  it("accepts 64 KiB and refuses one byte more", () => {
    const start = `${manifestText()}# \u00E9`
    const padding = "x".repeat(64 * 1024 - bytes(start).byteLength)
    expect(manifestReasons(start + padding)).toEqual([])
    expect(manifestReasons(`${start}${padding}x`)).toEqual([
      "pack.yaml is larger than 64 KiB",
    ])
  })
})

describe("format", () => {
  it.each([
    ["1", 1],
    ["1 # the version of the format", 1],
    [" 1 ", 1],
    ["2", 2],
    ["2 # the version of the format", 2],
  ])("accepts the digits 1 and 2: %j", (format, read) => {
    const { manifest } = readManifest(bytes(manifestText({ format })))
    expect(manifest?.format).toBe(read)
  })

  it.each([
    ...['"1"', "'1'", "1.0", "1e0", "0x1", "0o1", "01", "+1", "true"],
    "|-\n  1",
  ])("refuses another way to write 1: %j", (format) => {
    expect(manifestReasons(manifestText({ format }))).toEqual([NOT_FORMAT_1])
  })

  it.each(['"2"', "'2'", "2.0", "0x2", "02", "+2"])(
    "refuses another way to write 2, and still applies the rules of format 2: %j",
    (format) => {
      const text = manifestText({ format, agents: "[{ slug: ads }]" })
      expect(manifestReasons(text)).toEqual([NOT_FORMAT_2])
    },
  )

  it.each([
    ...["-1", "1_0", "1.5", '"4"', "null", "~", "", "one", "[1]"],
    "{ version: 1 }",
  ])("names every format when it is none of them: %j", (format) => {
    expect(manifestReasons(manifestText({ format }))).toEqual([NOT_A_FORMAT])
  })

  it.each(["4", "0", "10", "99999999999999999999"])(
    "refuses format %s, which it does not know",
    (format) => {
      const content = bytes(manifestText({ format }))
      expect(readManifest(content).unknownFormat).toBe(true)
      expect(manifestReasons(content)).toEqual([
        `pack.yaml:1 format ${format} ${UNKNOWN_FORMAT}`,
      ])
    },
  )

  it.each([
    ["every field is wrong", "format: 4\nname: 1\nversion: v1\nagents: 4\n", 1],
    ["there are new fields", "workflows: [brief]\nformat: 4\n", 2],
    ["the others are missing", "format: 4\n", 1],
    ["a field is repeated", "format: 4\nname: a\nname: b\n", 1],
    ["format is repeated", "format: 4\nformat: 1\n", 1],
    ["there are anchors, aliases and tags", "format: !!int &a 4\nb: *a\n", 1],
    ["there is a directive", "%YAML 1.1\n---\nformat: 4\n", 3],
    ["the field is in quotes", '{ "format": 4, name: 1 }', 1],
  ])("gives an unknown format as the only reason when %s", (_, text, line) => {
    expect(manifestReasons(text)).toEqual([
      `pack.yaml:${line} format 4 ${UNKNOWN_FORMAT}`,
    ])
  })
})

describe("name, version and description", () => {
  it.each([
    ["name", "123", 2, '123 as a number: write "123", with quotes'],
    ["name", "1e3", 2, '1e3 as a number: write "1e3", with quotes'],
    ["name", "true", 2, 'true as a boolean: write "true", with quotes'],
    ["version", "1", 3, "1 as a number: write 1.0.0"],
    ["version", "1.0", 3, "1.0 as a number: write 1.0.0"],
    ["version", "2.10", 3, "2.10 as a number: write 2.10.0"],
    ["version", "2026.01", 3, "2026.01 as a number: write 2026.1.0"],
    ["version", "007", 3, "007 as a number: write 7.0.0"],
    ["description", "2026", 6, '2026 as a number: write "2026", with quotes'],
    ["description", ".inf", 6, '.inf as a number: write ".inf", with quotes'],
  ])("says what to write in %s instead of %s", (field, yaml, line, hint) => {
    expect(manifestReasons(manifestText({ [field]: yaml }))).toEqual([
      `pack.yaml:${line} ${field} must be text, and YAML reads ${hint}`,
    ])
  })

  it.each([
    ["name", "", "2 name is empty"],
    ["name", "[a]", "2 name must be text"],
    ["name", "Ads", `2 name "Ads" ${NOT_A_SLUG}`],
    ["name", "1.5", `2 name "1.5" ${NOT_A_SLUG}`],
    ["version", "1e3", `3 version "1e3" ${NOT_A_VERSION}`],
    ["version", "0x10", `3 version "0x10" ${NOT_A_VERSION}`],
    ["version", "false", `3 version "false" ${NOT_A_VERSION}`],
    ["name", "nul", '2 name "nul" is a name that Windows reserves'],
    ["version", "null", "3 version is empty"],
    ["version", "{ major: 1 }", "3 version must be text"],
    ["version", "v1.0.0", `3 version "v1.0.0" ${NOT_A_VERSION}`],
    ["version", "2024-01-15", `3 version "2024-01-15" ${NOT_A_VERSION}`],
    ["version", "|\n  1.0.0", `3 version "1.0.0\\u{000A}" ${NOT_A_VERSION}`],
    ["description", "", "6 description is empty"],
    ["description", "\n  - a", "6 description must be text"],
  ])("refuses in %s: %j", (field, yaml, reason) => {
    expect(manifestReasons(manifestText({ [field]: yaml }))).toEqual([
      `pack.yaml:${reason}`,
    ])
  })

  it.each(NOT_DESCRIPTIONS)(
    "checks the description after the YAML escapes: %s",
    (_, description, reason) => {
      const yaml = JSON.stringify(description).replace(
        /[\u007F-\u2FFF]/g,
        (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
      )
      expect(manifestReasons(manifestText({ description: yaml }))).toEqual([
        `pack.yaml:6 description ${reason}`,
      ])
    },
  )
})

describe("agents", () => {
  it.each([
    ["text", "ads", "pack.yaml:4 agents must be a list of slugs"],
    ["a mapping", "\n  ads: 1", "pack.yaml:4 agents must be a list of slugs"],
    ["nothing", "", "pack.yaml:4 agents must be a list of slugs"],
    ["an empty list", "[]", "pack.yaml:4 agents must have at least one agent"],
    ["a list in the list", "\n  - - ads", "pack.yaml:5 agent must be text"],
    ["a mapping in the list", "\n  - a: b", "pack.yaml:5 agent must be text"],
    ["an empty item", "\n  - ads\n  -", "pack.yaml:6 agent is empty"],
    [
      "a repeated agent",
      "\n  - ads\n  - 'ads'",
      'pack.yaml:6 agent "ads" is in the list more than once',
    ],
    ["an empty text", '\n  - ""', `pack.yaml:5 agent "" ${NOT_A_SLUG}`],
    [
      "a number with a dot",
      "\n  - 1.5",
      `pack.yaml:5 agent "1.5" ${NOT_A_SLUG}`,
    ],
    [
      "a tilde, which is null",
      "\n  - ads\n  - ~",
      "pack.yaml:6 agent is empty",
    ],
  ])("refuses %s", (_, agents, reason) => {
    expect(manifestReasons(manifestText({ agents }))).toEqual([reason])
  })

  it("returns the agents of the list when something else is wrong, also the numbers", () => {
    const text = manifestText({ name: "X", agents: "[ads, 1, Bad, social]" })
    const { manifest, agents } = readManifest(bytes(text))
    expect(manifest).toBeUndefined()
    expect([...(agents?.keys() ?? [])]).toEqual(["ads", "1", "social"])
  })

  it("returns no list when it is not a list", () => {
    const text = manifestText({ agents: "ads" })
    expect(readManifest(bytes(text)).agents).toBeUndefined()
  })

  it("keeps the order of any list of slugs", () => {
    const slug = fc
      .stringMatching(/^[a-z0-9]{1,8}(-[a-z0-9]{1,8}){0,2}$/)
      .filter((value) => !WINDOWS_DEVICES.includes(value))
    const list = fc.uniqueArray(slug, { minLength: 1, maxLength: 20 })
    fc.assert(
      fc.property(list, (agents) => {
        const text = manifestText({ agents: JSON.stringify(agents) })
        expect(readManifest(bytes(text)).manifest?.agents).toEqual(agents)
      }),
    )
  })
})

describe("readManifest, for any content", () => {
  function expectAnswer(content: Uint8Array): void {
    const { manifest, problems } = readManifest(content)
    expect(manifest === undefined).toBe(problems.length > 0)
  }

  const fragment = fc.oneof(
    fc.constantFrom(..."\n\r\t -?:,[]{}#&*!|>'\"%@`\\~\u00E9"),
    fc.constantFrom("\n  - ", ": ", "&a ", "*a", "!!str ", "<<: *a\n", "# "),
    fc.constantFrom("---\n", "...\n", "%YAML 1.1\n", "\\uD800", "\\x", ">-\n "),
    fc.constantFrom(
      "format: 1\n",
      "format: 2\n",
      "name: a\n",
      "agents:",
      "1.0",
    ),
    fc.constantFrom("slug: a\n", "capabilities:", "limits:", "shell: true\n"),
  )

  it("answers any bytes", () => {
    fc.assert(fc.property(fc.uint8Array({ maxLength: 300 }), expectAnswer))
  })

  it("answers any text that looks like YAML", () => {
    const text = fc.array(fragment, { maxLength: 40 })
    fc.assert(
      fc.property(text, (parts) => expectAnswer(bytes(parts.join("")))),
      { numRuns: 2000 },
    )
  })

  it.each([
    ["format 1", MANIFEST],
    ["format 2", MANIFEST_2],
  ])(
    "answers a valid manifest of %s with something put in the middle",
    (_, manifest) => {
      const place = fc.nat({ max: manifest.length })
      fc.assert(
        fc.property(place, place, fragment, (start, end, part) => {
          expectAnswer(
            bytes(manifest.slice(0, start) + part + manifest.slice(end)),
          )
        }),
        { numRuns: 2000 },
      )
    },
  )
})
