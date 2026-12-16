import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, symlinkSync } from "node:fs"
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  truncate,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { onTestFinished } from "vitest"

/** No FIFOs, no devices, no sparse files, and file names that cannot have a colon or a line break. */
export const WINDOWS: boolean = process.platform === "win32"
/** Root reads what the permission bits refuse. */
export const NO_PERMISSIONS: boolean = WINDOWS || process.getuid?.() === 0
export const NO_LINKS: boolean = !canLink()

function canLink(): boolean {
  const folder = mkdtempSync(join(tmpdir(), "orbitpack-"))
  try {
    symlinkSync("target", join(folder, "link"))
    return true
  } catch {
    return false
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** A temporary folder with these files, removed after the test. A path that ends in "/" is an empty folder. */
export async function folderOf(
  files: ReadonlyMap<string, Uint8Array> = new Map(),
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "orbitpack-"))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  for (const [path, content] of files) {
    const isFolder = path.endsWith("/")
    const target = join(root, path)
    await mkdir(isFolder ? target : dirname(target), { recursive: true })
    if (!isFolder) await writeFile(target, content)
  }
  return root
}

export function makeFifo(path: string): void {
  execFileSync("mkfifo", [path])
}

/** Any use fails until the end of the test, when the folder must be removable again. */
export async function forbid(path: string): Promise<void> {
  await chmod(path, 0)
  onTestFinished(() => chmod(path, 0o700))
}

/** Larger than any buffer in Node, so reading it whole fails. It takes no space on the disk. */
export async function makeHuge(path: string): Promise<void> {
  await writeFile(path, "")
  await truncate(path, 2 ** 40)
}

export async function namesIn(folder: string): Promise<string[]> {
  return (await readdir(folder)).sort()
}
