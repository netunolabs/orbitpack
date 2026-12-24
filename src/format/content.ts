import { type AgentFile, readAgentFile } from "./agent-file.ts"
import type { ListedAgent } from "./agents.ts"
import { SLUG } from "./fields.ts"
import {
  type Format,
  MAX_PACK_BYTES,
  MAX_PROMPT_BYTES,
  TOO_LARGE,
} from "./limits.ts"
import type { Manifest, ManifestReading } from "./manifest.ts"
import {
  AGENT_FILE,
  agentFileNames,
  agentFolderPath,
  MANIFEST_PATH,
  PROMPT_FILE,
} from "./paths.ts"
import { invalid, type Problem, type Result, valid } from "./problem.ts"
import type { AgentSettings } from "./settings.ts"
import { byArchiveOrder, type Files, tarSize } from "./tar.ts"
import { decodeText, quote } from "./text.ts"

const BLANK = /^[ \t\r\n]*$/

/** An agent of any format. In formats 1 and 2 it has no `name`, and in format 1 it asks for nothing. */
export type Agent = {
  /** The name of its folder, which identifies it inside the pack. */
  readonly slug: string
  /** The name of its job, for people. Format 3 only. */
  readonly name?: string
  readonly prompt: string
} & AgentSettings

export type Pack = {
  readonly manifest: Manifest
  readonly agents: readonly Agent[]
  /** The bytes of every file, by its path in the pack. */
  readonly files: Files
}

/** What a reader found in a folder or in an archive, before the rules of the format. */
export type Content = {
  readonly files: Files
  readonly agentFolders: ReadonlySet<string>
  /** What the reader itself refused, such as a file that has no place in a pack. */
  readonly problems: readonly Problem[]
}

/** One agent folder: where its files are, and what was already said about them. */
type Folder = {
  readonly slug: string
  /** What goes before the name of a file: empty outside of a pack. */
  readonly prefix: string
  readonly files: Files
  readonly format: Format | undefined
  readonly refused: ReadonlySet<string | undefined>
  readonly problems: Problem[]
}

function readPrompt(path: string, bytes: Uint8Array): Result<string> {
  if (bytes.byteLength > MAX_PROMPT_BYTES) {
    return invalid({
      code: "too-large",
      path,
      message: "is larger than 256 KiB",
    })
  }
  const text = decodeText(path, bytes)
  if (text.ok && BLANK.test(text.value)) {
    return invalid({ code: "empty-prompt", path, message: "is empty" })
  }
  return text
}

/** The bytes at `path`, or undefined after the problem joins the others. */
function required(folder: Folder, name: string): Uint8Array | undefined {
  const path = folder.prefix + name
  const bytes = folder.files.get(path)
  if (!bytes && !folder.refused.has(path)) {
    folder.problems.push({ code: "missing-file", path, message: "is missing" })
  }
  return bytes
}

function readPart<T>(
  folder: Folder,
  name: string,
  read: (path: string, bytes: Uint8Array) => Result<T>,
): T | undefined {
  const bytes = required(folder, name)
  if (!bytes) return undefined
  const part = read(folder.prefix + name, bytes)
  if (part.ok) return part.value
  folder.problems.push(...part.problems)
  return undefined
}

/** The agent of the folder, or undefined after its problems join the others. */
function agentOf(
  folder: Folder,
  listed: AgentSettings | undefined,
): Agent | undefined {
  const prompt = readPart(folder, PROMPT_FILE, readPrompt)
  const hasFile = folder.format === 3
  const file: AgentFile | undefined = hasFile
    ? readPart(folder, AGENT_FILE, readAgentFile)
    : undefined
  if (prompt === undefined || (hasFile && !file)) return undefined
  const { name, ...settings } = file ?? { name: undefined, ...listed }
  return {
    slug: folder.slug,
    ...(name !== undefined && { name }),
    prompt,
    ...settings,
  }
}

function checkFolders(
  folders: ReadonlySet<string>,
  listed: ReadonlyMap<string, ListedAgent> | undefined,
): Problem[] {
  const problems: Problem[] = []
  for (const slug of folders) {
    const path = agentFolderPath(slug)
    const wrong = SLUG.check(slug)
    if (wrong)
      problems.push({ code: SLUG.code, path, message: `agent ${wrong}` })
    else if (listed && !listed.has(slug)) {
      const message = `agent ${quote(slug)} is not in the agents list of ${MANIFEST_PATH}`
      problems.push({ code: "unlisted-agent", path, message })
    }
  }
  for (const [slug, { line }] of listed ?? []) {
    if (!folders.has(slug)) {
      const message = `agent ${quote(slug)} is in the list, but there is no ${agentFolderPath(slug)}`
      const code = "missing-agent-folder"
      problems.push({ code, path: MANIFEST_PATH, line, message })
    }
  }
  return problems
}

function byPlace(a: Problem, b: Problem): number {
  const byPath = byArchiveOrder(MANIFEST_PATH)(a.path ?? "", b.path ?? "")
  return byPath || (a.line ?? 0) - (b.line ?? 0)
}

function refusedPaths(problems: readonly Problem[]): Set<string | undefined> {
  return new Set(problems.map(({ path }) => path))
}

/** Applies every rule of the format, and reports everything that is wrong at once. */
export function checkContent(
  { format, manifest, agents: listed, problems: wrong }: ManifestReading,
  { files, agentFolders, problems: refused }: Content,
): Result<Pack> {
  const problems = [...wrong, ...refused, ...checkFolders(agentFolders, listed)]
  const known = refusedPaths(refused)
  const agents: Agent[] = []
  for (const slug of [...agentFolders].sort()) {
    const prefix = `${agentFolderPath(slug)}/`
    const folder = { slug, prefix, files, format, refused: known, problems }
    const agent = agentOf(folder, listed?.get(slug)?.settings)
    if (agent) agents.push(agent)
  }
  if (tarSize(files) > MAX_PACK_BYTES) {
    problems.push({ code: "too-large", message: TOO_LARGE })
  }
  if (problems.length > 0 || !manifest) {
    // As arguments of invalid(), the problems of a huge folder would overflow the stack.
    return { ok: false, problems: problems.sort(byPlace) }
  }
  return valid({ manifest, agents, files })
}

/** The rules of one agent folder on its own, where the paths start inside the folder. */
export function checkAgent(
  slug: string,
  files: Files,
  format: Format,
  refused: readonly Problem[],
): Result<Agent> {
  const wrong = SLUG.check(slug)
  const problems = [...refused]
  if (wrong) problems.push({ code: SLUG.code, message: `agent ${wrong}` })
  const names = agentFileNames(format)
  for (const path of files.keys()) {
    if (!names.includes(path)) {
      const message = "is not part of the pack format"
      problems.push({ code: "unknown-file", path, message })
    }
  }
  const known = refusedPaths(refused)
  const folder = { slug, prefix: "", files, format, refused: known, problems }
  const agent = agentOf(folder, undefined)
  if (problems.length > 0 || !agent) {
    return { ok: false, problems: problems.sort(byPlace) }
  }
  return valid(agent)
}
