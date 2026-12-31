import type { Format } from "./limits.ts"
import type { Wrong } from "./problem.ts"
import { codePoint } from "./text.ts"

/** Some YAML readers refuse it, and others join two of them into one character. */
const SURROGATE_ESCAPE = /(?<!\\)(?:\\\\)*\\(?:u|U0000)[dD][89a-fA-F]/
/** YAML 1.2 added it for JSON, and the readers of YAML 1.1 refuse the file. */
const ESCAPED_SLASH = /(?<!\\)(?:\\\\)*\\\//
/** For YAML, the empty line after a backslash is a line break. The library reads a space. */
const ESCAPED_EMPTY_LINE = /(?<!\\)(?:\\\\)*\\\n *\n/
/** The library takes an escaped quote for the closing one when the text ends there. */
const CLOSED = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')$/s
/** The library drops the spaces of the last lines, and other readers keep them. */
const BLOCK_INDENTATION = /^[|>][-+]?[1-9]/
/** Some YAML readers end the line at U+2028 and U+2029, and refuse the others. */
const CHARACTER = /[\t\u2028\u2029\uFEFF\uFFFE\uFFFF]/

type Dispute = Wrong & { readonly index: number }

export const UNCLOSED_QUOTE: Wrong = {
  code: "yaml-syntax",
  message: "has a quote that opens on this line or above it, and never closes",
}

/** The types of YAML 1.1 that YAML 1.2 reads as text. Many readers still follow the older version. */
const YAML_1_1: readonly RegExp[] = [
  /^(?:y|n|yes|no|on|off|=|<<)$/i,
  /^\d{4}-\d{1,2}-\d{1,2}(?:(?:t| +)\d{1,2}:\d{2}:\d{2}(?:\.\d*)? *(?:z|[-+]\d{1,2}(?::?\d{2})?)?)?$/i,
  /^[-+]?(?:0b[01_]+|0o[0-7_]+|0x[\da-f_]+)$/i,
  /^[-+]?\d[\d_]*(?::[0-5]?\d)+(?:\.[\d_]*)?$/,
  /^[-+]?(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:e[-+]?\d+)?$/i,
]

export function disputedCharacter(text: string): Dispute | undefined {
  const found = CHARACTER.exec(text)
  if (!found) return undefined
  const [char] = found
  const { index } = found
  return char === "\t"
    ? { index, code: "yaml-tab", message: "has a tab: use spaces" }
    : {
        index,
        code: "yaml-dispute",
        message: `has the character U+${codePoint(char)}: YAML readers do not agree on it`,
      }
}

/** What is wrong with a value as it is written in the file, when YAML readers do not agree on it. */
export function disputedSource(
  source: string,
  format: Format,
): Wrong | undefined {
  if (!/^["']/.test(source)) {
    return BLOCK_INDENTATION.test(source)
      ? dispute(
          "has a block of text with an indentation number: write it on one line",
        )
      : undefined
  }
  if (!CLOSED.test(source)) return UNCLOSED_QUOTE
  if (source.startsWith("'")) return undefined
  if (SURROGATE_ESCAPE.test(source)) {
    return dispute(
      "has a surrogate escape, such as \\uD83D: write the character itself",
    )
  }
  if (format !== 1 && ESCAPED_SLASH.test(source)) {
    return dispute(
      "has a backslash before a slash, and not every YAML reader accepts it: write only the slash",
    )
  }
  return ESCAPED_EMPTY_LINE.test(source)
    ? dispute("has an empty line after a backslash: remove one of the two")
    : undefined
}

export function dispute(message: string): Wrong {
  return { code: "yaml-dispute", message }
}

/** Whether a plain text is a boolean, a date or a number for readers of YAML 1.1. */
export function isDisputedText(text: string): boolean {
  return YAML_1_1.some((type) => type.test(text))
}
