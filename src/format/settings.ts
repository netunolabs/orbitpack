import { isMap } from "yaml"
import { FILES, MODEL } from "./fields.ts"
import { MAX_DEADLINE_MS, MAX_STEPS } from "./limits.ts"
import { readBoolean, readInteger, readText } from "./values.ts"
import type { Field, Shape, YamlReader } from "./yaml-reader.ts"

/** What an agent asks to do besides talking. It is a request, and not a permission. */
export type Capabilities = {
  /** `read`: read, list and search files. `write`: also create, change and delete them. */
  readonly files?: "read" | "write"
  /** Run commands, which also write files. */
  readonly shell?: boolean
}

/** When to stop the agent. Each one is a request, and the host may set a lower one. */
export type Limits = {
  /** How many times the model may answer in one turn. */
  readonly steps?: number
  /** How long one turn may run, in milliseconds. Format 3 only. */
  readonly turnMs?: number
  /** How long one command of the shell may run, in milliseconds. */
  readonly commandMs?: number
}

/** What an agent asks for. A field that the files do not have is not here. */
export type AgentSettings = {
  /** The model to use when the caller picks no other one. `model` in format 2. */
  readonly defaultModel?: string
  readonly capabilities?: Capabilities
  readonly limits?: Limits
}

/** How a format writes the fields of an agent, which this library names in one way. */
export type Words = {
  readonly format: 2 | 3
  readonly defaultModel: string
  readonly limits: Readonly<Record<keyof Limits, string | undefined>>
}

export const WORDS_2: Words = {
  format: 2,
  defaultModel: "model",
  limits: {
    steps: "maxSteps",
    turnMs: undefined,
    commandMs: "commandDeadlineMs",
  },
}

export const WORDS_3: Words = {
  format: 3,
  defaultModel: "default_model",
  limits: { steps: "steps", turnMs: "turn_ms", commandMs: "command_ms" },
}

const MAXIMA: Readonly<Record<keyof Limits, number>> = {
  steps: MAX_STEPS,
  turnMs: MAX_DEADLINE_MS,
  commandMs: MAX_DEADLINE_MS,
}

/** In format 3, the names of format 2 and the camelCase ones point to the right one. */
const RENAMED_LIMITS = new Map([
  ["maxSteps", "steps"],
  ["turnMs", "turn_ms"],
  ["commandMs", "command_ms"],
  ["commandDeadlineMs", "command_ms"],
])

/** The limits by the names that a format gives them. */
export function namedLimits(
  limits: Limits,
  words: Words,
): Record<string, number> {
  const named: Record<string, number> = {}
  for (const [key, word] of Object.entries(words.limits)) {
    const value = limits[key as keyof Limits]
    if (word && value !== undefined) named[word] = value
  }
  return named
}

type Fields = ReadonlyMap<string, Field>

function fieldsOf(
  reader: YamlReader,
  { line, value }: Field,
  shape: Shape & { readonly example: string },
): Fields {
  if (isMap(value)) return reader.fields(value, shape)
  const { in: name, example } = shape
  const message = `${name} must be a list of fields, such as \`${example}\``
  reader.add("wrong-type", message, line)
  return new Map()
}

export function readModel(
  reader: YamlReader,
  words: Words,
  fields: Fields,
): string | undefined {
  const name = words.defaultModel
  const field = fields.get(name)
  return field && readText(reader, name, field, MODEL)
}

export function readCapabilities(
  reader: YamlReader,
  words: Words,
  field: Field,
): Capabilities {
  const fields = fieldsOf(reader, field, {
    fields: ["files", "shell"],
    of: `capabilities in format ${words.format}`,
    in: "capabilities",
    example: "files: read",
  })
  const filesField = fields.get("files")
  const files = filesField && readText(reader, "files", filesField, FILES)
  const shellField = fields.get("shell")
  const shell = shellField && readBoolean(reader, "shell", shellField)
  if (files === "read" && shell) {
    reader.add(
      "shell-needs-write",
      "files is read and shell is true, but a shell also writes: change files to write, or remove shell",
      filesField?.line,
    )
  }
  return {
    ...((files === "read" || files === "write") && { files }),
    ...(shell !== undefined && { shell }),
  }
}

export function readLimits(
  reader: YamlReader,
  words: Words,
  field: Field,
): Limits {
  const named = Object.entries(words.limits).flatMap(([key, name]) =>
    name ? [[key as keyof Limits, name] as const] : [],
  )
  const fields = fieldsOf(reader, field, {
    fields: named.map(([, name]) => name),
    of: `limits in format ${words.format}`,
    in: "limits",
    example: `${words.limits.steps}: 40`,
    ...(words.format === 3 && { renamed: RENAMED_LIMITS }),
  })
  const limits: Partial<Record<keyof Limits, number>> = {}
  for (const [key, name] of named) {
    const limit = fields.get(name)
    const value = limit && readInteger(reader, name, limit, MAXIMA[key])
    if (value !== undefined) limits[key] = value
  }
  return limits
}
