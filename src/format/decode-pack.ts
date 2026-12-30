import type { Pack } from "./content.ts"
import { gunzip } from "./gunzip.ts"
import { MAX_PACK_BYTES } from "./limits.ts"
import { readArchive, refusedFile } from "./pack.ts"
import type { Result } from "./problem.ts"

/** Reads and validates the bytes of a `.pack` file. */
export function decodePack(file: Uint8Array): Result<Pack> {
  const refused = refusedFile(file)
  if (refused) return refused
  const tar = gunzip(file, MAX_PACK_BYTES)
  return tar.ok ? readArchive(tar.value) : tar
}
