import { isAlias, isMap, isScalar, isSeq } from "yaml"
import { checkDescription, checkSlug, checkVersion } from "./fields.ts"
import { FORMAT, MAX_MANIFEST_BYTES } from "./limits.ts"
import { type Field, MANIFEST_PATH, ManifestReader } from "./manifest-yaml.ts"
import type { Problem } from "./problem.ts"
import { decodeText, quote } from "./text.ts"

export type Manifest = {
  readonly format: typeof FORMAT
  readonly name: string
  readonly version: string
  readonly description?: string
  readonly agents: readonly string[]
}

export type ManifestReading = {
  /** Only when the manifest has no problem. */
  readonly manifest?: Manifest
  /** The slugs in the list and their lines. Missing when the list cannot be read. */
  readonly agents?: ReadonlyMap<string, number>
  readonly problems: readonly Problem[]
  /** The pack declares another format: no other rule applies to it. */
  readonly unknownFormat: boolean
}

const REQUIRED = ["format", "name", "version", "agents"]
const INTEGER = /^(?:0|[1-9][0-9]*)$/

/** The source of an integer, or undefined: `1.0`, `0x1` and `"1"` are not the digit 1. */
function integerSource(value: unknown): string | undefined {
  if (!isScalar(value) || value.type !== "PLAIN") return undefined
  const source = value.source ?? ""
  return INTEGER.test(source) ? source : undefined
}

function checkFormat(reader: ManifestReader, field: Field): boolean {
  const source = integerSource(field.value)
  if (source === undefined) {
    reader.add(`format must be ${FORMAT}, without quotes`, field.line)
    return true
  }
  if (source === String(FORMAT)) return true
  reader.add(
    `format ${source} is not supported by this version of orbitpack, which reads format ${FORMAT}`,
    field.line,
  )
  return false
}

function readText(
  reader: ManifestReader,
  name: string,
  { line, value }: Field,
): string | undefined {
  // plainYaml() has already refused the alias.
  if (isAlias(value)) return undefined
  if (!isScalar(value) || value.value === null) {
    const is = isMap(value) || isSeq(value) ? "must be text" : "is empty"
    reader.add(`${name} ${is}`, line)
    return undefined
  }
  if (typeof value.value === "string") return value.value
  const source = value.source ?? ""
  const example =
    name === "version" && /^\d+(?:\.\d+)?$/.test(source)
      ? `write ${[...source.split("."), "0", "0"].slice(0, 3).join(".")}`
      : `write "${source}", with quotes`
  reader.add(
    `${name} must be text, and YAML reads ${source} as a ${typeof value.value}: ${example}`,
    line,
  )
  return undefined
}

function readField(
  reader: ManifestReader,
  fields: ReadonlyMap<string, Field>,
  name: string,
  check: (value: string) => string | undefined,
): string | undefined {
  const field = fields.get(name)
  if (!field) return undefined
  const value = readText(reader, name, field)
  if (value === undefined) return undefined
  const wrong = check(value)
  if (wrong) reader.add(`${name} ${wrong}`, field.line)
  return value
}

function readAgents(
  reader: ManifestReader,
  field: Field | undefined,
): Map<string, number> | undefined {
  if (!field) return undefined
  if (!isSeq(field.value)) {
    reader.add("agents must be a list of slugs", field.line)
    return undefined
  }
  if (field.value.items.length === 0) {
    reader.add("agents must have at least one agent", field.line)
    return undefined
  }
  const agents = new Map<string, number>()
  for (const item of field.value.items) {
    const line = reader.line(item)
    const slug = readText(reader, "agent", { line, value: item })
    if (slug === undefined) continue
    const wrong = checkSlug(slug)
    if (wrong) reader.add(`agent ${wrong}`, line)
    else if (agents.has(slug)) {
      reader.add(`agent ${quote(slug)} is in the list more than once`, line)
    } else agents.set(slug, line)
  }
  return agents
}

function readFields(reader: ManifestReader): ManifestReading {
  const { problems } = reader
  const root = reader.root()
  if (!root) return { problems, unknownFormat: false }

  const formatPair = root.items.find(
    ({ key }) => isScalar(key) && key.value === "format",
  )
  if (formatPair) {
    const line = reader.line(formatPair.key)
    if (!checkFormat(reader, { line, value: formatPair.value })) {
      return { problems, unknownFormat: true }
    }
  }

  reader.plainYaml()
  const fields = reader.fields(root)
  for (const name of REQUIRED) {
    if (!fields.has(name)) reader.add(`${name} is missing`)
  }
  const name = readField(reader, fields, "name", checkSlug)
  const version = readField(reader, fields, "version", checkVersion)
  const description = readField(reader, fields, "description", checkDescription)
  const agents = readAgents(reader, fields.get("agents"))
  if (problems.length > 0 || !name || !version || !agents) {
    return { problems, unknownFormat: false, ...(agents && { agents }) }
  }
  const manifest: Manifest = {
    format: FORMAT,
    name,
    version,
    ...(description !== undefined && { description }),
    agents: [...agents.keys()],
  }
  return { manifest, agents, problems, unknownFormat: false }
}

export function readManifest(bytes: Uint8Array): ManifestReading {
  const path = MANIFEST_PATH
  const unreadable = (...problems: readonly Problem[]): ManifestReading => ({
    problems,
    unknownFormat: false,
  })
  if (bytes.byteLength > MAX_MANIFEST_BYTES) {
    return unreadable({ path, message: "is larger than 64 KiB" })
  }
  const text = decodeText(path, bytes)
  if (!text.ok) return unreadable(...text.problems)
  try {
    return readFields(new ManifestReader(text.value))
  } catch (error) {
    // The YAML parser is recursive: thousands of nested brackets end its stack.
    if (error instanceof RangeError) {
      return unreadable({ path, message: "is nested too deeply" })
    }
    throw error
  }
}
