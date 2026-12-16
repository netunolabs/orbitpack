import { stat } from "node:fs/promises"
import type { Pack } from "../format/content.ts"
import { MAX_PACK_BYTES } from "../format/limits.ts"
import { decodePack } from "../format/pack.ts"
import { invalid, type Result } from "../format/problem.ts"
import { readBytes } from "./read-bytes.ts"
import { readPackFolder } from "./read-folder.ts"

/** Reads and validates a pack in either form. Rejects when the path does not exist or cannot be read. */
export async function openPack(path: string): Promise<Result<Pack>> {
  const stats = await stat(path)
  if (stats.isDirectory()) return readPackFolder(path)
  const bytes = await readBytes(path, {
    limit: MAX_PACK_BYTES,
    followLinks: true,
  })
  return bytes ? decodePack(bytes) : invalid({ message: "is a special file" })
}
