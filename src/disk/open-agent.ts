import { stat } from "node:fs/promises"
import { basename, join, resolve } from "node:path"
import { type Agent, checkAgent, PROMPT_FILE } from "../format/content.ts"
import { MAX_PROMPT_BYTES } from "../format/limits.ts"
import { invalid, type Problem, type Result } from "../format/problem.ts"
import { readBytes } from "./read-bytes.ts"
import { visible, whyRefused } from "./read-folder.ts"

const NOT_A_FOLDER =
  "is not a folder: give the folder of an agent, the one that has prompt.md"

/** Reads and validates the folder of one agent, outside of its pack. Rejects when the disk does not let it read. */
export async function openAgent(path: string): Promise<Result<Agent>> {
  if (!(await stat(path)).isDirectory())
    return invalid({ message: NOT_A_FOLDER })
  const problems: Problem[] = []
  let prompt: Uint8Array | undefined
  for (const entry of await visible(path)) {
    const isPrompt = entry.name === PROMPT_FILE
    if (isPrompt && entry.isFile()) {
      prompt = await readBytes(join(path, PROMPT_FILE), {
        limit: MAX_PROMPT_BYTES,
        followLinks: false,
      })
      if (!prompt)
        problems.push({ path: PROMPT_FILE, message: "is a special file" })
    } else {
      const message = whyRefused(entry, isPrompt ? "file" : undefined)
      problems.push({ path: entry.name, message })
    }
  }
  return checkAgent(basename(resolve(path)), prompt, problems)
}
