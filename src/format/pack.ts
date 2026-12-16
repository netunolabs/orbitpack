import { agentOf, type Content, checkContent, type Pack } from "./content.ts"
import { gunzip, gunzipStart, gzip } from "./gzip.ts"
import { MAX_MANIFEST_BYTES, MAX_PACK_BYTES, TOO_LARGE } from "./limits.ts"
import { type ManifestReading, readManifest } from "./manifest.ts"
import { MANIFEST_PATH } from "./manifest-yaml.ts"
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

const MISSING_MANIFEST: ManifestReading = {
  problems: [{ path: MANIFEST_PATH, message: "is missing" }],
  unknownFormat: false,
}

export function readManifestOf(files: Files): ManifestReading {
  const bytes = files.get(MANIFEST_PATH)
  return bytes ? readManifest(bytes) : MISSING_MANIFEST
}

function contentOf(files: Files): Content {
  const agentFolders = new Set<string>()
  const problems: Problem[] = []
  for (const path of files.keys()) {
    const slug = agentOf(path)
    if (slug !== undefined) agentFolders.add(slug)
    else if (path !== MANIFEST_PATH) {
      problems.push({ path, message: "is not part of the pack format" })
    }
  }
  return { files, agentFolders, problems }
}

function checkFiles(files: Files): Result<Pack> {
  const reading = readManifestOf(files)
  if (reading.unknownFormat) return invalid(...reading.problems)
  return checkContent(reading, contentOf(files))
}

/** Validates the files of a pack, by path, and returns the bytes of its `.pack` file. */
export function encodePack(files: Files): Result<Uint8Array<ArrayBuffer>> {
  const pack = checkFiles(files)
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

/** Reads and validates the bytes of a `.pack` file. */
export function decodePack(file: Uint8Array): Result<Pack> {
  const unknown = declaresUnknownFormat(file)
  if (unknown) return invalid(...unknown)
  if (file.byteLength > MAX_PACK_BYTES) {
    return invalid({ message: TOO_LARGE })
  }
  const tar = gunzip(file, MAX_PACK_BYTES)
  if (!tar.ok) return tar
  const files = readTar(tar.value)
  if (!files.ok) return files
  const pack = checkFiles(files.value)
  if (pack.ok && !isOnlyEncoding(tar.value, files.value, MANIFEST_PATH)) {
    return invalid({ message: WRONG_ENCODING })
  }
  return pack
}
