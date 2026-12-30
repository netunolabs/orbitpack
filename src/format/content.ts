import { type AgentFile, readAgentFile } from "./agent-file.ts"
import type { ListedAgent } from "./agents.ts"
import { SLUG } from "./fields.ts"
import {
  type Format,
  MAX_AGENT_FILE_BYTES,
  MAX_AGENT_FILES_BYTES,
  MAX_PACK_BYTES,
  MAX_PROMPT_BYTES,
  TOO_LARGE,
} from "./limits.ts"
import type { Manifest, ManifestReading } from "./manifest.ts"
import {
  AGENT_FILE,
  AGENTS_FOLDER,
  agentFileNames,
  agentFolderPath,
  MANIFEST_PATH,
  PROMPT_FILE,
} from "./paths.ts"
import {
  invalid,
  isFull,
  MAX_PROBLEMS,
  type Problem,
  type Result,
  valid,
} from "./problem.ts"
import type { AgentSettings } from "./settings.ts"
import { byArchiveOrder, type Files, tarSize } from "./tar.ts"
import { decodeText, quote } from "./text.ts"
import { isVisible } from "./visible.ts"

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

type PartReader<T> = (path: string, bytes: Uint8Array) => Result<T>

/** One agent folder: where its files are, and what was already said about them. */
type Folder = {
  readonly slug: string
  /** What goes before the name of a file: empty outside of a pack. */
  readonly prefix: string
  readonly files: Files
  readonly format: Format | undefined
  readonly readAgentFile: PartReader<AgentFile>
  readonly refused: ReadonlySet<string | undefined>
  readonly problems: Problem[]
}

function whyEmpty(text: string, format: Format | undefined) {
  if (BLANK.test(text)) return "is empty"
  // Formats 1 and 2 accept any other character, also one that does not show.
  return format === 3 && !isVisible(text)
    ? "has only spaces or characters that do not show"
    : undefined
}

function readPrompt(
  format: Format | undefined,
  path: string,
  bytes: Uint8Array,
): Result<string> {
  if (bytes.byteLength > MAX_PROMPT_BYTES) {
    return invalid({
      code: "too-large",
      path,
      message: "is larger than 256 KiB",
    })
  }
  const text = decodeText(path, bytes)
  const message = text.ok ? whyEmpty(text.value, format) : undefined
  return message ? invalid({ code: "empty-prompt", path, message }) : text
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
  read: PartReader<T>,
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
  const prompt = readPart(folder, PROMPT_FILE, (path, bytes) =>
    readPrompt(folder.format, path, bytes),
  )
  const hasFile = folder.format === 3
  const file: AgentFile | undefined = hasFile
    ? readPart(folder, AGENT_FILE, folder.readAgentFile)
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

/** The problems in the order of the pack, up to the limit, and then one that says that there are more. */
function refusal(problems: Problem[]): Result<never> {
  problems.sort(byPlace)
  if (!isFull(problems)) return { ok: false, problems }
  const message = `has more than ${MAX_PROBLEMS} problems, and only the first ones are listed: fix them and check it again`
  const more: Problem = { code: "too-many-problems", message }
  return { ok: false, problems: [...problems.slice(0, MAX_PROBLEMS), more] }
}

/** Whether all the `agent.yaml` together are over their limit. One that is over its own is not counted. */
function hasTooMuchYaml({ files, agentFolders }: Content): boolean {
  let size = 0
  for (const slug of agentFolders) {
    const file = files.get(`${agentFolderPath(slug)}/${AGENT_FILE}`)
    const bytes = file?.byteLength ?? 0
    if (bytes <= MAX_AGENT_FILE_BYTES) size += bytes
  }
  return size > MAX_AGENT_FILES_BYTES
}

const TOO_MUCH_YAML: Problem = {
  code: "too-large",
  path: AGENTS_FOLDER,
  message: `has more than 128 KiB of ${AGENT_FILE} files: shorten them, or split the pack`,
}

/** Applies every rule of the format, and reports everything that is wrong at once, up to the limit. */
export function checkContent(
  { format, manifest, agents: listed, problems: wrong }: ManifestReading,
  content: Content,
): Result<Pack> {
  const { files, agentFolders, problems: refused } = content
  const problems = [...wrong, ...refused, ...checkFolders(agentFolders, listed)]
  const tooMuchYaml = format === 3 && hasTooMuchYaml(content)
  if (tooMuchYaml) problems.push(TOO_MUCH_YAML)
  const readFile = tooMuchYaml ? () => invalid() : readAgentFile
  const known = refusedPaths(refused)
  const agents: Agent[] = []
  for (const slug of [...agentFolders].sort()) {
    if (isFull(problems)) break
    const folder: Folder = {
      slug,
      prefix: `${agentFolderPath(slug)}/`,
      files,
      format,
      readAgentFile: readFile,
      refused: known,
      problems,
    }
    const agent = agentOf(folder, listed?.get(slug)?.settings)
    if (agent) agents.push(agent)
  }
  if (tarSize(files) > MAX_PACK_BYTES) {
    problems.push({ code: "too-large", message: TOO_LARGE })
  }
  if (problems.length > 0 || !manifest) return refusal(problems)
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
  const folder: Folder = {
    slug,
    prefix: "",
    files,
    format,
    readAgentFile,
    refused: known,
    problems,
  }
  const agent = agentOf(folder, undefined)
  return problems.length > 0 || !agent ? refusal(problems) : valid(agent)
}
