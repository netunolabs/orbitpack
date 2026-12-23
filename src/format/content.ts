import type { AgentSettings, ListedAgent } from "./agents.ts"
import { checkSlug } from "./fields.ts"
import { MAX_PACK_BYTES, MAX_PROMPT_BYTES, TOO_LARGE } from "./limits.ts"
import type { Manifest, ManifestReading } from "./manifest.ts"
import { MANIFEST_PATH } from "./manifest-yaml.ts"
import { invalid, type Problem, type Result, valid } from "./problem.ts"
import { byArchiveOrder, type Files, tarSize } from "./tar.ts"
import { decodeText, quote } from "./text.ts"

export const AGENTS_FOLDER = "agents"
export const PROMPT_FILE = "prompt.md"
const PROMPT_PATH = /^agents\/([^/]+)\/prompt\.md$/
const BLANK = /^[ \t\r\n]*$/

export type Agent = { readonly slug: string; readonly prompt: string }

/** An agent with what its pack asks for. In format 1 that is nothing. */
export type PackAgent = Agent & AgentSettings

export type Pack = {
  readonly manifest: Manifest
  readonly agents: readonly PackAgent[]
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

export function promptPath(slug: string): string {
  return `${AGENTS_FOLDER}/${slug}/${PROMPT_FILE}`
}

export function agentOf(path: string): string | undefined {
  return PROMPT_PATH.exec(path)?.[1]
}

function readPrompt(path: string, bytes: Uint8Array): Result<string> {
  if (bytes.byteLength > MAX_PROMPT_BYTES) {
    return invalid({ path, message: "is larger than 256 KiB" })
  }
  const text = decodeText(path, bytes)
  if (text.ok && BLANK.test(text.value)) {
    return invalid({ path, message: "is empty" })
  }
  return text
}

/** The prompt at `path`, or undefined after its problems join `problems`. */
function promptAt(
  path: string,
  bytes: Uint8Array | undefined,
  refused: ReadonlySet<string | undefined>,
  problems: Problem[],
): string | undefined {
  if (!bytes) {
    if (!refused.has(path)) problems.push({ path, message: "is missing" })
    return undefined
  }
  const prompt = readPrompt(path, bytes)
  if (prompt.ok) return prompt.value
  problems.push(...prompt.problems)
  return undefined
}

function checkFolders(
  folders: ReadonlySet<string>,
  listed: ReadonlyMap<string, ListedAgent> | undefined,
): Problem[] {
  const problems: Problem[] = []
  for (const slug of folders) {
    const path = `${AGENTS_FOLDER}/${slug}`
    const wrong = checkSlug(slug)
    if (wrong) problems.push({ path, message: `agent ${wrong}` })
    else if (listed && !listed.has(slug)) {
      const message = `agent ${quote(slug)} is not in the agents list of ${MANIFEST_PATH}`
      problems.push({ path, message })
    }
  }
  for (const [slug, { line }] of listed ?? []) {
    if (!folders.has(slug)) {
      const message = `agent ${quote(slug)} is in the list, but there is no ${AGENTS_FOLDER}/${slug}`
      problems.push({ path: MANIFEST_PATH, line, message })
    }
  }
  return problems
}

function byPlace(a: Problem, b: Problem): number {
  const byPath = byArchiveOrder(MANIFEST_PATH)(a.path ?? "", b.path ?? "")
  return byPath || (a.line ?? 0) - (b.line ?? 0)
}

/** Applies every rule of the format, and reports everything that is wrong at once. */
export function checkContent(
  { manifest, agents: listed, problems: wrong }: ManifestReading,
  { files, agentFolders, problems: refused }: Content,
): Result<Pack> {
  const problems = [...wrong, ...refused, ...checkFolders(agentFolders, listed)]
  const refusedPaths = new Set(refused.map(({ path }) => path))
  const agents: PackAgent[] = []
  for (const slug of [...agentFolders].sort()) {
    const path = promptPath(slug)
    const prompt = promptAt(path, files.get(path), refusedPaths, problems)
    if (prompt !== undefined) {
      agents.push({ slug, prompt, ...listed?.get(slug)?.settings })
    }
  }
  if (tarSize(files) > MAX_PACK_BYTES) {
    problems.push({ message: TOO_LARGE })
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
  prompt: Uint8Array | undefined,
  refused: readonly Problem[],
): Result<Agent> {
  const wrong = checkSlug(slug)
  const problems = [...refused]
  if (wrong) problems.push({ message: `agent ${wrong}` })
  const refusedPaths = new Set(refused.map(({ path }) => path))
  const text = promptAt(PROMPT_FILE, prompt, refusedPaths, problems)
  if (problems.length > 0 || text === undefined) {
    return { ok: false, problems: problems.sort(byPlace) }
  }
  return valid({ slug, prompt: text })
}
