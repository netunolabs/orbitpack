type Ranges = readonly (readonly [from: number, to: number])[]

// Numbers, and not regular expressions: WebKit reads some pairs of characters over U+F800 as only one.
const SPACE: Ranges = [
  [0x9, 0xd],
  [0x20, 0x20],
  [0x85, 0x85],
  [0xa0, 0xa0],
  [0x1680, 0x1680],
  [0x2000, 0x200a],
  [0x2028, 0x2029],
  [0x202f, 0x202f],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
]
const HIDDEN: Ranges = [
  [0xad, 0xad],
  [0x34f, 0x34f],
  [0x61c, 0x61c],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0x2800, 0x2800],
  [0x3164, 0x3164],
  [0xfdd0, 0xfdef],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff0, 0xfffc],
  [0x13430, 0x13442],
  [0x16fe4, 0x16fe4],
  [0x1bca0, 0x1bca3],
  [0x1d159, 0x1d159],
  [0x1d173, 0x1d17a],
  [0xe0000, 0xe0fff],
]
const SYMBOL: Ranges = [
  [0xa9, 0xa9],
  [0xae, 0xae],
  [0x203c, 0x203c],
  [0x2049, 0x2049],
  [0x2100, 0x2bff],
  [0x3030, 0x3030],
  [0x303d, 0x303d],
  [0x3297, 0x3297],
  [0x3299, 0x3299],
  [0x1f000, 0x1fffd],
]
const HAN: Ranges = [
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xf900, 0xfaff],
  [0x20000, 0x3fffd],
]
const KEY: Ranges = [
  [0x23, 0x23],
  [0x2a, 0x2a],
  [0x30, 0x39],
]

/** The hidden characters that a script or an emoji needs, and what each one comes directly after. */
const NEEDED: readonly { readonly hidden: Ranges; readonly after: Ranges }[] = [
  {
    hidden: [[0x200c, 0x200d]],
    after: [
      [0x600, 0xdff],
      [0x1780, 0x18af],
    ],
  },
  {
    hidden: [[0x200b, 0x200b]],
    after: [
      [0xe00, 0xeff],
      [0x1000, 0x109f],
      [0x1780, 0x17ff],
    ],
  },
  { hidden: [[0x180b, 0x180f]], after: [[0x1820, 0x18aa]] },
  {
    hidden: [
      [0xfe00, 0xfe02],
      [0xe0100, 0xe01ef],
    ],
    after: HAN,
  },
  { hidden: [[0xfe0e, 0xfe0f]], after: SYMBOL },
]
const JOINER = 0x200d
const EMOJI_SELECTOR = 0xfe0f
const KEYCAP = 0x20e3

/** Beyond the ends of the text there is no character, and `code` is undefined. */
function isIn(ranges: Ranges, code: number | undefined): boolean {
  return (
    code !== undefined &&
    ranges.some(([from, to]) => code >= from && code <= to)
  )
}

function isHidden(code: number): boolean {
  // The last two of each plane are noncharacters.
  return isIn(HIDDEN, code) || (code & 0xfffe) === 0xfffe
}

function codesOf(text: string): number[] {
  return Array.from(text, (char) => char.codePointAt(0) ?? 0)
}

function isNeeded(codes: readonly number[], at: number): boolean {
  const [code, before, next] = [codes[at], codes[at - 1], codes[at + 1]]
  if (
    NEEDED.some(
      ({ hidden, after }) => isIn(hidden, code) && isIn(after, before),
    )
  )
    return true
  if (code === EMOJI_SELECTOR) return isIn(KEY, before) && next === KEYCAP
  if (code !== JOINER || !isIn(SYMBOL, next)) return false
  const joined = before === EMOJI_SELECTOR ? codes[at - 2] : before
  return isIn(SYMBOL, joined)
}

/** Whether a person sees something: white space and hidden characters are not enough. */
export function isVisible(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (!isIn(SPACE, code) && !isHidden(code)) return true
  }
  return false
}

/** The first hidden character that nothing around it needs. */
export function hiddenCharacter(text: string): string | undefined {
  const codes = codesOf(text)
  const found = codes.find((code, at) => isHidden(code) && !isNeeded(codes, at))
  return found === undefined ? undefined : String.fromCodePoint(found)
}

export function hasSpaceAtAnEnd(text: string): boolean {
  const codes = codesOf(text)
  return isIn(SPACE, codes[0]) || isIn(SPACE, codes.at(-1))
}
