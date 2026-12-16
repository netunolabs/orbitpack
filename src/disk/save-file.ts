import { randomUUID } from "node:crypto"
import { rename, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

/**
 * Writes the whole file or nothing. The rename replaces a symbolic link at
 * `path` instead of writing through it.
 */
export async function saveFile(path: string, bytes: Uint8Array): Promise<void> {
  const folder = dirname(path)
  const temporary = join(folder, `.${randomUUID()}`)
  let refused = folder
  try {
    await writeFile(temporary, bytes, { flag: "wx" })
    refused = path
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true })
    // The error names the temporary file, which means nothing to a person.
    throw Object.assign(error as Error, { path: refused })
  }
}
