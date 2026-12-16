import { spawnSync } from "node:child_process"
import { readdirSync } from "node:fs"
import { join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"

export const ROOT = fileURLToPath(new URL("../../", import.meta.url))
export const CLI = join(ROOT, "dist/cli/main.js")

type Options = { readonly cwd?: string; readonly timeout?: number }

export function run(
  command: string,
  args: readonly string[],
  { cwd = ROOT, timeout = 120_000 }: Options = {},
) {
  const { status, stdout, stderr } = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout,
  })
  return { status, stdout, stderr }
}

export function orbitpack(args: readonly string[], cwd = ROOT) {
  return run(process.execPath, [CLI, ...args], { cwd })
}

/** The path of every file inside the folder, hidden ones too, with `/` on every system. */
export function filesIn(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map(({ name, parentPath }) => relative(folder, join(parentPath, name)))
    .map((path) => path.replaceAll(sep, "/"))
    .sort()
}
