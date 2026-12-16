import { createHash } from "node:crypto"
import { stat } from "node:fs/promises"
import { resolve } from "node:path"
import { openPack } from "../disk/open-pack.ts"
import { saveFile } from "../disk/save-file.ts"
import { decodePack, encodePack } from "../format/pack.ts"
import type { Problem } from "../format/problem.ts"
import { type Command, readCommand, UsageError } from "./arguments.ts"
import {
  builtMessage,
  diskMessage,
  failureMessage,
  HELP,
  packMessage,
  problemsMessage,
  usageMessage,
} from "./messages.ts"

export const EXIT = { valid: 0, invalid: 1, failed: 2 } as const

type ExitCode = (typeof EXIT)[keyof typeof EXIT]

export type Surroundings = {
  readonly cwd: string
  readonly version: string
  readonly out: (text: string) => void
  readonly err: (text: string) => void
}

type Build = Extract<Command, { name: "build" }>

function refuse(
  path: string,
  problems: readonly Problem[],
  { err }: Surroundings,
): ExitCode {
  err(problemsMessage(path, problems))
  return EXIT.invalid
}

async function validate(path: string, around: Surroundings): Promise<ExitCode> {
  const pack = await openPack(resolve(around.cwd, path))
  if (!pack.ok) return refuse(path, pack.problems, around)
  around.out(packMessage(pack.value))
  return EXIT.valid
}

async function build(
  { folder, output }: Build,
  around: Surroundings,
): Promise<ExitCode> {
  const source = resolve(around.cwd, folder)
  if (!(await stat(source)).isDirectory()) {
    throw new UsageError("build takes a folder, and this is a file")
  }
  const pack = await openPack(source)
  if (!pack.ok) return refuse(folder, pack.problems, around)
  const file = encodePack(pack.value.files)
  if (!file.ok) return refuse(folder, file.problems, around)
  const target = output ?? `${pack.value.manifest.name}.pack`
  const built = decodePack(file.value)
  if (!built.ok) return refuse(target, built.problems, around)

  await saveFile(resolve(around.cwd, target), file.value)
  const sha256 = createHash("sha256").update(file.value).digest("hex")
  around.out(packMessage(built.value))
  around.out(builtMessage(target, file.value.byteLength, sha256))
  return EXIT.valid
}

async function runCommand(
  command: Command,
  around: Surroundings,
): Promise<ExitCode> {
  switch (command.name) {
    case "help":
      around.out(HELP)
      return EXIT.valid
    case "version":
      around.out(`${around.version}\n`)
      return EXIT.valid
    case "validate":
      return validate(command.path, around)
    case "build":
      return build(command, around)
  }
}

export async function run(
  args: readonly string[],
  around: Surroundings,
): Promise<ExitCode> {
  try {
    return await runCommand(readCommand(args), around)
  } catch (error) {
    around.err(
      error instanceof UsageError
        ? usageMessage(error.message)
        : failureMessage(diskMessage(error)),
    )
    return EXIT.failed
  }
}
