import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  hasSpaceAtAnEnd,
  hiddenCharacter,
  isVisible,
} from "../../src/format/visible.ts"

const SPEC = readFileSync(join(import.meta.dirname, "../../SPEC.md"), "utf8")

/** The ranges of code points for which `found` is true, as the SPEC writes them. */
function ranges(found: (char: string) => boolean): string[] {
  const all: [number, number][] = []
  for (let code = 0; code <= 0x10ffff; code++) {
    if (!found(String.fromCodePoint(code))) continue
    const last = all.at(-1)
    if (last?.[1] === code - 1) last[1] = code
    else all.push([code, code])
  }
  const name = (code: number) =>
    `U+${code.toString(16).toUpperCase().padStart(4, "0")}`
  // A pair of neighbours is written as two in the SPEC, and a longer range with "to".
  return all.flatMap(([from, to]) => {
    if (from === to) return [name(from)]
    if (to === from + 1) return [name(from), name(to)]
    return [`${name(from)} to ${name(to)}`]
  })
}

/** The code points that a line of the SPEC lists, up to a word that ends the list. */
function listed(start: string, end: string): string[] {
  const line = SPEC.split(start)[1]?.split(end)[0] ?? ""
  return line.match(/U\+[0-9A-F]+(?: to U\+[0-9A-F]+)?/g) ?? []
}

const isNoncharacter = (char: string) =>
  /\p{Noncharacter_Code_Point}/u.test(char)

describe("the lists of the SPEC", () => {
  it("have exactly the white space that the code takes away from the ends", () => {
    expect(ranges(hasSpaceAtAnEnd)).toEqual(
      listed("- **White space**: ", ".\n"),
    )
  })

  it("have exactly the characters that the code refuses between two letters", () => {
    const hidden = (char: string) =>
      hiddenCharacter(`a${char}b`) !== undefined && !isNoncharacter(char)
    expect(ranges(hidden)).toEqual(
      listed("- **Hidden characters**: ", ", and the 66 noncharacters"),
    )
  })

  it("have the 66 noncharacters", () => {
    let total = 0
    for (let code = 0; code <= 0x10ffff; code++) {
      const char = String.fromCodePoint(code)
      if (!isNoncharacter(char)) continue
      total++
      expect(hiddenCharacter(`a${char}`)).toBe(char)
      expect(isVisible(char)).toBe(false)
    }
    expect(total).toBe(66)
  })

  it("leave every other character as visible", () => {
    for (let code = 0; code <= 0x10ffff; code++) {
      const char = String.fromCodePoint(code)
      const shows = !hasSpaceAtAnEnd(char) && !hiddenCharacter(char)
      if (isVisible(char) !== shows) expect.fail(`U+${code.toString(16)}`)
    }
  })
})

describe("hiddenCharacter", () => {
  /** What can come before the character, from the table of the SPEC. */
  const directlyAfter = (hidden: string, next = "") =>
    ranges(
      (char) =>
        !hiddenCharacter(char) && !hiddenCharacter(char + hidden + next),
    )

  it.each([
    ["ZWNJ", "\u200C", ["U+0600 to U+061B", "U+061D to U+0DFF"]],
    ["ZWJ", "\u200D", ["U+0600 to U+061B", "U+061D to U+0DFF"]],
  ])("accepts %s after the scripts of the SPEC", (_, char, first) => {
    expect(directlyAfter(char)).toEqual([
      ...first,
      "U+1780 to U+17B3",
      "U+17B6 to U+180A",
      "U+1810 to U+18AF",
    ])
  })

  it.each([
    [
      "a zero width space",
      "\u200B",
      [
        "U+0E00 to U+0EFF",
        "U+1000 to U+109F",
        "U+1780 to U+17B3",
        "U+17B6 to U+17FF",
      ],
    ],
    ["a Mongolian selector", "\u180B", ["U+1820 to U+18AA"]],
    [
      "a Han variant",
      "\u{E01EF}",
      [
        "U+3400 to U+4DBF",
        "U+4E00 to U+9FFF",
        "U+F900 to U+FAFF",
        ...["U+20000 to U+2FFFD", "U+30000 to U+3FFFD"],
      ],
    ],
  ])("accepts %s after the characters of the SPEC", (_, char, before) => {
    expect(directlyAfter(char)).toEqual(before)
  })

  const symbols = [
    ...["U+00A9", "U+00AE", "U+203C", "U+2049"],
    ...["U+2100 to U+27FF", "U+2801 to U+2BFF"],
    ...["U+3030", "U+303D", "U+3297", "U+3299", "U+1F000 to U+1FFFD"],
  ]

  it("accepts an emoji selector after a symbol, and a joiner between two", () => {
    expect(directlyAfter("\uFE0E")).toEqual(symbols)
    expect(directlyAfter("\uFE0F")).toEqual(symbols)
    const scripts = directlyAfter("\u200D")
    const joined = directlyAfter("\u200D", "\u2708")
    expect(joined.filter((range) => !scripts.includes(range))).toEqual(symbols)
  })
})
