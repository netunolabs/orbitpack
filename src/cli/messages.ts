import type { Pack, PackAgent } from "../format/content.ts"
import type { Problem } from "../format/problem.ts"
import { escapeText } from "../format/text.ts"

const MAX_PROBLEMS = 50
const PLAIN_PATH = /^[A-Za-z0-9._/-]+$/

export const HELP = `orbitpack: package AI agents into one versioned file

Usage:
  orbitpack validate <path>            check a folder or a .pack file
  orbitpack build [folder] [-o file]   check a folder and write its .pack file

Options:
  -o, --output <file>   where to write (default: <name>.pack, in the current folder)
  -h, --help            show this help
  -v, --version         show the version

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
  const lines = problems
    .slice(0, MAX_PROBLEMS)
    .map((problem) => `  ${place(problem)}${problem.message}`)
  const hidden = problems.length - lines.length
  if (hidden > 0) lines.push(`  and ${count(hidden, "more problem")}`)
  const title = `✗ ${path}: ${count(problems.length, "problem")}`
  return [title, "", ...lines, ""]
    .map((line) => `${escapeText(line)}\n`)
    .join("")
}

/** What an agent asks for, in the words of pack.yaml. Empty when it only talks. */
function settingsLine({
  slug,
  model,
  capabilities,
  limits,
}: PackAgent): string {
  const settings = { ...(model && { model }), ...capabilities, ...limits }
  const shown = Object.entries(settings).map(
    ([field, value]) => `${field}: ${value}`,
  )
  return shown.length > 0 ? `  ${slug}  ${shown.join(", ")}\n` : ""
}

/** Every agent that asks for something is here: a shell left out of a long list would be a trap. */
export function packMessage({ manifest, agents }: Pack): string {
  const title = `✓ ${manifest.name} ${manifest.version}, ${count(agents.length, "agent")}\n`
  return title + agents.map(settingsLine).join("")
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
