import type { Pack } from "./content.ts"
import { readPack } from "./files.ts"
import { gunzipStart, gzip } from "./gzip.ts"
import { MAX_MANIFEST_BYTES, MAX_PACK_BYTES, TOO_LARGE } from "./limits.ts"
import { readManifest } from "./manifest.ts"
import { MANIFEST_PATH } from "./paths.ts"
import { invalid, type Problem, type Result, valid } from "./problem.ts"
import {
  type Files,
  isOnlyEncoding,
  readFirstFile,
  readTar,
  WRONG_ENCODING,
  writeTar,
} from "./tar.ts"

const TAR_BLOCK = 512

/** Validates the files of a pack, by path, and returns the bytes of its `.pack` file. */
export function encodePack(files: Files): Result<Uint8Array<ArrayBuffer>> {
  const pack = readPack(files)
  return pack.ok ? valid(gzip(writeTar(files, MANIFEST_PATH))) : pack
}

/** A newer format may change every other rule, so this looks at `format` before the file is checked. */
function declaresUnknownFormat(
  file: Uint8Array,
): readonly Problem[] | undefined {
  const start = gunzipStart(file, TAR_BLOCK + MAX_MANIFEST_BYTES)
  const bytes = readFirstFile(start, MANIFEST_PATH)
  if (!bytes) return undefined
  const { unknownFormat, problems } = readManifest(bytes)
  return unknownFormat ? problems : undefined
}

/** What refuses the bytes of a `.pack` file before anyone decompresses them all. */
export function refusedFile(file: Uint8Array): Result<never> | undefined {
  const unknown = declaresUnknownFormat(file)
  if (unknown) return invalid(...unknown)
  return file.byteLength > MAX_PACK_BYTES
    ? invalid({ code: "too-large", message: TOO_LARGE })
    : undefined
}

/** Reads and validates the tar archive that a `.pack` file has inside. */
export function readArchive(tar: Uint8Array): Result<Pack> {
  const files = readTar(tar)
  if (!files.ok) return files
  const pack = readPack(files.value)
  if (pack.ok && !isOnlyEncoding(tar, files.value, MANIFEST_PATH)) {
    return invalid({ code: "bad-tar", message: WRONG_ENCODING })
  }
  return pack
}
