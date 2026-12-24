import type { Agent, Pack } from "./content.ts"
import { agentFolderPath, MANIFEST_PATH } from "./paths.ts"
import { type AgentSettings, namedLimits, WORDS_2 } from "./settings.ts"
import type { Files } from "./tar.ts"
import { isDisputedText } from "./yaml-disputes.ts"

const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._/~+-]*$/
const NOT_TEXT_IN_YAML_1_2 = /^(?:true|false|null)$/i
const ENCODER = new TextEncoder()

/** The name, the version and the agent of the new pack. */
export type OneAgent = {
  readonly slug: string
  readonly name: string
  readonly version: string
}

/** The values that reach here are slugs, versions and model ids, which have no quote and no backslash. */
function scalar(value: string): string {
  const plain =
    PLAIN.test(value) &&
    !isDisputedText(value) &&
    !NOT_TEXT_IN_YAML_1_2.test(value)
  return plain ? value : `"${value}"`
}

function mapping(
  indent: string,
  name: string,
  fields: Readonly<Record<string, unknown>>,
): string[] {
  const entries = Object.entries(fields)
  if (entries.length === 0) return [`${indent}${name}: {}`]
  const lines = entries.map(([key, value]) => {
    const text = typeof value === "string" ? scalar(value) : String(value)
    return `${indent}  ${key}: ${text}`
  })
  return [`${indent}${name}:`, ...lines]
}

/** An agent of format 2 in the list, written with the words of pack.yaml. */
function listItem(
  slug: string,
  { defaultModel, capabilities, limits }: AgentSettings,
): string[] {
  if (!defaultModel && !capabilities && !limits) return [`  - ${scalar(slug)}`]
  const lines = [`  - slug: ${scalar(slug)}`]
  if (defaultModel) {
    lines.push(`    ${WORDS_2.defaultModel}: ${scalar(defaultModel)}`)
  }
  if (capabilities) lines.push(...mapping("    ", "capabilities", capabilities))
  if (limits)
    lines.push(...mapping("    ", "limits", namedLimits(limits, WORDS_2)))
  return lines
}

function manifestOf(format: number, agent: Agent, choice: OneAgent): string {
  const { slug } = agent
  const item = format === 2 ? listItem(slug, agent) : [`  - ${scalar(slug)}`]
  const lines = [
    `format: ${format}`,
    `name: ${scalar(choice.name)}`,
    `version: ${scalar(choice.version)}`,
    "agents:",
    ...item,
  ]
  return `${lines.join("\n")}\n`
}

/**
 * The files of a pack with one agent of `pack`, in its format. The agent files keep their bytes.
 * The result is not checked here: encodePack() checks it.
 */
export function oneAgentFiles(pack: Pack, choice: OneAgent): Files | undefined {
  const agent = pack.agents.find(({ slug }) => slug === choice.slug)
  if (!agent) return undefined
  const { format } = pack.manifest
  const manifest = ENCODER.encode(manifestOf(format, agent, choice))
  const files = new Map<string, Uint8Array>([[MANIFEST_PATH, manifest]])
  const folder = `${agentFolderPath(agent.slug)}/`
  for (const [path, bytes] of pack.files) {
    if (path.startsWith(folder)) files.set(path, bytes)
  }
  return files
}
