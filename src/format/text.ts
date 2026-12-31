import { invalid, type Result, valid } from "./problem.ts"

const BYTE_ORDER_MARK = "\uFEFF"
const FORBIDDEN_CONTROL = /[^\P{Cc}\t\n\r]/u
/** What can move the cursor, hide or reorder text in a terminal, and `##`, which starts commands such as `##vso[` in CI logs. */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]|#(?=#)/gu
const MAX_QUOTED_CHARS = 80

export function codePoint(char: string): string {
  const code = char.codePointAt(0) ?? 0
  return code.toString(16).toUpperCase().padStart(4, "0")
}

export function escapeText(text: string): string {
  return text.replace(UNSAFE, (char) => `\\u{${codePoint(char)}}`)
}

export function shorten(text: string, maxChars: number): string {
  const chars = [...text]
  return chars.length > maxChars
    ? `${chars.slice(0, maxChars).join("")}…`
    : text
}

/** Text that comes from a pack, made safe to print inside a message. */
export function quote(text: string): string {
  return `"${escapeText(shorten(text, MAX_QUOTED_CHARS))}"`
}

export function decodeText(path: string, bytes: Uint8Array): Result<string> {
  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    )
  } catch {
    return invalid({ code: "not-utf8", path, message: "is not valid UTF-8" })
  }
  if (text.startsWith(BYTE_ORDER_MARK)) {
    return invalid({
      code: "byte-order-mark",
      path,
      line: 1,
      message: "starts with a byte order mark: save it as plain UTF-8",
    })
  }
  const control = FORBIDDEN_CONTROL.exec(text)
  if (control) {
    const line = text.slice(0, control.index).split("\n").length
    const message = `has the control character U+${codePoint(control[0])}`
    return invalid({ code: "control-character", path, line, message })
  }
  return valid(text)
}
