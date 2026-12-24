import fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  checkDescription,
  checkFiles,
  checkModel,
  checkSlug,
  checkVersion,
} from "../../src/format/fields.ts"
import { quote } from "../../src/format/text.ts"
import {
  DESCRIPTIONS,
  LONE_SURROGATES,
  MODELS,
  NOT_DESCRIPTIONS,
  NOT_MODELS,
  NOT_SEMVER,
  NOT_SLUGS,
  SEMVER_VALID,
  SLUGS,
  WINDOWS_DEVICES,
} from "../support/manifest-cases.ts"

describe("checkSlug", () => {
  it.each(SLUGS)("accepts %s", (_, slug) => {
    expect(checkSlug(slug)).toBeUndefined()
  })

  it.each(NOT_SLUGS)("refuses %s", (_, value) => {
    expect(checkSlug(value)).toBe(
      `${quote(value)} is not a slug: use lowercase letters, digits and single hyphens, such as "social-media"`,
    )
  })

  it("refuses 65 characters", () => {
    const slug = "a".repeat(65)
    expect(checkSlug(slug)).toBe(`"${slug}" has more than 64 characters`)
  })

  it.each(WINDOWS_DEVICES)("refuses %s, which Windows reserves", (device) => {
    expect(checkSlug(device)).toBe(
      `"${device}" is a name that Windows reserves`,
    )
  })

  it("accepts exactly the parts of letters and digits joined by one hyphen", () => {
    const nearSlug = fc.string({
      unit: fc.constantFrom(..."az09-", "-", "A", "_", "\n", "\u00E9"),
      maxLength: 6,
    })
    fc.assert(
      fc.property(nearSlug, (value) => {
        const isSlug = value
          .split("-")
          .every((part) => part && [...part].every((c) => "az09".includes(c)))
        expect(checkSlug(value) === undefined).toBe(isSlug)
      }),
      { numRuns: 2000 },
    )
  })
})

describe("checkVersion", () => {
  it.each(SEMVER_VALID)("accepts %s", (version) => {
    expect(checkVersion(version)).toBeUndefined()
  })

  it.each(NOT_SEMVER)("refuses %j", (value) => {
    expect(checkVersion(value)).toBe(
      `${quote(value)} is not a full SemVer version, such as "1.0.0"`,
    )
  })

  it("accepts 256 characters and refuses 257", () => {
    const version = `1.0.0-${"a".repeat(250)}`
    expect(checkVersion(version)).toBeUndefined()
    expect(checkVersion(`${version}a`)).toBe("has more than 256 characters")
  })

  it("counts characters, and an emoji is one", () => {
    const value = "\u{1F600}".repeat(200)
    expect(checkVersion(value)).toBe(
      `"${"\u{1F600}".repeat(80)}…" is not a full SemVer version, such as "1.0.0"`,
    )
  })
})

describe("checkDescription", () => {
  it.each(DESCRIPTIONS)("accepts %s", (_, text) => {
    expect(checkDescription(text)).toBeUndefined()
  })

  it.each([...NOT_DESCRIPTIONS, ...LONE_SURROGATES])(
    "refuses %s",
    (_, text, reason) => {
      expect(checkDescription(text)).toBe(reason)
    },
  )

  it("refuses exactly the characters that the format lists", () => {
    const codes = Array.from({ length: 0x10000 }, (_, code) => code)
    const ranges: number[][] = []
    for (const code of codes) {
      if (checkDescription(String.fromCharCode(code)) === undefined) continue
      const last = ranges.at(-1)
      if (last?.[1] === code - 1) last[1] = code
      else ranges.push([code, code])
    }
    expect(ranges).toEqual([
      [0x0000, 0x001f],
      [0x007f, 0x009f],
      [0x2028, 0x202e],
      [0x2066, 0x2069],
      [0xd800, 0xdfff],
    ])
  })
})

describe("checkModel", () => {
  it.each(MODELS)("accepts %s", (_, model) => {
    expect(checkModel(model)).toBeUndefined()
  })

  it.each(NOT_MODELS)("refuses %s", (_, value) => {
    expect(checkModel(value)).toBe(
      `${quote(value)} is not a model id, such as "example/large-1": use letters, digits and . _ : / @ ~ - and start with a letter, a digit, @ or ~`,
    )
  })

  it("refuses 201 characters", () => {
    expect(checkModel("a".repeat(201))).toBe("has more than 200 characters")
  })
})

describe("checkFiles", () => {
  it.each(["read", "write"])("accepts %s", (files) => {
    expect(checkFiles(files)).toBeUndefined()
  })

  it.each(["", "Read", "read ", "none", "read, write"])(
    "refuses %j",
    (value) => {
      expect(checkFiles(value)).toBe(`must be read or write, not "${value}"`)
    },
  )
})
