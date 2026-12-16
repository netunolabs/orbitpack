import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { decodeText, escapeText, quote } from "../../src/format/text.ts"
import { bytes } from "../support/pack.ts"
import { reasons } from "../support/problems.ts"

const UNSAFE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u
const codeUnits = fc.string({
  unit: fc.integer({ min: 0, max: 0xffff }).map((n) => String.fromCharCode(n)),
})

function hex(code: number): string {
  return code.toString(16).toUpperCase().padStart(4, "0")
}

describe("escapeText", () => {
  it.each([
    ["a line feed", "a\nb", "a\\u{000A}b"],
    ["the escape character", "\u001B[2J", "\\u{001B}[2J"],
    ["an 8-bit control character", "\u009B2J", "\\u{009B}2J"],
    ["a right-to-left override", "\u202Egpj", "\\u{202E}gpj"],
    ["a zero-width space", "a\u200Bb", "a\\u{200B}b"],
    ["a byte order mark", "\uFEFFa", "\\u{FEFF}a"],
    ["a line separator", "a\u2028b", "a\\u{2028}b"],
    ["a paragraph separator", "a\u2029b", "a\\u{2029}b"],
    ["a tag character above U+FFFF", "\u{E0041}", "\\u{E0041}"],
    ["a lone surrogate", "a\uD800b", "a\\u{D800}b"],
  ])("escapes %s", (_, text, escaped) => {
    expect(escapeText(text)).toBe(escaped)
  })

  it.each([
    "social-media",
    "Conte\u00FAdo, 50% \u{1F600}",
    "\u05E9\u05DC\u05D5\u05DD",
    "a\\b \"c\" 'd'",
    "",
  ])("keeps the text that shows as it is: %s", (text) => {
    expect(escapeText(text)).toBe(text)
  })

  it("never leaves a character that can move, hide or reorder text", () => {
    fc.assert(
      fc.property(codeUnits, (text) => {
        expect(escapeText(text)).not.toMatch(UNSAFE)
      }),
    )
  })
})

describe("quote", () => {
  it.each([
    ["short text", "ads", '"ads"'],
    ["empty text", "", '""'],
    ["a character to escape", "ads\n", '"ads\\u{000A}"'],
    ["80 characters", "a".repeat(80), `"${"a".repeat(80)}"`],
    ["81 characters", "a".repeat(81), `"${"a".repeat(80)}…"`],
    [
      "81 emoji, without cutting one in half",
      "\u{1F600}".repeat(81),
      `"${"\u{1F600}".repeat(80)}…"`,
    ],
    [
      "81 characters to escape, without cutting an escape",
      "\0".repeat(81),
      `"${"\\u{0000}".repeat(80)}…"`,
    ],
  ])("quotes %s", (_, text, quoted) => {
    expect(quote(text)).toBe(quoted)
  })
})

describe("decodeText", () => {
  it.each([
    ["nothing", ""],
    ["tabs and both line endings", "a\tb\r\nc\nd\re"],
    ["two accents that are equal after normalization", "\u00E9 e\u0301"],
    ["an emoji", "\u{1F600}"],
    ["U+FEFF after the first character", "a\uFEFF"],
    ["characters that do not show and are not controls", "\u200B\u202E\u2028"],
  ])("reads %s without changing it", (_, text) => {
    expect(decodeText("pack.yaml", bytes(text))).toEqual({
      ok: true,
      value: text,
    })
  })

  it.each([
    ["a byte that UTF-8 never has", [0x61, 0xff]],
    ["Latin-1 text", [0x63, 0x61, 0x66, 0xe9]],
    ["a character cut at the end", [0xe2, 0x82]],
    ["a continuation byte alone", [0x80]],
    ["a NUL in two bytes", [0xc0, 0x80]],
    ["a surrogate", [0xed, 0xa0, 0x80]],
    ["a code point above U+10FFFF", [0xf4, 0x90, 0x80, 0x80]],
    ["UTF-16 with its byte order mark", [0xff, 0xfe, 0x61, 0x00]],
  ])("refuses %s", (_, content) => {
    const result = decodeText("pack.yaml", Uint8Array.from(content))
    expect(reasons(result)).toEqual(["pack.yaml is not valid UTF-8"])
  })

  it("refuses a byte order mark", () => {
    expect(reasons(decodeText("pack.yaml", bytes("\uFEFFa")))).toEqual([
      "pack.yaml:1 starts with a byte order mark: save it as plain UTF-8",
    ])
  })

  it("refuses every control character except tab, line feed and carriage return", () => {
    const refused = Array.from({ length: 0x100 }, (_, code) => code).filter(
      (code) => {
        const text = bytes(String.fromCharCode(code))
        return !decodeText("pack.yaml", text).ok
      },
    )
    const controls = Array.from({ length: 0x20 }, (_, code) => [
      code,
      code + 0x80,
    ])
    const expected = [...controls.flat(), 0x7f]
      .filter((code) => ![0x09, 0x0a, 0x0d].includes(code))
      .sort((a, b) => a - b)
    expect(refused).toEqual(expected)
  })

  it.each([
    ["on the first line", "\u001B[2J", 1, 0x1b],
    ["after empty lines", "\n\nc\u0000", 3, 0x00],
    ["after CRLF", "a\r\nb\u0007", 2, 0x07],
    ["after an accent", "\u00E9\n\u0085", 2, 0x85],
    ["and names only the first one", "a\n\u0001\n\u0002", 2, 0x01],
  ])("gives the line of a control character %s", (_, text, line, code) => {
    expect(reasons(decodeText("agents/ads/prompt.md", bytes(text)))).toEqual([
      `agents/ads/prompt.md:${line} has the control character U+${hex(code)}`,
    ])
  })

  it("accepts only the bytes that the text gives back", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 8 }), (content) => {
        const result = decodeText("pack.yaml", content)
        if (result.ok) expect([...bytes(result.value)]).toEqual([...content])
        else expect(reasons(result)).toHaveLength(1)
      }),
      { numRuns: 2000 },
    )
  })
})
