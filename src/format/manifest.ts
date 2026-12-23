import { isScalar } from "yaml"
import { type ListedAgent, readAgents } from "./agents.ts"
import {
  type Check,
  checkDescription,
  checkSlug,
  checkVersion,
} from "./fields.ts"
import { FORMATS, type Format, MAX_MANIFEST_BYTES } from "./limits.ts"
import { type Field, MANIFEST_PATH, ManifestReader } from "./manifest-yaml.ts"
import type { Problem } from "./problem.ts"
import { decodeText } from "./text.ts"
import { integerSource, readText } from "./values.ts"

export type Manifest = {
  readonly format: Format
  readonly name: string
  readonly version: string
  readonly description?: string
  /** The slugs, in the order of the file. */
  readonly agents: readonly string[]
}

export type ManifestReading = {
  /** Only when the manifest has no problem. */
  readonly manifest?: Manifest
  /** The agents in the list, by slug. Missing when the list cannot be read. */
  readonly agents?: ReadonlyMap<string, ListedAgent>
  readonly problems: readonly Problem[]
  /** The pack declares another format: no other rule applies to it. */
  readonly unknownFormat: boolean
}

const FIELDS = ["format", "name", "version", "description", "agents"]
const REQUIRED = ["format", "name", "version", "agents"]

/** The format that a number written in another way means, such as `"2"` or `2.0`. */
function meantFormat({ value }: Field): Format | undefined {
  const number = isScalar(value) ? Number(value.value) : undefined
  return FORMATS.find((format) => format === number)
}

/** The format whose rules apply, or undefined when this version does not know it. */
function readFormat(reader: ManifestReader, field: Field): Format | undefined {
  const source = integerSource(field.value)
  if (source === undefined) {
    const meant = meantFormat(field)
    const formats = meant ?? FORMATS.join(" or ")
    reader.add(`format must be ${formats}, without quotes`, field.line)
    return meant ?? 1
  }
  const format = FORMATS.find((known) => String(known) === source)
  if (!format) {
    reader.add(
      `format ${source} is not supported by this version of orbitpack, which reads formats ${FORMATS.join(" and ")}`,
      field.line,
    )
  }
  return format
}

function readField(
  reader: ManifestReader,
  fields: ReadonlyMap<string, Field>,
  name: string,
  check: Check,
): string | undefined {
  const field = fields.get(name)
  return field && readText(reader, name, field, check)
}

function readFields(reader: ManifestReader): ManifestReading {
  const { problems } = reader
  const root = reader.root()
  if (!root) return { problems, unknownFormat: false }

  const formatPair = root.items.find(
    ({ key }) => isScalar(key) && key.value === "format",
  )
  const format = formatPair
    ? readFormat(reader, {
        line: reader.line(formatPair.key),
        value: formatPair.value,
      })
    : 1
  if (!format) return { problems, unknownFormat: true }

  reader.plainYaml(format)
  const fields = reader.fields(root, {
    fields: FIELDS,
    of: `format ${format}`,
    in: "the manifest",
  })
  for (const name of REQUIRED) {
    if (!fields.has(name)) reader.add(`${name} is missing`)
  }
  const name = readField(reader, fields, "name", checkSlug)
  const version = readField(reader, fields, "version", checkVersion)
  const description = readField(reader, fields, "description", checkDescription)
  const agents = readAgents(reader, format, fields.get("agents"))
  if (problems.length > 0 || !name || !version || !agents) {
    return { problems, unknownFormat: false, ...(agents && { agents }) }
  }
  const manifest: Manifest = {
    format,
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
  return readFields(new ManifestReader(text.value))
}
