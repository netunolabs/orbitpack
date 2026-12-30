import {
  isMap,
  isScalar,
  isSeq,
  type ParsedNode,
  type YAMLMap,
  type YAMLSeq,
} from "yaml"
import { SLUG } from "./fields.ts"
import type { Format } from "./limits.ts"
import { AGENT_FILE, AGENTS_FOLDER } from "./paths.ts"
import { isFull } from "./problem.ts"
import {
  type AgentSettings,
  readCapabilities,
  readLimits,
  readModel,
  WORDS_2,
} from "./settings.ts"
import { quote } from "./text.ts"
import { readText } from "./values.ts"
import type { Field, Shape, YamlReader } from "./yaml-reader.ts"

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

/** An agent of format 2: its slug alone, or a mapping that has the slug and what the agent asks for. */
function readItem(
  reader: YamlReader,
  list: YAMLSeq.Parsed,
  item: ParsedNode,
): Item {
  reader.checkClosing(list, item)
  const line = reader.line(item)
  if (!isMap(item)) return { slug: { line, value: item }, settings: {} }
  const fields = reader.fields(item, AGENT)
  const slug = fields.get("slug")
  if (!slug) reader.add("missing-field", "slug is missing", line)
  const model = readModel(reader, WORDS_2, fields)
  const capabilities = fields.get("capabilities")
  const limits = fields.get("limits")
  const settings = {
    ...(model !== undefined && { defaultModel: model }),
    ...(capabilities && {
      capabilities: readCapabilities(reader, WORDS_2, capabilities),
    }),
    ...(limits && { limits: readLimits(reader, WORDS_2, limits) }),
  }
  return { slug, settings }
}

/** The slug that a mapping of format 2 has, so that its folder is not also reported as unlisted. */
function slugOfMapping(map: YAMLMap.Parsed): Field["value"] {
  const pair = map.items.find(
    ({ key }) => isScalar(key) && key.value === "slug",
  )
  return pair && isScalar(pair.value) ? pair.value : null
}

/** In format 3 the list has only slugs: the fields of an agent are in its folder. */
function readSlugItem(reader: YamlReader, item: ParsedNode): Item {
  const line = reader.line(item)
  if (!isMap(item)) return { slug: { line, value: item }, settings: {} }
  reader.add(
    "wrong-type",
    `agent must be a slug: in format 3, what an agent asks for goes in ${AGENTS_FOLDER}/<slug>/${AGENT_FILE}`,
    line,
  )
  const slug = slugOfMapping(item)
  return { slug: slug ? { line, value: slug } : undefined, settings: {} }
}

/** The slug, when it can name a folder, also after a problem in how the file writes it. */
function readSlug(reader: YamlReader, field: Field): string | undefined {
  const text = readText(reader, "agent", field, SLUG)
  // A number is listed all the same, or its folder would seem to be missing from the list.
  const slug = text ?? (isScalar(field.value) ? field.value.source : undefined)
  return slug && !SLUG.check(slug) ? slug : undefined
}

function itemOf(
  reader: YamlReader,
  format: Format,
  list: YAMLSeq.Parsed,
  item: ParsedNode,
): Item {
  if (format === 2) return readItem(reader, list, item)
  if (format === 3) return readSlugItem(reader, item)
  return { slug: { line: reader.line(item), value: item }, settings: {} }
}

export function readAgents(
  reader: YamlReader,
  format: Format,
  field: Field | undefined,
): Map<string, ListedAgent> | undefined {
  if (!field) return undefined
  const list = field.value
  if (!isSeq(list)) {
    const what = format === 2 ? "of agents, such as `- slug: ads`" : "of slugs"
    reader.add("wrong-type", `agents must be a list ${what}`, field.line)
    return undefined
  }
  if (list.items.length === 0) {
    reader.add("no-agents", "agents must have at least one agent", field.line)
    return undefined
  }
  const agents = new Map<string, ListedAgent>()
  for (const item of list.items) {
    if (isFull(reader.problems)) break
    const { slug: slugField, settings } = itemOf(reader, format, list, item)
    const slug = slugField && readSlug(reader, slugField)
    if (!slugField || !slug) continue
    const { line } = slugField
    if (agents.has(slug)) {
      const message = `agent ${quote(slug)} is in the list more than once`
      reader.add("duplicate-agent", message, line)
    } else agents.set(slug, { line, settings })
  }
  return agents
}
