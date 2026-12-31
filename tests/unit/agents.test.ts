import { describe, expect, it } from "vitest"
import { readManifest } from "../../src/format/manifest.ts"
import type { AgentSettings } from "../../src/format/settings.ts"
import {
  MODELS,
  manifestReasons,
  manifestText,
  NOT_MODELS,
} from "../support/manifest-cases.ts"
import { bytes, MANIFEST_2 } from "../support/pack.ts"

const BOOLEAN = "shell must be true or false, in lowercase and without quotes"
const BRACKET =
  "has a closing bracket that is not indented: put spaces before it"
const COLON = (value: string) =>
  `has a colon in text between braces, and not every YAML reader accepts it: write "${value}", with quotes`

function steps(max: number): string {
  return `must be a whole number from 1 to ${max}, with only digits and no quotes`
}

/** A manifest of format 2 with one agent, whose fields after the slug start on line 6. */
function agentText(...lines: readonly string[]): string {
  const fields = lines.map((line) => `\n    ${line}`).join("")
  return manifestText({ format: "2", agents: `\n  - slug: ads${fields}` })
}

function reasonsOf(...lines: readonly string[]): string[] {
  return manifestReasons(agentText(...lines))
}

function settingsOf(...lines: readonly string[]): AgentSettings | undefined {
  const { agents, problems } = readManifest(bytes(agentText(...lines)))
  expect(problems).toEqual([])
  return agents?.get("ads")?.settings
}

describe("the agents of format 2", () => {
  it("are slugs, or fields with a slug", () => {
    const agents = `
  - social-media
  - slug: ads
    model: example/large-1
    capabilities:
      files: write
      shell: true
    limits:
      maxSteps: 40
      commandDeadlineMs: 60000
  - slug: seo`
    const text = manifestText({ format: "2", agents })
    expect(readManifest(bytes(text))).toStrictEqual({
      manifest: {
        format: 2,
        name: "marketing",
        version: "1.0.0",
        agents: ["social-media", "ads", "seo"],
      },
      agents: new Map([
        ["social-media", { line: 5, settings: {} }],
        [
          "ads",
          {
            line: 6,
            settings: {
              defaultModel: "example/large-1",
              capabilities: { files: "write", shell: true },
              limits: { steps: 40, commandMs: 60_000 },
            },
          },
        ],
        ["seo", { line: 14, settings: {} }],
      ]),
      problems: [],
      unknownFormat: false,
      format: 2,
    })
  })

  it("can be the list of format 1, with nothing else to change", () => {
    const list = manifestText({ agents: "\n  - ads\n  - seo" })
    const { manifest } = readManifest(
      bytes(list.replace("format: 1", "format: 2")),
    )
    expect(manifest?.agents).toEqual(["ads", "seo"])
  })

  it("stay out of format 1", () => {
    expect(
      manifestReasons(MANIFEST_2.replace("format: 2", "format: 1")),
    ).toEqual(["pack.yaml:5 agent must be text"])
  })

  it.each([
    ["JSON", '[{"slug":"ads","capabilities":{"shell":true}}]'],
    ["braces", "[{ slug: ads, capabilities: { shell: true } }]"],
    [
      "one pair of a list",
      '\n  - capabilities: { "shell": true }\n    slug: ads',
    ],
    [
      "a list without indentation",
      "\n- slug: ads\n  capabilities: { shell: true }",
    ],
    [
      "a hyphen on its own line",
      "\n  -\n    slug: ads\n    capabilities:\n      shell: true",
    ],
    [
      "comments",
      "\n  - slug: ads # the writer\n    # it runs scripts\n    capabilities:\n      shell: true # on",
    ],
  ])("can be written in %s", (_, agents) => {
    const text = manifestText({ format: "2", agents })
    const reading = readManifest(bytes(text))
    expect(reading.problems).toEqual([])
    expect(reading.agents?.get("ads")?.settings).toEqual({
      capabilities: { shell: true },
    })
  })

  it.each([
    ["text", "ads", "4 agents must be a list of agents, such as `- slug: ads`"],
    [
      "a mapping by slug",
      "\n  ads:\n    model: a",
      "4 agents must be a list of agents, such as `- slug: ads`",
    ],
    ["an empty list", "[]", "4 agents must have at least one agent"],
    ["a list in the list", "\n  - - ads", "5 agent must be text"],
    ["an empty item", "\n  - ads\n  -", "6 agent is empty"],
    ["an agent without a slug", "\n  - ads\n  - model: a", "6 slug is missing"],
    ["an agent without fields", "[ads, {}]", "4 slug is missing"],
    ["an empty slug", "\n  - slug:\n    model: a", "5 agent is empty"],
    [
      "a number as the slug",
      "\n  - model: a\n    slug: 500",
      '6 agent must be text, and YAML reads 500 as a number: write "500", with quotes',
    ],
    [
      "a slug that YAML 1.1 converts",
      "\n  - slug: no",
      '5 agent is not text for every YAML reader: write "no", with quotes',
    ],
    [
      "an agent in both forms",
      "\n  - ads\n  - model: a\n    slug: ads",
      '7 agent "ads" is in the list more than once',
    ],
  ])("refuse %s", (_, agents, reason) => {
    expect(manifestReasons(manifestText({ format: "2", agents }))).toEqual([
      `pack.yaml:${reason}`,
    ])
  })

  it("keep their place in the list when something else in them is wrong", () => {
    const agents =
      "\n  - slug: ads\n    color: red\n  - slug: 500\n  - slug: Bad\n  - model: a"
    const reading = readManifest(bytes(manifestText({ format: "2", agents })))
    expect(reading.manifest).toBeUndefined()
    expect([...(reading.agents?.keys() ?? [])]).toEqual(["ads", "500"])
  })

  it.each([
    ["color: red", '6 "color" is not a field of an agent in format 2'],
    ["prompt: Hi", '6 "prompt" is not a field of an agent in format 2'],
    ["shell: true", '6 "shell" is not a field of an agent in format 2'],
    ["model: a\n    model: b", "7 model is in the agent more than once"],
    [
      "capabilities: { network: true }",
      '6 "network" is not a field of capabilities in format 2',
    ],
    [
      "capabilities:\n      shell: true\n      shell: false",
      "8 shell is in capabilities more than once",
    ],
    [
      "limits:\n      maxTokens: 5",
      '7 "maxTokens" is not a field of limits in format 2',
    ],
    [
      "limits: { maxSteps: 1, maxSteps: 2 }",
      "6 maxSteps is in limits more than once",
    ],
  ])("have no other fields, and none twice: %j", (field, reason) => {
    expect(reasonsOf(field)).toEqual([`pack.yaml:${reason}`])
  })

  it("lets two agents have the same fields", () => {
    const agents = "\n  - slug: ads\n    model: a\n  - slug: seo\n    model: a"
    expect(manifestReasons(manifestText({ format: "2", agents }))).toEqual([])
  })

  it("reports everything that is wrong at once", () => {
    const agents = `
  - slug: ads
    model: Large One
    capabilities:
      files: all
      shell: yes
      network: true
    limits:
      maxSteps: 0
      commandDeadlineMs: "60000"
  - model: a`
    const text = `${manifestText({ format: "2", agents })}author: someone\n`
    expect(manifestReasons(text).sort()).toEqual(
      [
        'pack.yaml:6 model "Large One" is not a model id, such as "example/large-1": use letters, digits and . _ : / @ ~ - and start with a letter, a digit, @ or ~',
        'pack.yaml:8 files must be read or write, not "all"',
        `pack.yaml:9 ${BOOLEAN}`,
        'pack.yaml:10 "network" is not a field of capabilities in format 2',
        `pack.yaml:12 maxSteps ${steps(10_000)}`,
        `pack.yaml:13 commandDeadlineMs ${steps(86_400_000)}`,
        "pack.yaml:14 slug is missing",
        'pack.yaml:15 "author" is not a field of format 2',
      ].sort(),
    )
  })
})

describe("model", () => {
  it.each(MODELS)("accepts %s in quotes", (_, model) => {
    expect(settingsOf(`model: "${model}"`)).toEqual({ defaultModel: model })
  })

  it.each([
    "example/large-1",
    "example/large:latest",
    "a@b",
    "4.1-mini",
    "~example/large",
  ])("does not need quotes: %s", (model) => {
    expect(settingsOf(`model: ${model}`)).toEqual({ defaultModel: model })
  })

  it("needs quotes when it starts with an at sign", () => {
    expect(reasonsOf("model: @example/large-1")).toEqual([
      "pack.yaml:6 has a value that starts with a special character: put the whole value in quotes",
    ])
  })

  it.each(NOT_MODELS)("refuses %s", (_, value) => {
    expect(reasonsOf(`model: ${JSON.stringify(value)}`)).toHaveLength(1)
  })

  it.each([
    [
      "4.1",
      'must be text, and YAML reads 4.1 as a number: write "4.1", with quotes',
    ],
    [
      "true",
      'must be text, and YAML reads true as a boolean: write "true", with quotes',
    ],
    ["12:30", 'is not text for every YAML reader: write "12:30", with quotes'],
    ["", "is empty"],
    ["[a]", "must be text"],
  ])("needs text: %s", (model, reason) => {
    expect(reasonsOf(`model: ${model}`)).toEqual([
      `pack.yaml:6 model ${reason}`,
    ])
  })
})

describe("capabilities", () => {
  it.each([
    ["{}", {}],
    ["{ files: read }", { files: "read" }],
    ["{ files: 'write' }", { files: "write" }],
    ["{ shell: true }", { shell: true }],
    ["{ shell: false }", { shell: false }],
    ["{ files: read, shell: false }", { files: "read", shell: false }],
    ["{ files: write, shell: true }", { files: "write", shell: true }],
  ])("reads %s as it is, with no default", (yaml, capabilities) => {
    expect(settingsOf(`capabilities: ${yaml}`)).toStrictEqual({ capabilities })
  })

  it("refuses files that are only read, with a shell", () => {
    expect(
      reasonsOf("capabilities:", "  shell: true", "  files: read"),
    ).toEqual([
      "pack.yaml:8 files is read and shell is true, but a shell also writes: change files to write, or remove shell",
    ])
  })

  it.each(["", "[]", "[files, shell]", "read", "true"])(
    "is a list of fields, and not %j",
    (yaml) => {
      expect(reasonsOf(`capabilities: ${yaml}`)).toEqual([
        "pack.yaml:6 capabilities must be a list of fields, such as `files: read`",
      ])
    },
  )

  it.each([
    ...["yes", "no", "on", "off", "y", "n", "True", "TRUE", "False"],
    ...['"true"', "'false'", "1", "0", "", "~", "[true]", "|-\n        true"],
  ])("has a shell that is true or false, and not %j", (shell) => {
    expect(reasonsOf("capabilities:", `  shell: ${shell}`)).toEqual([
      `pack.yaml:7 ${BOOLEAN}`,
    ])
  })

  it.each([
    ["Read", 'must be read or write, not "Read"'],
    ["true", 'must be read or write, not "true"'],
    ["", "is empty"],
    ["[read, write]", "must be text"],
  ])("has files that are read or write, and not %j", (files, reason) => {
    expect(reasonsOf("capabilities:", `  files: ${files}`)).toEqual([
      `pack.yaml:7 files ${reason}`,
    ])
  })
})

describe("limits", () => {
  it.each([
    ["{}", {}],
    ["{ maxSteps: 1 }", { steps: 1 }],
    ["{ maxSteps: 10000 }", { steps: 10_000 }],
    ["{ commandDeadlineMs: 1 }", { commandMs: 1 }],
    ["{ commandDeadlineMs: 86400000 }", { commandMs: 86_400_000 }],
  ])("reads %s", (yaml, limits) => {
    expect(settingsOf(`limits: ${yaml}`)).toStrictEqual({ limits })
  })

  it.each(["", "[]", "40"])("is a list of fields, and not %j", (yaml) => {
    expect(reasonsOf(`limits: ${yaml}`)).toEqual([
      "pack.yaml:6 limits must be a list of fields, such as `maxSteps: 40`",
    ])
  })

  it.each([
    ...["0", "-1", "+1", "01", "1.0", "1e3", "0x10", "0o17", "1_000", "1:30"],
    ...['"40"', "'40'", ".inf", ".nan", "", "~", "many", "true", "[40]"],
    ...["99999999999999999999", "9".repeat(400), "|-\n        40"],
  ])("has numbers written only with digits, and not %j", (value) => {
    expect(
      reasonsOf(
        "limits:",
        `  maxSteps: ${value}`,
        `  commandDeadlineMs: ${value}`,
      ),
    ).toEqual([
      `pack.yaml:7 maxSteps ${steps(10_000)}`,
      `pack.yaml:${value.includes("\n") ? 9 : 8} commandDeadlineMs ${steps(86_400_000)}`,
    ])
  })

  it.each([
    ["maxSteps: 10001", `maxSteps ${steps(10_000)}`],
    ["commandDeadlineMs: 86400001", `commandDeadlineMs ${steps(86_400_000)}`],
  ])("has a ceiling: %s", (field, reason) => {
    expect(reasonsOf(`limits: { ${field} }`)).toEqual([`pack.yaml:6 ${reason}`])
  })
})

describe("the YAML that readers do not agree on, inside an agent", () => {
  it.each([
    ["an agent in braces", "\n  - { slug: ads\n  }", 6],
    ["an agent in braces, without indentation", "\n- { slug: ads\n}", 6],
    [
      "capabilities",
      "\n  - slug: ads\n    capabilities: { shell: true\n    }",
      7,
    ],
    ["limits", "\n  - limits: {\n      maxSteps: 1\n    }\n    slug: ads", 7],
  ])("refuses a closing brace that is not indented: %s", (_, agents, line) => {
    expect(manifestReasons(manifestText({ format: "2", agents }))).toEqual([
      `pack.yaml:${line} ${BRACKET}`,
    ])
  })

  it.each([
    "\n  - { slug: ads\n   }",
    "\n  - slug: ads\n    capabilities: { shell: true\n     }",
    "[{ slug: ads,\n capabilities: {\n shell: true\n }}]",
  ])("accepts a closing brace that is indented: %j", (agents) => {
    expect(manifestReasons(manifestText({ format: "2", agents }))).toEqual([])
  })

  it.each([
    [
      "a list right after the colon",
      "[{ slug: ads, capabilities:{ shell: true } }]",
      "4 has no space after the colon",
    ],
    [
      "a field name without its colon",
      "\n  - slug: ads\n    ? model\n    : a",
      "6 has a field name without its colon beside it",
    ],
    [
      "a field name in more than one line",
      '[{ slug: ads, "mod\\\n  el": a }]',
      "4 has a field name in more than one line",
    ],
    ["an anchor", "\n  - &a slug: ads", "5 has a YAML anchor, &a"],
    [
      "a tag",
      "\n  - slug: ads\n    limits: { maxSteps: !!int 4 }",
      "6 has a YAML tag, tag:yaml.org,2002:int",
    ],
  ])("refuses %s", (_, agents, reason) => {
    expect(manifestReasons(manifestText({ format: "2", agents }))).toEqual([
      `pack.yaml:${reason}`,
    ])
  })

  it("refuses an alias for the capabilities of another agent", () => {
    const agents =
      "\n  - slug: ads\n    capabilities: &a { shell: true }\n  - slug: seo\n    capabilities: *a"
    const text = manifestText({ format: "2", agents })
    expect(manifestReasons(text)).toEqual(
      expect.arrayContaining([
        "pack.yaml:6 has a YAML anchor, &a",
        "pack.yaml:8 has a YAML alias, *a",
      ]),
    )
  })

  it("needs quotes around text with a colon, between braces", () => {
    const agents = (model: string) => `[{ slug: ads, model: ${model} }]`
    const plain = manifestText({ format: "2", agents: agents("example/a:b") })
    expect(manifestReasons(plain)).toEqual([
      `pack.yaml:4 ${COLON("example/a:b")}`,
    ])
    const quoted = manifestText({
      format: "2",
      agents: agents("'example/a:b'"),
    })
    expect(manifestReasons(quoted)).toEqual([])
  })

  it("needs them in the description too, and not in format 1", () => {
    const text = (format: number) =>
      `{ format: ${format}, name: a, version: 1.0.0, agents: [ads],\n description: a:b }`
    expect(manifestReasons(text(2))).toEqual([`pack.yaml:2 ${COLON("a:b")}`])
    expect(manifestReasons(text(1))).toEqual([])
  })

  it("needs them around text with a question mark too", () => {
    const text = (format: number) =>
      `{ format: ${format}, name: a, version: 1.0.0, agents: [ads],\n description: Who reads it? }`
    expect(manifestReasons(text(2))).toEqual([
      'pack.yaml:2 has a question mark in text between braces, and not every YAML reader accepts it: write "Who reads it?", with quotes',
    ])
    expect(manifestReasons(text(1))).toEqual([])
    expect(
      manifestReasons(manifestText({ format: "2", description: "Why?" })),
    ).toEqual([])
  })

  it("accepts a comment at the start of a line, between braces", () => {
    const limits = (comment: string) =>
      `\n  - slug: ads\n    limits: {\n      maxSteps: 3${comment}\n     }`
    const text = (comment: string) =>
      manifestText({ format: "2", agents: limits(comment) })
    expect(manifestReasons(text("\n# commandDeadlineMs: 4"))).toEqual([])
    expect(manifestReasons(text("# commandDeadlineMs: 4"))).not.toEqual([])
  })
})

describe("the rules that format 2 keeps", () => {
  it.each([
    { name: "Ads" },
    { name: "123" },
    { version: "1.0" },
    { description: ">\n  Agents." },
    { agents: "[ads, ads]" },
    { agents: "[123, no, Bad]" },
    { agents: "[\n  ads\n]" },
    { name: "&a ads", description: "*a" },
    { description: "12:30" },
    { description: '"\\uD83D\\uDE00"' },
    { author: "someone" },
  ])("gives the same reasons as format 1 for %j", (changes) => {
    const reasons = (format: string) =>
      manifestReasons(manifestText({ ...changes, format })).map((reason) =>
        reason.replace(`of format ${format}`, "of the format"),
      )
    expect(reasons("2")).not.toEqual([])
    expect(reasons("2")).toEqual(reasons("1"))
  })
})
