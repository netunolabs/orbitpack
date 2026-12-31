import type { Agent, Pack } from "../format/content.ts"
import type { Format } from "../format/limits.ts"
import type { Problem } from "../format/problem.ts"
import {
  namedLimits,
  WORDS_2,
  WORDS_3,
  type Words,
} from "../format/settings.ts"
import { escapeText } from "../format/text.ts"

const MAX_SHOWN = 50
const PLAIN_PATH = /^[A-Za-z0-9._/-]+$/

export const HELP = `orbitpack: package AI agents into one versioned file

Usage:
  orbitpack validate <path>            check a pack, as a folder or a .pack file
  orbitpack validate <agent folder>    check the folder of one agent, without its pack
  orbitpack build [folder] [-o file]   check a folder and write its .pack file
  orbitpack build [folder] --agent <slug> [--name <name>] [--version <version>]
                                       write a pack with only that agent

Options:
  -o, --output <file>   where to write (default: <name>.pack, in the current folder)
  --agent <slug>        the agent to put alone in a pack
  --name <name>         the name of that pack (default: <pack>-<slug>)
  --version <version>   the version of that pack (default: the version of the source)
  --format <1|2|3>      the format of the folder of one agent (default: 3)
  -h, --help            show this help
  -v, --version         show the version, when it comes without a command

Exit codes:
  0  the pack is valid
  1  the pack is invalid
  2  the command could not run
`

function count(total: number, one: string): string {
  return `${total} ${one}${total === 1 ? "" : "s"}`
}

/** quote() cuts a long value, and the end of a path is what tells it apart. */
function quotePath(path: string): string {
  return `"${escapeText(path)}"`
}

/** A strange name is quoted, so that no line starts with text that a terminal or a CI reads as a command. */
function showPath(path: string): string {
  return PLAIN_PATH.test(path) ? path : quotePath(path)
}

function place({ path, line }: Problem): string {
  if (path === undefined) return ""
  const shown = showPath(path)
  return line === undefined ? `${shown}  ` : `${shown}:${line}  `
}

export function problemsMessage(
  path: string,
  problems: readonly Problem[],
): string {
  // The reader stops at a limit, and then its last problem only says that there are more.
  const cut = problems.at(-1)?.code === "too-many-problems"
  const listed = cut ? problems.slice(0, -1) : problems
  const atLeast = cut ? "more than " : ""
  const lines = listed
    .slice(0, MAX_SHOWN)
    .map((problem) => `  ${place(problem)}${problem.message}`)
  const hidden = listed.length - lines.length
  if (hidden > 0) {
    lines.push(`  and ${atLeast}${count(hidden, "more problem")}`)
  }
  const title = `✗ ${path}: ${atLeast}${count(listed.length, "problem")}`
  return [title, "", ...lines, ""]
    .map((line) => `${escapeText(line)}\n`)
    .join("")
}

function wordsOf(format: Format): Words {
  return format === 3 ? WORDS_3 : WORDS_2
}

/** What an agent asks for, in the words of its format. Empty when it only talks. */
function settingsLine(
  { slug, defaultModel, capabilities, limits }: Agent,
  words: Words,
): string {
  const settings = {
    ...(defaultModel && { [words.defaultModel]: defaultModel }),
    ...capabilities,
    ...(limits && namedLimits(limits, words)),
  }
  const shown = Object.entries(settings).map(
    ([field, value]) => `${field}: ${value}`,
  )
  return shown.length > 0 ? `  ${slug}  ${shown.join(", ")}\n` : ""
}

/** Every agent that asks for something is here: a shell left out of a long list would be a trap. */
export function packMessage({ manifest, agents }: Pack): string {
  const title = `✓ ${manifest.name} ${manifest.version}, ${count(agents.length, "agent")}\n`
  const words = wordsOf(manifest.format)
  return title + agents.map((agent) => settingsLine(agent, words)).join("")
}

export function agentMessage(agent: Agent, format: Format): string {
  const title = `✓ agent ${agent.slug}, format ${format}\n`
  return title + settingsLine(agent, wordsOf(format))
}

export function builtMessage(
  path: string,
  bytes: number,
  sha256: string,
): string {
  const size = `${(bytes / 1024).toFixed(1)} KiB`
  return `  ${showPath(path)}  ${size}  sha256:${sha256}\n`
}

const FAILURES: Readonly<Record<string, string>> = {
  EACCES: "no permission to use",
  EISDIR: "there is a folder at",
  ENOENT: "there is nothing at",
  ENOTDIR: "there is nothing at",
  EPERM: "no permission to use",
}

/** What the disk refused, in words when the code is a common one. */
export function diskMessage(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const { code, path } = error as NodeJS.ErrnoException
  const failure = FAILURES[code ?? ""]
  return failure && path ? `${failure} ${quotePath(path)}` : error.message
}

export function failureMessage(message: string): string {
  return `orbitpack: ${escapeText(message)}\n`
}

export function usageMessage(message: string): string {
  return `${failureMessage(message)}Run orbitpack --help to see the commands.\n`
}
