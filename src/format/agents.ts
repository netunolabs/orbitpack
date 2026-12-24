import { isMap, isScalar, isSeq, type ParsedNode, type YAMLSeq } from "yaml"
import { checkFiles, checkModel, checkSlug } from "./fields.ts"
import { type Format, MAX_COMMAND_DEADLINE_MS, MAX_STEPS } from "./limits.ts"
import type { Field, ManifestReader, Shape } from "./manifest-yaml.ts"
import { quote } from "./text.ts"
import { readBoolean, readInteger, readText } from "./values.ts"

/** What an agent asks to do besides talking. It is a request, and not a permission. */
export type Capabilities = {
  /** `read`: read, list and search files. `write`: also create, change and delete them. */
  readonly files?: "read" | "write"
  /** Run commands, which also write files. */
  readonly shell?: boolean
}

export type Limits = {
  /** How many times the model may answer in one turn. */
  readonly maxSteps?: number
  /** How long one command of the shell may run, in milliseconds. */
  readonly commandDeadlineMs?: number
}

/** What format 2 lets the manifest say of an agent. A field that the file does not have is not here. */
export type AgentSettings = {
  readonly model?: string
  readonly capabilities?: Capabilities
  readonly limits?: Limits
}

export type ListedAgent = {
  readonly line: number
  readonly settings: AgentSettings
}

type Item = {
  readonly slug: Field | undefined
  readonly settings: AgentSettings
}

const AGENT: Shape = {
  fields: ["slug", "model", "capabilities", "limits"],
  of: "an agent in format 2",
  in: "the agent",
}
const CAPABILITIES: Shape & { readonly example: string } = {
  fields: ["files", "shell"],
  of: "capabilities in format 2",
  in: "capabilities",
  example: "files: read",
}
const LIMITS: typeof CAPABILITIES = {
  fields: ["maxSteps", "commandDeadlineMs"],
  of: "limits in format 2",
  in: "limits",
  example: "maxSteps: 40",
}

function fieldsOf(
  reader: ManifestReader,
  { line, value }: Field,
  shape: typeof CAPABILITIES,
): ReadonlyMap<string, Field> {
  if (isMap(value)) return reader.fields(value, shape)
  const { in: name, example } = shape
  reader.add(`${name} must be a list of fields, such as \`${example}\``, line)
  return new Map()
}

function readCapabilities(reader: ManifestReader, field: Field): Capabilities {
  const fields = fieldsOf(reader, field, CAPABILITIES)
  const filesField = fields.get("files")
  const files = filesField && readText(reader, "files", filesField, checkFiles)
  const shellField = fields.get("shell")
  const shell = shellField && readBoolean(reader, "shell", shellField)
  if (files === "read" && shell) {
    reader.add(
      "files is read and shell is true, but a shell also writes: change files to write, or remove shell",
      filesField?.line,
    )
  }
  return {
    ...((files === "read" || files === "write") && { files }),
    ...(shell !== undefined && { shell }),
  }
}

function readLimits(reader: ManifestReader, field: Field): Limits {
  const fields = fieldsOf(reader, field, LIMITS)
  const read = (name: string, max: number) => {
    const limit = fields.get(name)
    return limit && readInteger(reader, name, limit, max)
  }
  const maxSteps = read("maxSteps", MAX_STEPS)
  const commandDeadlineMs = read("commandDeadlineMs", MAX_COMMAND_DEADLINE_MS)
  return {
    ...(maxSteps !== undefined && { maxSteps }),
    ...(commandDeadlineMs !== undefined && { commandDeadlineMs }),
  }
}

/** An agent of format 2: its slug alone, or a mapping that has the slug and what the agent asks for. */
function readItem(
  reader: ManifestReader,
  list: YAMLSeq.Parsed,
  item: ParsedNode,
): Item {
  reader.checkClosing(list, item)
  const line = reader.line(item)
  if (!isMap(item)) return { slug: { line, value: item }, settings: {} }
  const fields = reader.fields(item, AGENT)
  const slug = fields.get("slug")
  if (!slug) reader.add("slug is missing", line)
  const modelField = fields.get("model")
  const model = modelField && readText(reader, "model", modelField, checkModel)
  const capabilities = fields.get("capabilities")
  const limits = fields.get("limits")
  const settings = {
    ...(model !== undefined && { model }),
    ...(capabilities && {
      capabilities: readCapabilities(reader, capabilities),
    }),
    ...(limits && { limits: readLimits(reader, limits) }),
  }
  return { slug, settings }
}

/** The slug, when it can name a folder, also after a problem in how the file writes it. */
function readSlug(reader: ManifestReader, field: Field): string | undefined {
  const text = readText(reader, "agent", field, checkSlug)
  // A number is listed all the same, or its folder would seem to be missing from the list.
  const slug = text ?? (isScalar(field.value) ? field.value.source : undefined)
  return slug && !checkSlug(slug) ? slug : undefined
}

export function readAgents(
  reader: ManifestReader,
  format: Format,
  field: Field | undefined,
): Map<string, ListedAgent> | undefined {
  if (!field) return undefined
  const list = field.value
  if (!isSeq(list)) {
    const what = format === 1 ? "of slugs" : "of agents, such as `- slug: ads`"
    reader.add(`agents must be a list ${what}`, field.line)
    return undefined
  }
  if (list.items.length === 0) {
    reader.add("agents must have at least one agent", field.line)
    return undefined
  }
  const agents = new Map<string, ListedAgent>()
  for (const item of list.items) {
    const { slug: slugField, settings } =
      format === 1
        ? { slug: { line: reader.line(item), value: item }, settings: {} }
        : readItem(reader, list, item)
    const slug = slugField && readSlug(reader, slugField)
    if (!slugField || !slug) continue
    const { line } = slugField
    if (agents.has(slug)) {
      reader.add(`agent ${quote(slug)} is in the list more than once`, line)
    } else agents.set(slug, { line, settings })
  }
  return agents
}
