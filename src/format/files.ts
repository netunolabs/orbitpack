import {
  type Agent,
  type Content,
  checkAgent,
  checkContent,
  type Pack,
} from "./content.ts"
import { FORMATS, type Format, NEWEST_FORMAT } from "./limits.ts"
import { type ManifestReading, readManifest } from "./manifest.ts"
import { agentFileNames, agentPathParts, MANIFEST_PATH } from "./paths.ts"
import { invalid, type Problem, type Result } from "./problem.ts"
import type { Files } from "./tar.ts"

/** Files by path, as a map or as a plain object. */
export type FileMap = Files | Readonly<Record<string, Uint8Array>>

export type AgentOptions = {
  /** The format whose rules the folder follows. Without it, the newest one. */
  readonly format?: Format
}

const MISSING_MANIFEST: ManifestReading = {
  problems: [
    { code: "missing-file", path: MANIFEST_PATH, message: "is missing" },
  ],
  unknownFormat: false,
}

export function toFiles(files: FileMap): Files {
  if (files instanceof Map) return files
  return new Map(Object.entries(files as Readonly<Record<string, Uint8Array>>))
}

/** The format to read an agent by. A caller without types can pass anything. */
export function formatOption({ format }: AgentOptions = {}): Format {
  if (format === undefined) return NEWEST_FORMAT
  if (FORMATS.includes(format)) return format
  throw new RangeError(`format must be one of ${FORMATS.join(", ")}`)
}

export function readManifestOf(files: Files): ManifestReading {
  const bytes = files.get(MANIFEST_PATH)
  return bytes ? readManifest(bytes) : MISSING_MANIFEST
}

function contentOf(files: Files, format: Format | undefined): Content {
  const names = agentFileNames(format)
  const agentFolders = new Set<string>()
  const problems: Problem[] = []
  for (const path of files.keys()) {
    const parts = agentPathParts(path)
    if (parts && names.includes(parts.file)) agentFolders.add(parts.slug)
    else if (path !== MANIFEST_PATH) {
      problems.push({
        code: "unknown-file",
        path,
        message: "is not part of the pack format",
      })
    }
  }
  return { files, agentFolders, problems }
}

/** Reads and validates the files of a pack, by their paths in the pack. */
export function readPack(files: FileMap): Result<Pack> {
  const map = toFiles(files)
  const reading = readManifestOf(map)
  if (reading.unknownFormat) return invalid(...reading.problems)
  return checkContent(reading, contentOf(map, reading.format))
}

/**
 * Reads and validates the files of one agent folder, by their names in the folder,
 * such as `prompt.md`. The slug is the name that the folder has, or would have.
 */
export function readAgent(
  slug: string,
  files: FileMap,
  options?: AgentOptions,
): Result<Agent> {
  return checkAgent(slug, toFiles(files), formatOption(options), [])
}
