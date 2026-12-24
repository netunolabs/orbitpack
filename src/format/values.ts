import { isAlias, isMap, isScalar, isSeq, type Scalar } from "yaml"
import type { Rule } from "./fields.ts"
import type { Wrong } from "./problem.ts"
import { quote } from "./text.ts"
import { dispute, isDisputedText } from "./yaml-disputes.ts"
import type { Field, YamlReader } from "./yaml-reader.ts"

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

function checked(rule: Rule, text: string): Wrong | undefined {
  const message = rule.check(text)
  return message === undefined ? undefined : { code: rule.code, message }
}

/** Why a number, a boolean or a date does not work as text, and what to write instead. */
function notText(name: string, value: Scalar, rule: Rule): Wrong {
  const source = value.source ?? ""
  const is = `must be text, and YAML reads ${source} as a ${typeof value.value}`
  if (name === "version" && /^\d+(?:\.\d+)?$/.test(source)) {
    const numbers = source.replace(/\b0+(?=\d)/g, "").split(".")
    const fixed = [...numbers, "0", "0"].slice(0, 3).join(".")
    return { code: "wrong-type", message: `${is}: write ${fixed}` }
  }
  return (
    checked(rule, source) ?? {
      code: "wrong-type",
      message: `${is}: write ${quote(source)}, with quotes`,
    }
  )
}

function wrongText(
  text: string,
  { tag, type }: Scalar,
  rule: Rule,
): Wrong | undefined {
  const wrong = checked(rule, text)
  // plainYaml() has already refused the tag.
  if (wrong || tag || type !== "PLAIN" || !isDisputedText(text)) return wrong
  return dispute(
    `is not text for every YAML reader: write ${quote(text)}, with quotes`,
  )
}

/** The text, when nothing is wrong with it. */
export function readText(
  reader: YamlReader,
  name: string,
  { line, value }: Field,
  rule: Rule,
): string | undefined {
  // plainYaml() has already refused the alias.
  if (isAlias(value)) return undefined
  if (!isScalar(value) || value.value === null) {
    const isCollection = isMap(value) || isSeq(value)
    if (isCollection) reader.add("wrong-type", `${name} must be text`, line)
    else reader.add("empty-value", `${name} is empty`, line)
    return undefined
  }
  const text = typeof value.value === "string" ? value.value : undefined
  const wrong =
    text === undefined
      ? notText(name, value, rule)
      : wrongText(text, value, rule)
  if (wrong) reader.add(wrong.code, `${name} ${wrong.message}`, line)
  return wrong ? undefined : text
}

/** Only the two words that every version of YAML reads as a boolean, in the form that JSON has. */
export function readBoolean(
  reader: YamlReader,
  name: string,
  { line, value }: Field,
): boolean | undefined {
  const source = plainSource(value)
  if (source === "true" || source === "false") return source === "true"
  reader.add(
    "wrong-type",
    `${name} must be true or false, in lowercase and without quotes`,
    line,
  )
  return undefined
}

/** An integer from 1 to `max`, in the only form that every version of YAML reads as the same number. */
export function readInteger(
  reader: YamlReader,
  name: string,
  { line, value }: Field,
  max: number,
): number | undefined {
  const source = integerSource(value)
  const number = Number(source)
  if (number >= 1 && number <= max) return number
  const code =
    source === undefined
      ? "wrong-type"
      : number > max
        ? "limit-too-high"
        : "limit-too-low"
  reader.add(
    code,
    `${name} must be a whole number from 1 to ${max}, with only digits and no quotes`,
    line,
  )
  return undefined
}
