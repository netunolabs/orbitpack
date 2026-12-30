import {
  MAX_DESCRIPTION_CHARS,
  MAX_MODEL_CHARS,
  MAX_NAME_CHARS,
  MAX_SLUG_CHARS,
  MAX_VERSION_CHARS,
} from "./limits.ts"
import type { ProblemCode } from "./problem.ts"
import { codePoint, quote } from "./text.ts"
import { hasSpaceAtAnEnd, hiddenCharacter, isVisible } from "./visible.ts"

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/
/** The expression that semver.org suggests, as it is there. */
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/
const MODEL_PATTERN = /^[A-Za-z0-9@~][A-Za-z0-9._:/@~-]*$/
const LINE_BREAK = /[\n\r\u2028\u2029]/
const NOT_PLAIN = /[\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069]/u

const NOTHING_SHOWS = "has only spaces or characters that do not show"

/** A rule of a text field. `check` says what is wrong with the value, to follow the name of the field. */
export type Rule = {
  readonly code: ProblemCode
  readonly check: (value: string) => string | undefined
}

export const SLUG: Rule = {
  code: "bad-slug",
  check: (value) => {
    if ([...value].length > MAX_SLUG_CHARS) {
      return `${quote(value)} has more than ${MAX_SLUG_CHARS} characters`
    }
    if (!SLUG_PATTERN.test(value)) {
      return `${quote(value)} is not a slug: use lowercase letters, digits and single hyphens, such as "social-media"`
    }
    return WINDOWS_DEVICE.test(value)
      ? `${quote(value)} is a name that Windows reserves`
      : undefined
  },
}

export const VERSION: Rule = {
  code: "bad-version",
  check: (value) => {
    if ([...value].length > MAX_VERSION_CHARS) {
      return `has more than ${MAX_VERSION_CHARS} characters`
    }
    return SEMVER.test(value)
      ? undefined
      : `${quote(value)} is not a full SemVer version, such as "1.0.0"`
  },
}

function oneLine(value: string, maxChars: number): string | undefined {
  if (LINE_BREAK.test(value)) {
    return 'has a line break: keep it on one line (in YAML, use ">-" instead of ">" or "|")'
  }
  if (NOT_PLAIN.test(value)) {
    return "has a character that does not show, such as a control character"
  }
  return [...value].length > maxChars
    ? `has more than ${maxChars} characters`
    : undefined
}

export const DESCRIPTION: Rule = {
  code: "bad-description",
  check: (value) =>
    value === ""
      ? "is empty: write it or remove the field"
      : oneLine(value, MAX_DESCRIPTION_CHARS),
}

/** The description of formats 1 and 2 may be blank, and in format 3 a person has to see something. */
export const DESCRIPTION_3: Rule = {
  code: "bad-description",
  check: (value) =>
    value === "" || isVisible(value)
      ? DESCRIPTION.check(value)
      : `${NOTHING_SHOWS}: write it or remove the field`,
}

export const NAME: Rule = {
  code: "bad-name",
  check: (value) => {
    const write = "write the name of the job, such as Copywriter"
    if (value === "") return `is empty: ${write}`
    if (!isVisible(value)) return `${NOTHING_SHOWS}: ${write}`
    const wrong = oneLine(value, MAX_NAME_CHARS)
    if (wrong) return wrong
    if (hasSpaceAtAnEnd(value)) return "starts or ends with a space: remove it"
    const hidden = hiddenCharacter(value)
    return hidden
      ? `has the character U+${codePoint(hidden)}, which does not show here: remove it`
      : undefined
  },
}

export const MODEL: Rule = {
  code: "bad-model",
  check: (value) => {
    if ([...value].length > MAX_MODEL_CHARS) {
      return `has more than ${MAX_MODEL_CHARS} characters`
    }
    return MODEL_PATTERN.test(value)
      ? undefined
      : `${quote(value)} is not a model id, such as "example/large-1": use letters, digits and . _ : / @ ~ - and start with a letter, a digit, @ or ~`
  },
}

export const FILES: Rule = {
  code: "bad-capability",
  check: (value) =>
    value === "read" || value === "write"
      ? undefined
      : `must be read or write, not ${quote(value)}`,
}
