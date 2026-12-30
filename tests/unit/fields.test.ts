import fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  DESCRIPTION,
  DESCRIPTION_3,
  FILES,
  MODEL,
  NAME,
  SLUG,
  VERSION,
} from "../../src/format/fields.ts"
import { quote } from "../../src/format/text.ts"
import {
  BLANK_TEXTS,
  DESCRIPTIONS,
  LONE_SURROGATES,
  MODELS,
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

describe("SLUG", () => {
  it.each(SLUGS)("accepts %s", (_, slug) => {
    expect(SLUG.check(slug)).toBeUndefined()
  })

  it.each(NOT_SLUGS)("refuses %s", (_, value) => {
    expect(SLUG.check(value)).toBe(
      `${quote(value)} is not a slug: use lowercase letters, digits and single hyphens, such as "social-media"`,
    )
  })

  it("refuses 65 characters", () => {
    const slug = "a".repeat(65)
    expect(SLUG.check(slug)).toBe(`"${slug}" has more than 64 characters`)
  })

  it.each(WINDOWS_DEVICES)("refuses %s, which Windows reserves", (device) => {
    expect(SLUG.check(device)).toBe(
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
        expect(SLUG.check(value) === undefined).toBe(isSlug)
      }),
      { numRuns: 2000 },
    )
  })
})

describe("VERSION", () => {
  it.each(SEMVER_VALID)("accepts %s", (version) => {
    expect(VERSION.check(version)).toBeUndefined()
  })

  it.each(NOT_SEMVER)("refuses %j", (value) => {
    expect(VERSION.check(value)).toBe(
      `${quote(value)} is not a full SemVer version, such as "1.0.0"`,
    )
  })

  it("accepts 256 characters and refuses 257", () => {
    const version = `1.0.0-${"a".repeat(250)}`
    expect(VERSION.check(version)).toBeUndefined()
    expect(VERSION.check(`${version}a`)).toBe("has more than 256 characters")
  })

  it("counts characters, and an emoji is one", () => {
    const value = "\u{1F600}".repeat(200)
    expect(VERSION.check(value)).toBe(
      `"${"\u{1F600}".repeat(80)}…" is not a full SemVer version, such as "1.0.0"`,
    )
  })
})

describe("DESCRIPTION", () => {
  it.each(DESCRIPTIONS)("accepts %s", (_, text) => {
    expect(DESCRIPTION.check(text)).toBeUndefined()
  })

  it.each([...NOT_DESCRIPTIONS, ...LONE_SURROGATES])(
    "refuses %s",
    (_, text, reason) => {
      expect(DESCRIPTION.check(text)).toBe(reason)
    },
  )

  it("refuses exactly the characters that the format lists", () => {
    const codes = Array.from({ length: 0x10000 }, (_, code) => code)
    const ranges: number[][] = []
    for (const code of codes) {
      if (DESCRIPTION.check(String.fromCharCode(code)) === undefined) continue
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

describe("MODEL", () => {
  it.each(MODELS)("accepts %s", (_, model) => {
    expect(MODEL.check(model)).toBeUndefined()
  })

  it.each(NOT_MODELS)("refuses %s", (_, value) => {
    expect(MODEL.check(value)).toBe(
      `${quote(value)} is not a model id, such as "example/large-1": use letters, digits and . _ : / @ ~ - and start with a letter, a digit, @ or ~`,
    )
  })

  it("refuses 201 characters", () => {
    expect(MODEL.check("a".repeat(201))).toBe("has more than 200 characters")
  })
})

describe("FILES", () => {
  it.each(["read", "write"])("accepts %s", (files) => {
    expect(FILES.check(files)).toBeUndefined()
  })

  it.each(["", "Read", "read ", "none", "read, write"])(
    "refuses %j",
    (value) => {
      expect(FILES.check(value)).toBe(`must be read or write, not "${value}"`)
    },
  )
})

describe("DESCRIPTION_3", () => {
  it.each([
    ...DESCRIPTIONS,
    ["a hidden character beside a letter", "a\u200B"] as const,
  ])("accepts %s", (_, text) => {
    expect(DESCRIPTION_3.check(text)).toBeUndefined()
  })

  it.each(BLANK_TEXTS)("refuses %s, which DESCRIPTION accepts", (_, text) => {
    expect(DESCRIPTION.check(text)).toBeUndefined()
    expect(DESCRIPTION_3.check(text)).toBe(
      "has only spaces or characters that do not show: write it or remove the field",
    )
  })

  it.each([...NOT_DESCRIPTIONS, ...LONE_SURROGATES])(
    "refuses %s",
    (_, text, reason) => {
      expect(DESCRIPTION_3.check(text)).toBe(reason)
    },
  )
})

describe("NAME", () => {
  it.each(NAMES)("accepts %s", (_, text) => {
    expect(NAME.check(text)).toBeUndefined()
  })

  it.each([...NOT_NAMES, ...NOT_DESCRIPTIONS.slice(3), ...LONE_SURROGATES])(
    "refuses %s",
    (_, text, reason) => {
      expect(NAME.check(text)).toBe(reason)
    },
  )

  it("has a code for each rule", () => {
    expect(
      [SLUG, VERSION, DESCRIPTION, NAME, MODEL, FILES].map(({ code }) => code),
    ).toEqual([
      "bad-slug",
      "bad-version",
      "bad-description",
      "bad-name",
      "bad-model",
      "bad-capability",
    ])
  })
})
