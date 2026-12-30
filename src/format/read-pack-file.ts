import type { Pack } from "./content.ts"
import { gunzipStream } from "./gunzip-stream.ts"
import { MAX_PACK_BYTES } from "./limits.ts"
import { readArchive, refusedFile } from "./pack.ts"
import type { Result } from "./problem.ts"

/** Reads and validates the bytes of a `.pack` file in any JavaScript runtime, as decodePack() does in Node. */
export async function readPackFile(file: Uint8Array): Promise<Result<Pack>> {
  const refused = refusedFile(file)
  if (refused) return refused
  const tar = await gunzipStream(file, MAX_PACK_BYTES)
  return tar.ok ? readArchive(tar.value) : tar
}
