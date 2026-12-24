import { describe, expect, it } from "vitest"
import { readManifest } from "../../src/format/manifest.ts"
import { manifestReasons, manifestText } from "../support/manifest-cases.ts"
import { bytes, MANIFEST } from "../support/pack.ts"

const ESCAPE =
  "has a surrogate escape, such as \\uD83D: write the character itself"
const SLASH =
  "has a backslash before a slash, and not every YAML reader accepts it: write only the slash"
const EMPTY_LINE = "has an empty line after a backslash: remove one of the two"
const BRACKET =
  "has a closing bracket that is not indented: put spaces before it"
const COLON = "has a field name without its colon beside it"
const UNCLOSED =
  "has a quote that opens on this line or above it, and never closes"
const INDENTATION =
  "has a block of text with an indentation number: write it on one line"

function descriptionOf(text: string): string | undefined {
  return readManifest(bytes(text)).manifest?.description
}

describe("the YAML that readers do not agree on", () => {
  it.each([
    ["a pair, as JSON writes an emoji", "\\uD83D\\uDE00"],
    ["a pair in the long form", "\\U0000D83D\\U0000DE00"],
    ["a pair in two forms", "\\uD83D\\U0000DE00"],
    ["a pair in two lines", "\\uD83D\\\n  \\uDE00"],
    ["a pair in lowercase", "\\ud83d\\ude00"],
  ])("refuses surrogate escapes: %s", (_, escapes) => {
    const text = manifestText({ description: `"Ads ${escapes}"` })
    expect(manifestReasons(text)).toEqual([`pack.yaml:6 ${ESCAPE}`])
  })

  it.each(["\\uD800", "\\uDFFF", "\\uDE00\\uD83D", "\\\\\\uD83D\\uDE00"])(
    "refuses a surrogate that is alone: %s",
    (escapes) => {
      const text = manifestText({ description: `"Ads ${escapes}"` })
      expect(manifestReasons(text)).toContain(`pack.yaml:6 ${ESCAPE}`)
      expect(readManifest(bytes(text)).manifest).toBeUndefined()
    },
  )

  it.each([
    ["one escape for the character", '"Ads \\U0001F600"', "Ads \u{1F600}"],
    ["escaped backslashes", '"Ads \\\\uD83D"', "Ads \\uD83D"],
    ["no quotes", "Ads \\uD83D\\uDE00", "Ads \\uD83D\\uDE00"],
    ["an escaped line break", '"Ads \\\n  for all"', "Ads for all"],
    ["a backslash at the end of a line", '"Ads \\\\\n  for"', "Ads \\ for"],
  ])("accepts %s", (_, yaml, description) => {
    expect(descriptionOf(manifestText({ description: yaml }))).toBe(description)
  })

  it.each(["a\\/b", "a\\\\\\/b"])(
    "refuses an escaped slash in format 2 and not in format 1: %s",
    (escaped) => {
      const text = (format: string) =>
        manifestText({ format, description: `"${escaped}"` })
      expect(manifestReasons(text("2"))).toEqual([`pack.yaml:6 ${SLASH}`])
      expect(manifestReasons(text("1"))).toEqual([])
    },
  )

  it("accepts a slash after an escaped backslash in format 2", () => {
    const text = manifestText({ format: "2", description: '"a\\\\/b"' })
    expect(descriptionOf(text)).toBe("a\\/b")
  })

  it.each(["", "  "])("refuses an empty line after a backslash: %j", (line) => {
    const text = manifestText({ description: `"Ads\\\n${line}\n  for all"` })
    expect(manifestReasons(text)).toEqual([`pack.yaml:6 ${EMPTY_LINE}`])
  })

  it.each([
    ["2028", "\u2028"],
    ["2029", "\u2029"],
    ["FEFF", "\uFEFF"],
    ["FFFE", "\uFFFE"],
    ["FFFF", "\uFFFF"],
  ])("refuses the character U+%s, also in a comment", (code, char) => {
    const text = `${MANIFEST}# note${char}description: for ads\n`
    expect(manifestReasons(text)).toEqual([
      `pack.yaml:6 has the character U+${code}: YAML readers do not agree on it`,
    ])
  })

  it.each([
    ["after the colon", MANIFEST.replace(": ", ":\t"), 1],
    ["after a value", MANIFEST.replace("1.0.0", "1.0.0\t"), 3],
    ["after a hyphen", MANIFEST.replace("- ", "-\t"), 5],
    ["before a bracket", manifestText({ agents: "[\n  ads\n\t]" }), 6],
    ["in a comment", `${MANIFEST}#\tads\n`, 6],
    ["in an empty line", `${MANIFEST}\t`, 6],
    ["in quotes", manifestText({ description: '"Ads\\\n \tfor all"' }), 7],
  ])("refuses a tab %s", (_, text, line) => {
    expect(manifestReasons(text)).toEqual([
      `pack.yaml:${line} has a tab: use spaces`,
    ])
  })

  it("refuses a field name in more than one line", () => {
    const text = `{"format": 1, "version": "1.0.0", "agents": [ads],\n"na\\\nme": a}`
    expect(manifestReasons(text)).toEqual([
      "pack.yaml:2 has a field name in more than one line",
    ])
  })

  it("refuses a list right after the colon, in braces", () => {
    const text = (agents: string) =>
      `{format: 1, name: a, version: 1.0.0,\n${agents}:[ads]}`
    expect(manifestReasons(text("agents"))).toEqual([
      "pack.yaml:2 has no space after the colon",
    ])
    expect(manifestReasons(text('"agents"'))).toEqual([])
  })

  it.each([
    ["a list", manifestText({ agents: "[\n  ads\n]" }), [`6 ${BRACKET}`]],
    [
      "a list in an indented manifest",
      ` ${manifestText({ agents: "[\n   ads\n ]" }).replace(/\n(?=[a-z])/g, "\n ")}`,
      [`6 ${BRACKET}`],
    ],
    [
      "a mapping",
      manifestText({ name: "{\n  a: b\n}" }),
      [`4 ${BRACKET}`, "2 name must be text"],
    ],
  ])(
    "refuses a closing bracket that is not indented: %s",
    (_, text, reasons) => {
      expect(manifestReasons(text).sort()).toEqual(
        reasons.map((reason) => `pack.yaml:${reason}`).sort(),
      )
    },
  )

  it.each([
    ["one space", manifestText({ agents: "[\n  ads\n ]" })],
    ["the last agent", manifestText({ agents: "[\n  ads]" })],
    [
      "a manifest in braces",
      `{\n"format": 1, "name": "a", "version": "1.0.0", "agents": [\n"ads"\n]\n}`,
    ],
  ])("accepts a closing bracket with %s", (_, text) => {
    expect(manifestReasons(text)).toEqual([])
  })

  it.each([
    ["the colon on the next line", MANIFEST.replace("name:", "name\n :")],
    ["a comment before the colon", MANIFEST.replace("name:", '"name" # x\n :')],
    ["a question mark", MANIFEST.replace("name:", "? name\n:")],
  ])("refuses a field name with %s", (_, text) => {
    expect(manifestReasons(text)).toEqual([`pack.yaml:2 ${COLON}`])
  })

  it.each([
    [
      "an escaped double quote before a line that is not indented",
      manifestText({ description: '"x\\"', agents: '[ads]\n# "' }),
    ],
    [
      "two single quotes before a line that is not indented",
      manifestText({ description: "'it''", agents: "[ads]\n# '" }),
    ],
    ["an escaped double quote at the end", `${MANIFEST}description: "it\\"`],
    ["two single quotes at the end", `${MANIFEST}description: 'it''`],
  ])("refuses a text that ends with %s", (_, text) => {
    expect(manifestReasons(text).join("\n")).toContain(UNCLOSED)
    expect(readManifest(bytes(text)).manifest).toBeUndefined()
  })

  it.each([
    ['"a \\"b\\""', 'a "b"'],
    ["'it''s'", "it's"],
    ["''''", "'"],
    ['"\\\\"', "\\"],
    ['"a\n  b"', "a b"],
  ])("accepts quotes inside quotes: %s", (yaml, description) => {
    expect(descriptionOf(manifestText({ description: yaml }))).toBe(description)
  })

  it.each(["|1-\n  foo\n  ", ">-2\n   foo", "|2\n  foo"])(
    "refuses a block of text with an indentation number: %j",
    (description) => {
      expect(manifestReasons(manifestText({ description }))).toContain(
        `pack.yaml:6 ${INDENTATION}`,
      )
    },
  )

  it.each(["|-\n  1 ad", ">-\n  1 ad"])(
    "accepts a block of text without that number: %j",
    (description) => {
      expect(descriptionOf(manifestText({ description }))).toBe("1 ad")
    },
  )
})

describe("text that YAML 1.1 reads as another type", () => {
  it.each([
    ...["y", "n", "yes", "no", "on", "off"],
    ...["2024-01-15", "2024-1-5", "0b1"],
  ])("needs quotes: %s", (slug) => {
    const reason = `is not text for every YAML reader: write "${slug}", with quotes`
    const plain = manifestText({ name: slug, agents: `[${slug}]` })
    expect(manifestReasons(plain)).toEqual([
      `pack.yaml:2 name ${reason}`,
      `pack.yaml:4 agent ${reason}`,
    ])
    const quoted = manifestText({ name: `"${slug}"`, agents: `['${slug}']` })
    expect(manifestReasons(quoted)).toEqual([])
  })

  it.each([
    ...["Yes", "NO", "On", "oFF", "=", "<<", "+0b1_0", "0xF_F", "0XFF", "0O7"],
    ...["1_000", "-1_000.5", "1_0e3", ".5_0", "12:30", "12:30:45", "1:2.5"],
    ...["2024-01-15T10:20:30Z", "2024-01-15 10:20:30.5 +02:00"],
    ...["2024-01-15 1:20:30", "2024-01-15t10:20:30-0300"],
  ])("needs quotes in the description: %s", (description) => {
    expect(manifestReasons(manifestText({ description }))).toEqual([
      `pack.yaml:6 description is not text for every YAML reader: write "${description}", with quotes`,
    ])
    const quoted = manifestText({ description: `"${description}"` })
    expect(descriptionOf(quoted)).toBe(description)
  })

  it.each([
    ...["yes, please", "no-reply", "once", "2024-01-15 was a good day"],
    ...["24-01-15", "12:60", "a_1", "0b2", "1.0.0", "1-2", "_"],
  ])("does not need quotes: %s", (description) => {
    expect(descriptionOf(manifestText({ description }))).toBe(description)
  })

  it("gives the reason of the field first", () => {
    expect(manifestReasons(manifestText({ version: "2024-01-15" }))).toEqual([
      'pack.yaml:3 version "2024-01-15" is not a full SemVer version, such as "1.0.0"',
    ])
  })
})
