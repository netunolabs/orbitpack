import type { Format } from "./limits.ts"

export const MANIFEST_PATH = "pack.yaml"
export const AGENTS_FOLDER = "agents"
export const PROMPT_FILE = "prompt.md"
export const AGENT_FILE = "agent.yaml"

/** The files of an agent folder. Without a format, as when the manifest cannot be read, both are accepted. */
export function agentFileNames(format: Format | undefined): readonly string[] {
  return format === 1 || format === 2
    ? [PROMPT_FILE]
    : [AGENT_FILE, PROMPT_FILE]
}

export function agentFolderPath(slug: string): string {
  return `${AGENTS_FOLDER}/${slug}`
}

const AGENT_PATH = /^agents\/([^/]+)\/([^/]+)$/

/** The slug and the file name of a path inside an agent folder. */
export function agentPathParts(
  path: string,
): { readonly slug: string; readonly file: string } | undefined {
  const match = AGENT_PATH.exec(path)
  const [, slug, file] = match ?? []
  return slug && file ? { slug, file } : undefined
}
