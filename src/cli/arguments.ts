import { parseArgs } from "node:util"
import { FORMATS, type Format } from "../format/limits.ts"
import { formatList } from "../format/manifest.ts"

/** The agent that `build --agent` puts alone in a pack, with what the person chose for that pack. */
export type AgentChoice = {
  readonly slug: string
  readonly name?: string
  readonly version?: string
}

export type Command =
  | { readonly name: "help" }
  | { readonly name: "version" }
  | {
      readonly name: "validate"
      readonly path: string
      readonly format?: Format
    }
  | {
      readonly name: "build"
      readonly folder: string
      readonly output?: string
      readonly agent?: AgentChoice
    }

/** The command line is wrong: the message goes to the person, with exit code 2. */
export class UsageError extends Error {}

const OPTIONS = {
  agent: { type: "string" },
  format: { type: "string" },
  help: { type: "boolean", short: "h" },
  name: { type: "string" },
  output: { type: "string", short: "o" },
  version: { type: "boolean", short: "v" },
} as const

type Values = {
  readonly agent?: string | undefined
  readonly format?: string | undefined
  readonly help?: boolean | undefined
  readonly name?: string | undefined
  readonly output?: string | undefined
  readonly version?: boolean | undefined
}

type Read = {
  readonly values: Values
  readonly positionals: readonly string[]
  /** What follows `--version` after `build`: the version of the pack that `--agent` writes. */
  readonly packVersion?: string
}

function parse(args: readonly string[]) {
  try {
    return parseArgs({
      args: [...args],
      allowPositionals: true,
      options: OPTIONS,
      tokens: true,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    throw new UsageError(message.replaceAll("\n", " "))
  }
}

/** `--version` alone shows the version of orbitpack, and `build --version 2.0.0` names one. */
function read(args: readonly string[]): Read {
  const { values, tokens } = parse(args)
  const build = tokens.findIndex(
    (token) => token.kind === "positional" && token.value === "build",
  )
  const named = tokens.findIndex(
    (token, at) =>
      at > build &&
      build >= 0 &&
      token.kind === "option" &&
      token.name === "version" &&
      tokens[at + 1]?.kind === "positional",
  )
  const taken = named >= 0 ? tokens[named + 1] : undefined
  const positionals = tokens.flatMap((token) =>
    token.kind === "positional" && token !== taken ? [token.value] : [],
  )
  if (taken?.kind !== "positional") return { values, positionals }
  const others = tokens.filter(
    (token) => token.kind === "option" && token.name === "version",
  )
  const version = others.length === 1 ? undefined : true
  return {
    values: { ...values, version },
    positionals,
    packVersion: taken.value,
  }
}

function agentChoice(
  values: Values,
  packVersion?: string,
): AgentChoice | undefined {
  const { agent, name } = values
  if (agent === undefined) {
    if (name !== undefined || packVersion !== undefined) {
      throw new UsageError("--name and --version <version> go with --agent")
    }
    return undefined
  }
  if (agent === "") throw new UsageError("--agent takes the slug of an agent")
  return {
    slug: agent,
    ...(name !== undefined && { name }),
    ...(packVersion !== undefined && { version: packVersion }),
  }
}

function build(
  paths: readonly string[],
  { values, packVersion }: Read,
): Command {
  const [folder = ".", ...rest] = paths
  if (rest.length > 0) throw new UsageError("build takes one folder")
  if (values.format !== undefined) {
    throw new UsageError("only validate takes --format")
  }
  const { output } = values
  if (output !== undefined && !output.endsWith(".pack")) {
    throw new UsageError("the name after --output must end in .pack")
  }
  const agent = agentChoice(values, packVersion)
  return {
    name: "build",
    folder,
    ...(output !== undefined && { output }),
    ...(agent && { agent }),
  }
}

function readFormat(value: string | undefined): Format | undefined {
  if (value === undefined) return undefined
  const format = FORMATS.find((known) => String(known) === value)
  if (format) return format
  throw new UsageError(`--format must be ${formatList("or")}`)
}

function validate(paths: readonly string[], { values }: Read): Command {
  for (const option of ["output", "agent", "name"] as const) {
    if (values[option] !== undefined) {
      throw new UsageError(`only build takes --${option}`)
    }
  }
  const [path, ...rest] = paths
  if (path === undefined || rest.length > 0) {
    throw new UsageError("validate takes one folder or .pack file")
  }
  const format = readFormat(values.format)
  return { name: "validate", path, ...(format && { format }) }
}

export function readCommand(args: readonly string[]): Command {
  const parsed = read(args)
  const { values, positionals } = parsed
  if (values.help) return { name: "help" }
  if (values.version) {
    if (positionals.length === 0) return { name: "version" }
    // Exit code 0 would say that the pack is valid.
    throw new UsageError("--version goes without a command")
  }

  const [name, ...paths] = positionals
  if (paths.includes("")) throw new UsageError("the path is empty")
  if (name === "build") return build(paths, parsed)
  if (name === "validate") return validate(paths, parsed)
  throw new UsageError(
    name === undefined ? "a command is missing" : `unknown command: ${name}`,
  )
}
