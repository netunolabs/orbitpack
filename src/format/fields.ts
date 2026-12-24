import {
  MAX_DESCRIPTION_CHARS,
  MAX_MODEL_CHARS,
  MAX_SLUG_CHARS,
  MAX_VERSION_CHARS,
} from "./limits.ts"
import { quote } from "./text.ts"

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/
/** The expression that semver.org suggests, as it is there. */
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/
const MODEL = /^[A-Za-z0-9@~][A-Za-z0-9._:/@~-]*$/
const LINE_BREAK = /[\n\r\u2028\u2029]/
const NOT_PLAIN = /[\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069]/u

/** Each check returns what is wrong with the value, to follow the name of the field. */
export type Check = (value: string) => string | undefined

export const checkSlug: Check = (value) => {
  if ([...value].length > MAX_SLUG_CHARS) {
    return `${quote(value)} has more than ${MAX_SLUG_CHARS} characters`
  }
  if (!SLUG.test(value)) {
    return `${quote(value)} is not a slug: use lowercase letters, digits and single hyphens, such as "social-media"`
  }
  return WINDOWS_DEVICE.test(value)
    ? `${quote(value)} is a name that Windows reserves`
    : undefined
}

export const checkVersion: Check = (value) => {
  if ([...value].length > MAX_VERSION_CHARS) {
    return `has more than ${MAX_VERSION_CHARS} characters`
  }
  return SEMVER.test(value)
    ? undefined
    : `${quote(value)} is not a full SemVer version, such as "1.0.0"`
}

export const checkDescription: Check = (value) => {
  if (value === "") return "is empty: write it or remove the field"
  if (LINE_BREAK.test(value)) {
    return 'has a line break: keep it on one line (in YAML, use ">-" instead of ">" or "|")'
  }
  if (NOT_PLAIN.test(value)) {
    return "has a character that does not show, such as a control character"
  }
  return [...value].length > MAX_DESCRIPTION_CHARS
    ? `has more than ${MAX_DESCRIPTION_CHARS} characters`
    : undefined
}

export const checkModel: Check = (value) => {
  if ([...value].length > MAX_MODEL_CHARS) {
    return `has more than ${MAX_MODEL_CHARS} characters`
  }
  return MODEL.test(value)
    ? undefined
    : `${quote(value)} is not a model id, such as "example/large-1": use letters, digits and . _ : / @ ~ - and start with a letter, a digit, @ or ~`
}

export const checkFiles: Check = (value) =>
  value === "read" || value === "write"
    ? undefined
    : `must be read or write, not ${quote(value)}`
