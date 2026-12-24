import type { Dirent } from "node:fs"
import { readdir } from "node:fs/promises"
import { join } from "node:path"
import { checkContent, type Pack } from "../format/content.ts"
import { readManifestOf } from "../format/files.ts"
import {
  MAX_AGENT_FILE_BYTES,
  MAX_MANIFEST_BYTES,
  MAX_PACK_BYTES,
  MAX_PROMPT_BYTES,
  TOO_LARGE,
} from "../format/limits.ts"
import type { ManifestReading } from "../format/manifest.ts"
import {
  AGENT_FILE,
  AGENTS_FOLDER,
  agentFileNames,
  MANIFEST_PATH,
} from "../format/paths.ts"
import {
  invalid,
  type Problem,
  type Result,
  type Wrong,
} from "../format/problem.ts"
import { entrySize } from "../format/tar.ts"
import { readBytes } from "./read-bytes.ts"

type Kind = "file" | "folder"

/** What Node gives for the bytes of a name that it cannot read. A name with it does not open the entry. */
const NOT_UTF8 = "\uFFFD"

/** The names come from the listing: opening `pack.yaml` also finds `Pack.yaml` on a disk that ignores case. */
export async function visible(folder: string): Promise<Dirent[]> {
  const entries = await readdir(folder, { withFileTypes: true })
  return entries.filter(({ name }) => !name.startsWith("."))
}

function isBuiltPack(entry: Dirent): boolean {
  return entry.isFile() && entry.name.endsWith(".pack")
}

export function whyRefused(entry: Dirent, expected: Kind | undefined): Wrong {
  if (entry.name.includes(NOT_UTF8)) {
    return {
      code: "bad-file-name",
      message: "has a name that is not valid UTF-8",
    }
  }
  if (entry.isSymbolicLink()) {
    return { code: "symbolic-link", message: "is a symbolic link" }
  }
  if (!entry.isFile() && !entry.isDirectory()) return SPECIAL_FILE
  return expected
    ? { code: "wrong-kind", message: `is not a ${expected}` }
    : { code: "unknown-file", message: "is not part of the pack format" }
}

export const SPECIAL_FILE: Wrong = {
  code: "special-file",
  message: "is a special file",
}

/** How much of a file of an agent folder to read. */
export function agentFileLimit(name: string): number {
  return name === AGENT_FILE ? MAX_AGENT_FILE_BYTES : MAX_PROMPT_BYTES
}

/** What is at `pack.yaml` is already a problem, so it is not also missing. */
const REFUSED_MANIFEST: ManifestReading = { problems: [], unknownFormat: false }

class FolderReader {
  readonly files = new Map<string, Uint8Array>()
  readonly agentFolders = new Set<string>()
  readonly problems: Problem[] = []
  readonly #root: string
  #agentFiles: readonly string[] = []
  #size = 0

  constructor(root: string) {
    this.#root = root
  }

  /** Says whether the entry is what the format expects there, and reports it when it is not. */
  #accept(path: string, entry: Dirent, expected: Kind | undefined): boolean {
    const matches = expected === "file" ? entry.isFile() : entry.isDirectory()
    if (expected && matches && !entry.name.includes(NOT_UTF8)) return true
    this.problems.push({ path, ...whyRefused(entry, expected) })
    return false
  }

  async #read(path: string, limit: number): Promise<void> {
    const bytes = await readBytes(join(this.#root, path), {
      limit,
      followLinks: false,
    })
    if (bytes) {
      this.files.set(path, bytes)
      this.#size += entrySize(bytes)
    } else this.problems.push({ path, ...SPECIAL_FILE })
  }

  async #agent(slug: string): Promise<void> {
    this.agentFolders.add(slug)
    const folder = join(this.#root, AGENTS_FOLDER, slug)
    for (const entry of await visible(folder)) {
      const path = `${AGENTS_FOLDER}/${slug}/${entry.name}`
      const known = this.#agentFiles.includes(entry.name)
      if (this.#accept(path, entry, known ? "file" : undefined)) {
        await this.#read(path, agentFileLimit(entry.name))
      }
    }
  }

  async #agents(): Promise<void> {
    for (const entry of await visible(join(this.#root, AGENTS_FOLDER))) {
      if (this.#size > MAX_PACK_BYTES) return
      const path = `${AGENTS_FOLDER}/${entry.name}`
      if (this.#accept(path, entry, "folder")) await this.#agent(entry.name)
    }
  }

  async read(): Promise<Result<Pack>> {
    const entries = await visible(this.#root)
    const manifest = entries.find(({ name }) => name === MANIFEST_PATH)
    if (manifest && this.#accept(MANIFEST_PATH, manifest, "file")) {
      await this.#read(MANIFEST_PATH, MAX_MANIFEST_BYTES)
    }
    const refused = this.problems.length > 0
    const reading = refused ? REFUSED_MANIFEST : readManifestOf(this.files)
    if (reading.unknownFormat) return invalid(...reading.problems)
    this.#agentFiles = agentFileNames(reading.format)

    for (const entry of entries) {
      if (entry === manifest || isBuiltPack(entry)) continue
      const expected = entry.name === AGENTS_FOLDER ? "folder" : undefined
      if (this.#accept(entry.name, entry, expected)) await this.#agents()
    }
    // The rest was not read, so that a folder of any size fits in memory.
    if (this.#size > MAX_PACK_BYTES) {
      return invalid({ code: "too-large", message: TOO_LARGE })
    }
    return checkContent(reading, this)
  }
}

/** Reads and validates the folder form of a pack. Rejects when the disk does not let it read. */
export async function readPackFolder(path: string): Promise<Result<Pack>> {
  return new FolderReader(path).read()
}
