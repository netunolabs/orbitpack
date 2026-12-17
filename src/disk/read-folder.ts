import type { Dirent } from "node:fs"
import { readdir } from "node:fs/promises"
import { join } from "node:path"
import {
  AGENTS_FOLDER,
  checkContent,
  type Pack,
  PROMPT_FILE,
  promptPath,
} from "../format/content.ts"
import {
  MAX_MANIFEST_BYTES,
  MAX_PACK_BYTES,
  MAX_PROMPT_BYTES,
  TOO_LARGE,
} from "../format/limits.ts"
import type { ManifestReading } from "../format/manifest.ts"
import { MANIFEST_PATH } from "../format/manifest-yaml.ts"
import { readManifestOf } from "../format/pack.ts"
import { invalid, type Problem, type Result } from "../format/problem.ts"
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

export function whyRefused(entry: Dirent, expected: Kind | undefined): string {
  if (entry.name.includes(NOT_UTF8)) return "has a name that is not valid UTF-8"
  if (entry.isSymbolicLink()) return "is a symbolic link"
  if (!entry.isFile() && !entry.isDirectory()) return "is a special file"
  return expected ? `is not a ${expected}` : "is not part of the pack format"
}

/** What is at `pack.yaml` is already a problem, so it is not also missing. */
const REFUSED_MANIFEST: ManifestReading = { problems: [], unknownFormat: false }

class FolderReader {
  readonly files = new Map<string, Uint8Array>()
  readonly agentFolders = new Set<string>()
  readonly problems: Problem[] = []
  readonly #root: string
  #size = 0

  constructor(root: string) {
    this.#root = root
  }

  /** Says whether the entry is what the format expects there, and reports it when it is not. */
  #accept(path: string, entry: Dirent, expected: Kind | undefined): boolean {
    const matches = expected === "file" ? entry.isFile() : entry.isDirectory()
    if (expected && matches && !entry.name.includes(NOT_UTF8)) return true
    this.problems.push({ path, message: whyRefused(entry, expected) })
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
    } else this.problems.push({ path, message: "is a special file" })
  }

  async #agent(slug: string): Promise<void> {
    this.agentFolders.add(slug)
    const folder = join(this.#root, AGENTS_FOLDER, slug)
    for (const entry of await visible(folder)) {
      const path = `${AGENTS_FOLDER}/${slug}/${entry.name}`
      const expected = entry.name === PROMPT_FILE ? "file" : undefined
      if (this.#accept(path, entry, expected)) {
        await this.#read(promptPath(slug), MAX_PROMPT_BYTES)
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

    for (const entry of entries) {
      if (entry === manifest || isBuiltPack(entry)) continue
      const expected = entry.name === AGENTS_FOLDER ? "folder" : undefined
      if (this.#accept(entry.name, entry, expected)) await this.#agents()
    }
    // The rest was not read, so that a folder of any size fits in memory.
    if (this.#size > MAX_PACK_BYTES) return invalid({ message: TOO_LARGE })
    return checkContent(reading, this)
  }
}

/** Reads and validates the folder form of a pack. Rejects when the disk does not let it read. */
export async function readPackFolder(path: string): Promise<Result<Pack>> {
  return new FolderReader(path).read()
}
