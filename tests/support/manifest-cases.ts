import { readManifest } from "../../src/format/manifest.ts"
import { bytes } from "./pack.ts"
import { reasons } from "./problems.ts"

const FIELDS = {
  format: "1",
  name: "marketing",
  version: "1.0.0",
  agents: "\n  - ads",
}

/** A valid manifest with the YAML of some fields replaced. A new field goes on line 6. */
export function manifestText(
  changes: Readonly<Record<string, string>> = {},
): string {
  return Object.entries({ ...FIELDS, ...changes })
    .map(([field, yaml]) => `${field}: ${yaml}\n`)
    .join("")
}

export function manifestReasons(manifest: string | Uint8Array): string[] {
  const content = typeof manifest === "string" ? bytes(manifest) : manifest
  return reasons({ ok: false, problems: readManifest(content).problems })
}

export const SLUGS = [
  ["one letter", "a"],
  ["one digit", "0"],
  ["only digits", "123"],
  ["single hyphens", "a-1-b-2"],
  ["64 characters", "a".repeat(64)],
  ["64 characters with hyphens", `${"a-".repeat(31)}bc`],
  ["a word that YAML 1.1 converts", "no"],
  ["a date", "2024-01-15"],
  ["near a Windows device, con1", "con1"],
  ["near a Windows device, com", "com"],
  ["near a Windows device, com10", "com10"],
  ["near a Windows device, lpt00", "lpt00"],
  ["near a Windows device, aux-1", "aux-1"],
  ["near a Windows device, my-nul", "my-nul"],
  ["near a Windows device, prns", "prns"],
] as const

export const NOT_SLUGS = [
  ["empty", ""],
  ["only a hyphen", "-"],
  ["a hyphen at the start", "-ads"],
  ["a hyphen at the end", "ads-"],
  ["two hyphens together", "social--media"],
  ["uppercase", "Ads"],
  ["a Windows device in uppercase", "CON"],
  ["an accent", "caf\u00E9"],
  ["an accent as a combining mark", "cafe\u0301"],
  ["a Cyrillic letter", "\u0430ds"],
  ["a digit that is not ASCII", "ads\u0661"],
  ["an underscore", "social_media"],
  ["a dot", "ads.v2"],
  ["a space", "social media"],
  ["a space at the end", "ads "],
  ["a line break at the end", "ads\n"],
  ["a slash", "agents/ads"],
  ["a path to the parent folder", "../ads"],
  ["40 emoji", "\u{1F600}".repeat(40)],
] as const

export const WINDOWS_DEVICES = [
  ...["con", "prn", "aux", "nul"],
  ...Array.from({ length: 10 }, (_, digit) => `com${digit}`),
  ...Array.from({ length: 10 }, (_, digit) => `lpt${digit}`),
]

/** The list of valid versions that semver.org links to, next to its regular expression. */
export const SEMVER_VALID = [
  "0.0.4",
  "1.2.3",
  "10.20.30",
  "1.1.2-prerelease+meta",
  "1.1.2+meta",
  "1.1.2+meta-valid",
  "1.0.0-alpha",
  "1.0.0-beta",
  "1.0.0-alpha.beta",
  "1.0.0-alpha.beta.1",
  "1.0.0-alpha.1",
  "1.0.0-alpha0.valid",
  "1.0.0-alpha.0valid",
  "1.0.0-alpha-a.b-c-somethinglong+build.1-aef.1-its-okay",
  "1.0.0-rc.1+build.1",
  "2.0.0-rc.1+build.123",
  "1.2.3-beta",
  "10.2.3-DEV-SNAPSHOT",
  "1.2.3-SNAPSHOT-123",
  "1.0.0",
  "2.0.0",
  "1.1.7",
  "2.0.0+build.1848",
  "2.0.1-alpha.1227",
  "1.0.0-alpha+beta",
  "1.2.3----RC-SNAPSHOT.12.9.1--.12+788",
  "1.2.3----R-S.12.9.1--.12+meta",
  "1.2.3----RC-SNAPSHOT.12.9.1--.12",
  "1.0.0+0.build.1-rc.10000aaa-kk-0.1",
  "99999999999999999999999.999999999999999999.99999999999999999",
  "1.0.0-0A.is.legal",
]

/** The invalid versions of the same list, then the ones that lenient libraries accept. */
export const NOT_SEMVER = [
  "1",
  "1.2",
  "1.2.3-0123",
  "1.2.3-0123.0123",
  "1.1.2+.123",
  "+invalid",
  "-invalid",
  "-invalid+invalid",
  "-invalid.01",
  "alpha",
  "alpha.beta",
  "alpha.beta.1",
  "alpha.1",
  "alpha+beta",
  "alpha_beta",
  "alpha.",
  "alpha..",
  "beta",
  "1.0.0-alpha_beta",
  "-alpha.",
  "1.0.0-alpha..",
  "1.0.0-alpha..1",
  "1.0.0-alpha...1",
  "1.0.0-alpha....1",
  "1.0.0-alpha.....1",
  "1.0.0-alpha......1",
  "1.0.0-alpha.......1",
  "01.1.1",
  "1.01.1",
  "1.1.01",
  "1.2.3.DEV",
  "1.2-SNAPSHOT",
  "1.2.31.2.3----RC-SNAPSHOT.12.09.1--..12+788",
  "1.2-RC-SNAPSHOT",
  "-1.0.3-gamma+b7718",
  "+justmeta",
  "9.8.7+meta+meta",
  "9.8.7-whatever+meta+meta",
  "99999999999999999999999.999999999999999999.99999999999999999----RC-SNAPSHOT.12.09.1--------------------------------..12",
  "",
  "v1.0.0",
  "=1.0.0",
  " 1.0.0",
  "1.0.0 ",
  "1.0.0\n",
  "1.0.0-",
  "1.0.0+",
  "1.0.0-\u00E9",
  "\u0661.0.0",
]

export const DESCRIPTIONS = [
  ["one character", "a"],
  ["280 characters", "a".repeat(280)],
  ["280 emoji", "\u{1F600}".repeat(280)],
  [
    "accents and punctuation",
    "Conte\u00FAdo: \u201Cads\u201D, #1 & 50% {more}",
  ],
  ["a composed and a decomposed accent", "\u00E9 e\u0301"],
  ["text from right to left", "\u05E9\u05DC\u05D5\u05DD \u200Fabc"],
  ["an emoji with zero-width joiners", "\u{1F469}\u200D\u{1F4BB}"],
  ["the neighbours of the line separators", "a\u2027b\u202Fc"],
  ["the neighbours of the isolates", "a\u2065b\u206Ac"],
  ["the neighbours of the control characters", " ~\u00A0"],
] as const

const LINE_BREAK =
  'has a line break: keep it on one line (in YAML, use ">-" instead of ">" or "|")'
const DOES_NOT_SHOW =
  "has a character that does not show, such as a control character"

export const NOT_DESCRIPTIONS = [
  ["empty", "", "is empty: write it or remove the field"],
  ["281 characters", "a".repeat(281), "has more than 280 characters"],
  ["281 emoji", "\u{1F600}".repeat(281), "has more than 280 characters"],
  ["a line feed", "a\nb", LINE_BREAK],
  ["a line feed at the end", "a\n", LINE_BREAK],
  ["a carriage return", "a\rb", LINE_BREAK],
  ["U+2028", "a\u2028b", LINE_BREAK],
  ["U+2029", "a\u2029b", LINE_BREAK],
  ["a tab", "a\tb", DOES_NOT_SHOW],
  ["NUL", "a\0b", DOES_NOT_SHOW],
  ["the escape character", "a\u001B[2Jb", DOES_NOT_SHOW],
  ["U+001F", "a\u001Fb", DOES_NOT_SHOW],
  ["U+007F", "a\u007Fb", DOES_NOT_SHOW],
  ["NEL, U+0085", "a\u0085b", DOES_NOT_SHOW],
  ["U+009F", "a\u009Fb", DOES_NOT_SHOW],
  ["U+202A", "a\u202Ab", DOES_NOT_SHOW],
  ["U+202E", "a\u202Eb", DOES_NOT_SHOW],
  ["U+2066", "a\u2066b", DOES_NOT_SHOW],
  ["U+2069", "a\u2069b", DOES_NOT_SHOW],
] as const

export const MODELS = [
  ["one letter", "a"],
  ["one digit", "7"],
  ["a provider and a name", "example/large-1"],
  ["a tag", "example/large:latest"],
  ["every character that it can have", "Az09._:/@~-"],
  ["an at sign at the start", "@example/large-1"],
  ["a tilde at the start", "~example/large-latest"],
  ["a word that YAML 1.1 converts", "no"],
  ["a number", "4.1"],
  ["200 characters", "a".repeat(200)],
] as const

export const NOT_MODELS = [
  ["empty", ""],
  ["a space", "example large"],
  ["a space at the end", "example "],
  ["a line break at the end", "example\n"],
  ["a slash at the start", "/example"],
  ["a dot at the start", "../example"],
  ["a hyphen at the start", "-example"],
  ["an accent", "\u00E9xample"],
  ["a digit that is not ASCII", "example-\u0661"],
  ["a comma", "example,other"],
  ["a terminal command", "a\u001B[2J"],
] as const

export const LONE_SURROGATES = [
  ["a high surrogate", "a\uD800b", DOES_NOT_SHOW],
  ["a low surrogate", "a\uDFFFb", DOES_NOT_SHOW],
  ["a pair in the wrong order", "\uDE00\uD83D", DOES_NOT_SHOW],
] as const
