import { describe, expect, it } from "vitest"
import {
  type ManifestReading,
  readManifest,
} from "../../src/format/manifest.ts"
import { manifestReasons, manifestText } from "../support/manifest-cases.ts"
import { bytes, MANIFEST } from "../support/pack.ts"

const LIMIT = 64 * 1024
const READ = {
  format: 1,
  name: "marketing",
  version: "1.0.0",
  agents: ["ads"],
}
const NOT_FIELDS =
  "pack.yaml is not a list of fields, such as `name: marketing`"
const DIRECTIVE = "has a YAML directive (a line that starts with %)"

function nested(open: string, close: string, depth: number): string {
  return open.repeat(depth) + close.repeat(depth)
}

/** Repeats something after the start, up to the size limit of the manifest. */
function filled(start: string, repeated: (index: number) => string): string {
  let text = start
  for (let index = 0; ; index++) {
    const next = repeated(index)
    if (text.length + next.length > LIMIT) return text
    text += next
  }
}

/** The limit is loose, because a busy CI machine takes ten times longer than a laptop. */
function readFast(text: string): ManifestReading {
  const start = performance.now()
  const reading = readManifest(bytes(text))
  expect(performance.now() - start).toBeLessThan(10_000)
  return reading
}

describe("the YAML of pack.yaml", () => {
  it.each([
    ["JSON", JSON.stringify(READ)],
    ["JSON in many lines", JSON.stringify(READ, null, 2)],
    ["a document between markers", `--- # pack\n${MANIFEST}...\n`],
    ["comments and empty lines", `# pack\n\n${MANIFEST}\n  # end`],
    ["no line break at the end", MANIFEST.trimEnd()],
    ["CRLF line endings", MANIFEST.replaceAll("\n", "\r\n")],
    ["carriage returns as line endings", MANIFEST.replaceAll("\n", "\r")],
    ["spaces before the colon", MANIFEST.replaceAll(": ", "  :  ")],
    ["a list without indentation", MANIFEST.replace("  - ", "- ")],
    ["a list between brackets", manifestText({ agents: "[\n  ads,\n ]" })],
    ["names in quotes", MANIFEST.replace("name", '"name"')],
    ["escapes", manifestText({ name: '"\\x6Darketing"' })],
    ["a folded block", manifestText({ version: ">-\n  1.0.0" })],
  ])("accepts %s", (_, text) => {
    const { manifest, problems } = readManifest(bytes(text))
    expect(problems).toEqual([])
    expect(manifest).toEqual(READ)
  })

  it.each([
    ["a plain value", "for content\n  and ads"],
    ["quotes", '"for content\n  and ads"'],
    ["a folded block", ">-\n  for content\n  and ads"],
  ])("joins the lines of a description in %s", (_, description) => {
    const { manifest } = readManifest(bytes(manifestText({ description })))
    expect(manifest?.description).toBe("for content and ads")
  })

  it("ends a comment at a carriage return, as YAML does", () => {
    const text = `${MANIFEST}# comment\rdescription: for ads\n`
    expect(readManifest(bytes(text)).manifest?.description).toBe("for ads")
  })

  it.each(["", "\n \n", "# pack\n", "---\n", "null", "ads", "- ads"])(
    "refuses what is not a list of fields: %j",
    (text) => {
      expect(manifestReasons(text)).toEqual([NOT_FIELDS])
    },
  )

  it("names every required field when there is none", () => {
    expect(manifestReasons("{}")).toEqual([
      "pack.yaml format is missing",
      "pack.yaml name is missing",
      "pack.yaml version is missing",
      "pack.yaml agents is missing",
    ])
  })

  it.each([
    [
      "a tab as indentation",
      MANIFEST.replace("  - ads", "\t- ads"),
      "5 is not valid YAML: Tabs are not allowed as indentation",
    ],
    [
      "a colon in plain text",
      `${MANIFEST}description: Ads: for all\n`,
      "6 has a colon inside a value, or a line with the wrong indentation: put the value in quotes, or align the line",
    ],
    [
      "an open bracket",
      "name: marketing\nagents: [ads\n",
      "2 is not valid YAML: Flow sequence in block collection must be sufficiently indented and end with a ]",
    ],
    [
      "an open quote",
      `${MANIFEST}description: "ads\n`,
      "6 has a quote that opens on this line or above it, and never closes",
    ],
    [
      "a field with another indentation",
      `${MANIFEST} description: ads\n`,
      "6 is not valid YAML: All mapping items must start at the same column",
    ],
    [
      "no space after the colon",
      MANIFEST.replace("name: ", "name:"),
      '2 has a line that is not "field: value": check the space after the colon',
    ],
    [
      "text after a quote that closes",
      `${MANIFEST}description: "Ads" and more\n`,
      "6 has text that YAML does not expect here: put the whole value in quotes",
    ],
    [
      "a value that starts with @",
      `${MANIFEST}description: @ads\n`,
      "6 has a value that starts with a special character: put the whole value in quotes",
    ],
    [
      "an unknown escape",
      `${MANIFEST}description: "\\q"\n`,
      "6 is not valid YAML: Invalid escape sequence \\q",
    ],
    [
      "two documents",
      `${MANIFEST}---\n${MANIFEST}`,
      "6 has more than one YAML document",
    ],
  ])("gives only the first reason for %s", (_, text, reason) => {
    expect(manifestReasons(text)).toEqual([`pack.yaml:${reason}`])
  })
})

describe("the fields of pack.yaml", () => {
  it.each([
    ["author: someone", "author"],
    ["Name: marketing", "Name"],
    ["'name ': marketing", "name "],
    ["__proto__: marketing", "__proto__"],
    ["<<: { name: ads }", "<<"],
    ["1: marketing", "1"],
    ["null: marketing", "null"],
    [": marketing", ""],
    ["? [a, b]\n: marketing", "[a, b]"],
    ["? { a: b }\n: marketing", "{ a: b }"],
    ['"a\\nb": marketing', "a\\u{000A}b"],
  ])("refuses the unknown field %j", (line, name) => {
    expect(manifestReasons(`${MANIFEST}${line}\n`)).toEqual([
      `pack.yaml:6 "${name}" is not a field of format 1`,
    ])
  })

  it.each([
    ["format: 1", "format"],
    ["name: other", "name"],
    ['"name": other', "name"],
    ['"\\x6Eame": other', "name"],
    ["version: 1.0.0", "version"],
    ["agents: [social]", "agents"],
  ])("refuses the repeated field in %s", (line, name) => {
    expect(manifestReasons(`${MANIFEST}${line}\n`)).toEqual([
      `pack.yaml:6 ${name} is in the manifest more than once`,
    ])
  })
})

describe("what YAML allows and the format does not", () => {
  it.each([
    ["%YAML 1.1", `%YAML 1.1\n---\n${MANIFEST}`, 1],
    ["%YAML 1.2", `# pack\n%YAML 1.2\n---\n${MANIFEST}`, 2],
    ["%TAG for !", `%TAG ! tag:example.com,2026:\n---\n${MANIFEST}`, 1],
    ["%TAG for !!", `%TAG !! tag:example.com,2026:\n---\n${MANIFEST}`, 1],
    ["an unknown name", `%PACK 1\n---\n${MANIFEST}`, 1],
    ["a place after the document", `${MANIFEST}...\n%YAML 1.2\n`, 7],
  ])("refuses a directive with %s", (_, text, line) => {
    expect(manifestReasons(text)).toEqual([`pack.yaml:${line} ${DIRECTIVE}`])
  })

  it("accepts a line of text that starts with a percent sign", () => {
    const fields = "format: 1, name: a, version: 1.0.0, agents: [ads]"
    const text = `{ ${fields}, description: "100\n% of the ads" }`
    expect(manifestReasons(text)).toEqual([])
  })

  it.each([
    ["a value", MANIFEST.replace("marketing", "&a marketing"), 2],
    ["a name", MANIFEST.replace("version", "&a version"), 3],
    ["a list", manifestText({ agents: "&a [ads]" }), 4],
    ["an agent", MANIFEST.replace("- ads", "- &a ads"), 5],
    ["all the fields", `--- &a\n${MANIFEST}`, 2],
  ])("refuses an anchor on %s", (_, text, line) => {
    expect(manifestReasons(text)).toEqual([
      `pack.yaml:${line} has a YAML anchor, &a`,
    ])
  })

  it.each([
    ["a value", manifestText({ name: "*a" }), ["2 has a YAML alias, *a"]],
    [
      "an agent",
      manifestText({ agents: "[&a ads, *a]" }),
      ["4 has a YAML anchor, &a", "4 has a YAML alias, *a"],
    ],
    [
      "a merge key",
      `${MANIFEST}<<: *a\n`,
      ["6 has a YAML alias, *a", '6 "<<" is not a field of format 1'],
    ],
  ])("refuses an alias as %s", (_, text, reasons) => {
    expect(manifestReasons(text)).toEqual(
      reasons.map((reason) => `pack.yaml:${reason}`),
    )
  })

  it.each([
    ["!!str 1.0.0", "tag:yaml.org,2002:str"],
    ["! 1.0.0", "!"],
    ["!semver 1.0.0", "!semver"],
    ["!<tag:yaml.org,2002:str> 1.0.0", "tag:yaml.org,2002:str"],
  ])("refuses the tag in %s", (version, tag) => {
    expect(manifestReasons(manifestText({ version }))).toEqual([
      `pack.yaml:3 has a YAML tag, ${tag}`,
    ])
  })

  it.each([
    [
      "a byte order mark",
      bytes(`\uFEFF${MANIFEST}`),
      "pack.yaml:1 starts with a byte order mark: save it as plain UTF-8",
    ],
    [
      "UTF-16",
      Buffer.from(MANIFEST, "utf16le"),
      "pack.yaml:1 has the control character U+0000",
    ],
    [
      "a control character in a comment",
      bytes(`${MANIFEST}# \u001B[2J\n`),
      "pack.yaml:6 has the control character U+001B",
    ],
  ])("refuses %s before it reads the YAML", (_, content, reason) => {
    expect(manifestReasons(content)).toEqual([reason])
  })
})

describe("a hostile pack.yaml", () => {
  it.each([
    ["600 nested names", nested("{? ", "}", 600)],
    ["600 nested names in a field", `${MANIFEST}? ${nested("{? ", "}", 600)}`],
    ["1500 nested braces", nested("{", "}", 1500)],
    ["600 nested agents", manifestText({ agents: nested("[", "]", 600) })],
    ["only ]", "]".repeat(LIMIT)],
    ["only !", "!".repeat(LIMIT)],
    ["only |", "|".repeat(LIMIT)],
    ["only documents", filled("", () => "---\n")],
    ["only directives", filled("", () => "%A\n")],
    ["different fields", filled(MANIFEST, (index) => `a${index}: 1\n`)],
    ["one repeated field", filled(MANIFEST, () => "name: a\n")],
    ["lists as names", filled(MANIFEST, () => "? []\n: 1\n")],
    ["anchors", filled(MANIFEST, (index) => `  - &a${index} a${index}\n`)],
    ["aliases", filled("name: &a a\nagents:\n", () => "  - *a\n")],
    ["tags", filled(MANIFEST, () => "  - !a b\n")],
    [
      "aliases of aliases",
      filled("a0: &a0 [a, a]\n", (index) => {
        const alias = `*a${index}`
        return `a${index + 1}: &a${index + 1} [${alias}, ${alias}, ${alias}]\n`
      }),
    ],
    ["repeated agents", filled(MANIFEST, () => "  - ads\n")],
    ["a long text", filled("name: ", () => "a")],
    ["a long number", filled("version: ", () => "1")],
    ["a long block", filled(`${MANIFEST}description: >`, () => "\n  a")],
    ["a long version", filled("version: 1.0.0-", () => "1.")],
  ])("gives a reason, fast and short, for %s", (_, text) => {
    const { manifest, problems } = readFast(text)
    expect(manifest).toBeUndefined()
    expect(problems).not.toEqual([])
    const lengths = problems.map(({ message }) => message.length)
    expect(Math.max(...lengths)).toBeLessThanOrEqual(1001)
  })

  it.each(["[", "{", "{? ", "{a: ", "? ", "- "])(
    "says that 64 KiB of %j is nested too deeply",
    (open) => {
      expect(readFast(filled("", () => open)).problems).toEqual([
        {
          code: "too-deep",
          path: "pack.yaml",
          line: 1,
          message: "is nested too deeply",
        },
      ])
    },
  )

  it.each([
    ["names without a colon", `${"? ".repeat(30_000)}\n x`],
    ["fields inside fields", `${"a: ".repeat(20_000)}\n x`],
  ])("gives one reason, fast, for thousands of %s", (_, text) => {
    const { manifest, problems } = readFast(text)
    expect(manifest).toBeUndefined()
    expect(problems).toHaveLength(1)
  })

  it("leaves the stack traces of the program as they are", () => {
    const { stackTraceLimit } = Error
    try {
      Error.stackTraceLimit = 7
      readManifest(bytes("format: [,-,-\n"))
      expect(Error.stackTraceLimit).toBe(7)
      readManifest(bytes("[".repeat(60_000)))
      expect(Error.stackTraceLimit).toBe(7)
    } finally {
      Error.stackTraceLimit = stackTraceLimit
    }
  })

  it("reads thousands of agents fast", () => {
    const text = filled(MANIFEST, (index) => `  - a${index}\n`)
    expect(readFast(text).manifest?.agents.length).toBeGreaterThan(5000)
  })

  it("escapes in a reason what does not show", () => {
    expect(manifestReasons(manifestText({ name: "&a\u202E ads" }))).toEqual([
      "pack.yaml:2 has a YAML anchor, &a\\u{202E}",
    ])
  })
})
