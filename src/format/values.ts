import { isAlias, isMap, isScalar, isSeq, type Scalar } from "yaml"
import type { Check } from "./fields.ts"
import type { Field, ManifestReader } from "./manifest-yaml.ts"
import { quote } from "./text.ts"
import { isDisputedText } from "./yaml-disputes.ts"

const INTEGER = /^(?:0|[1-9][0-9]*)$/

/** The source of a plain value, or undefined when it is in quotes or is not a scalar. */
function plainSource(value: Field["value"]): string | undefined {
  return isScalar(value) && value.type === "PLAIN" ? value.source : undefined
}

/** The source of an integer, or undefined: `1.0`, `0x1` and `"1"` are not the digit 1. */
export function integerSource(value: Field["value"]): string | undefined {
  const source = plainSource(value)
  return source !== undefined && INTEGER.test(source) ? source : undefined
}

/** Why a number, a boolean or a date does not work as text, and what to write instead. */
function notText(name: string, value: Scalar, check: Check): string {
  const source = value.source ?? ""
  const is = `must be text, and YAML reads ${source} as a ${typeof value.value}`
  if (name === "version" && /^\d+(?:\.\d+)?$/.test(source)) {
    const numbers = source.replace(/\b0+(?=\d)/g, "").split(".")
    return `${is}: write ${[...numbers, "0", "0"].slice(0, 3).join(".")}`
  }
  return check(source) ?? `${is}: write ${quote(source)}, with quotes`
}

function wrongText(
  text: string,
  { tag, type }: Scalar,
  check: Check,
): string | undefined {
  const wrong = check(text)
  // plainYaml() has already refused the tag.
  if (wrong || tag || type !== "PLAIN" || !isDisputedText(text)) return wrong
  return `is not text for every YAML reader: write ${quote(text)}, with quotes`
}

/** The text, when nothing is wrong with it. */
export function readText(
  reader: ManifestReader,
  name: string,
  { line, value }: Field,
  check: Check,
): string | undefined {
  // plainYaml() has already refused the alias.
  if (isAlias(value)) return undefined
  if (!isScalar(value) || value.value === null) {
    const is = isMap(value) || isSeq(value) ? "must be text" : "is empty"
    reader.add(`${name} ${is}`, line)
    return undefined
  }
  const text = typeof value.value === "string" ? value.value : undefined
  const wrong =
    text === undefined
      ? notText(name, value, check)
      : wrongText(text, value, check)
  if (wrong) reader.add(`${name} ${wrong}`, line)
  return wrong ? undefined : text
}

/** Only the two words that every version of YAML reads as a boolean, in the form that JSON has. */
export function readBoolean(
  reader: ManifestReader,
  name: string,
  { line, value }: Field,
): boolean | undefined {
  const source = plainSource(value)
  if (source === "true" || source === "false") return source === "true"
  reader.add(
    `${name} must be true or false, in lowercase and without quotes`,
    line,
  )
  return undefined
}

/** An integer from 1 to `max`, in the only form that every version of YAML reads as the same number. */
export function readInteger(
  reader: ManifestReader,
  name: string,
  { line, value }: Field,
  max: number,
): number | undefined {
  const number = Number(integerSource(value))
  if (number >= 1 && number <= max) return number
  reader.add(
    `${name} must be a whole number from 1 to ${max}, with only digits and no quotes`,
    line,
  )
  return undefined
}
