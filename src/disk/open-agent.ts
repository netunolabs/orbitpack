import { stat } from "node:fs/promises"
import { basename, join, resolve } from "node:path"
import { type Agent, checkAgent } from "../format/content.ts"
import { type AgentOptions, formatOption } from "../format/files.ts"
import {
  AGENT_FILE,
  agentFileNames,
  MANIFEST_PATH,
  PROMPT_FILE,
} from "../format/paths.ts"
import { invalid, type Problem, type Result } from "../format/problem.ts"
import { readBytes } from "./read-bytes.ts"
import {
  agentFileLimit,
  SPECIAL_FILE,
  visible,
  whyRefused,
} from "./read-folder.ts"

const NOT_A_FOLDER =
  "is not a folder: give the folder of an agent, the one that has prompt.md"

/**
 * Reads and validates the folder of one agent, outside of its pack, in format 3 unless told otherwise.
 * Rejects when the disk does not let it read.
 */
export async function openAgent(
  path: string,
  options?: AgentOptions,
): Promise<Result<Agent>> {
  const format = formatOption(options)
  if (!(await stat(path)).isDirectory()) {
    return invalid({ code: "wrong-kind", message: NOT_A_FOLDER })
  }
  const names = agentFileNames(format)
  const problems: Problem[] = []
  const files = new Map<string, Uint8Array>()
  for (const entry of await visible(path)) {
    const { name } = entry
    const known = names.includes(name)
    if (!known || !entry.isFile()) {
      problems.push({
        path: name,
        ...whyRefused(entry, known ? "file" : undefined),
      })
      continue
    }
    const limit = agentFileLimit(name)
    const bytes = await readBytes(join(path, name), {
      limit,
      followLinks: false,
    })
    if (bytes) files.set(name, bytes)
    else problems.push({ path: name, ...SPECIAL_FILE })
  }
  return checkAgent(basename(resolve(path)), files, format, problems)
}

/** A folder with a prompt or an agent.yaml and no manifest is the folder of one agent. */
export async function isAgentFolder(path: string): Promise<boolean> {
  if (!(await stat(path)).isDirectory()) return false
  const names = new Set((await visible(path)).map(({ name }) => name))
  if (names.has(MANIFEST_PATH)) return false
  return names.has(PROMPT_FILE) || names.has(AGENT_FILE)
}
