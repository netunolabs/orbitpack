import { createHash } from "node:crypto"
import { stat } from "node:fs/promises"
import { resolve } from "node:path"
import { isAgentFolder, openAgent } from "../disk/open-agent.ts"
import { openPack } from "../disk/open-pack.ts"
import { saveFile } from "../disk/save-file.ts"
import type { Pack } from "../format/content.ts"
import { decodePack } from "../format/decode-pack.ts"
import { SLUG, VERSION } from "../format/fields.ts"
import { NEWEST_FORMAT } from "../format/limits.ts"
import { oneAgentFiles } from "../format/one-agent.ts"
import { encodePack } from "../format/pack.ts"
import type { Problem } from "../format/problem.ts"
import type { Files } from "../format/tar.ts"
import { quote } from "../format/text.ts"
import {
  type AgentChoice,
  type Command,
  readCommand,
  UsageError,
} from "./arguments.ts"
import {
  agentMessage,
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

type Validate = Extract<Command, { name: "validate" }>
type Build = Extract<Command, { name: "build" }>

function refuse(
  path: string,
  problems: readonly Problem[],
  { err }: Surroundings,
): ExitCode {
  err(problemsMessage(path, problems))
  return EXIT.invalid
}

async function validate(
  { path, format }: Validate,
  around: Surroundings,
): Promise<ExitCode> {
  const source = resolve(around.cwd, path)
  if (await isAgentFolder(source)) {
    const chosen = format ?? NEWEST_FORMAT
    const agent = await openAgent(source, { format: chosen })
    if (!agent.ok) return refuse(path, agent.problems, around)
    around.out(agentMessage(agent.value, chosen))
    return EXIT.valid
  }
  if (format !== undefined) {
    throw new UsageError(
      "--format is for the folder of one agent: a pack says its format in pack.yaml",
    )
  }
  const pack = await openPack(source)
  if (!pack.ok) return refuse(path, pack.problems, around)
  around.out(packMessage(pack.value))
  return EXIT.valid
}

/** The name and the version are checked here, because they come from the person and not from a pack. */
function chosenFiles(pack: Pack, agent: AgentChoice): Files {
  const { manifest } = pack
  const name = agent.name ?? `${manifest.name}-${agent.slug}`
  const version = agent.version ?? manifest.version
  const wrongName = SLUG.check(name)
  if (wrongName) {
    const fix = agent.name === undefined ? ": choose one with --name" : ""
    throw new UsageError(`the name of the pack ${wrongName}${fix}`)
  }
  const wrongVersion = VERSION.check(version)
  if (wrongVersion) throw new UsageError(`--version ${wrongVersion}`)
  const files = oneAgentFiles(pack, { slug: agent.slug, name, version })
  if (!files) {
    throw new UsageError(`${manifest.name} has no agent ${quote(agent.slug)}`)
  }
  return files
}

async function sourceFolder(folder: string, cwd: string): Promise<string> {
  const source = resolve(cwd, folder)
  if (!(await stat(source)).isDirectory()) {
    throw new UsageError("build takes a folder, and this is a file")
  }
  if (await isAgentFolder(source)) {
    throw new UsageError(
      "build takes the folder of a pack: for one agent, give its pack and --agent <slug>",
    )
  }
  return source
}

async function build(
  { folder, output, agent }: Build,
  around: Surroundings,
): Promise<ExitCode> {
  const pack = await openPack(await sourceFolder(folder, around.cwd))
  if (!pack.ok) return refuse(folder, pack.problems, around)
  const files = agent ? chosenFiles(pack.value, agent) : pack.value.files
  const file = encodePack(files)
  if (!file.ok) return refuse(folder, file.problems, around)
  const built = decodePack(file.value)
  if (!built.ok) return refuse(folder, built.problems, around)
  const target = output ?? `${built.value.manifest.name}.pack`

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
      return validate(command, around)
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
