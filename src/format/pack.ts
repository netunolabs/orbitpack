import type { Pack } from "./content.ts"
import { readPack } from "./files.ts"
import { gunzipStart, gzip } from "./gzip.ts"
import { MAX_MANIFEST_BYTES, MAX_PACK_BYTES, TOO_LARGE } from "./limits.ts"
import { readManifest } from "./manifest.ts"
import { MANIFEST_PATH } from "./paths.ts"
import { invalid, type Result, valid } from "./problem.ts"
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

/** A newer format may change every other rule, also the one that a file breaks before its manifest is read. */
function declaresUnknownFormat(file: Uint8Array): Result<never> | undefined {
  const start = gunzipStart(file, TAR_BLOCK + MAX_MANIFEST_BYTES)
  const bytes = readFirstFile(start, MANIFEST_PATH)
  if (!bytes) return undefined
  const { unknownFormat, problems } = readManifest(bytes)
  return unknownFormat ? invalid(...problems) : undefined
}

/** What refuses the bytes of a `.pack` file before anyone decompresses them all. */
export function refusedFile(file: Uint8Array): Result<never> | undefined {
  return file.byteLength > MAX_PACK_BYTES
    ? invalid({ code: "too-large", message: TOO_LARGE })
    : undefined
}

/** Reads and validates the tar archive that came out of `file`, or says why there is none. */
export function readArchive(
  file: Uint8Array,
  tar: Result<Uint8Array>,
): Result<Pack> {
  if (!tar.ok) return declaresUnknownFormat(file) ?? tar
  const files = readTar(tar.value)
  if (!files.ok) return declaresUnknownFormat(file) ?? files
  const pack = readPack(files.value)
  if (pack.ok && !isOnlyEncoding(tar.value, files.value, MANIFEST_PATH)) {
    return invalid({ code: "bad-tar", message: WRONG_ENCODING })
  }
  return pack
}
