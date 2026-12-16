import { parseArgs } from "node:util"

export type Command =
  | { readonly name: "help" }
  | { readonly name: "version" }
  | { readonly name: "validate"; readonly path: string }
  | {
      readonly name: "build"
      readonly folder: string
      readonly output?: string
    }

/** The command line is wrong: the message goes to the person, with exit code 2. */
export class UsageError extends Error {}

function parse(args: readonly string[]) {
  try {
    return parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        help: { type: "boolean", short: "h" },
        output: { type: "string", short: "o" },
        version: { type: "boolean", short: "v" },
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    throw new UsageError(message.replaceAll("\n", " "))
  }
}

function build(paths: readonly string[], output: string | undefined): Command {
  const [folder = ".", ...rest] = paths
  if (rest.length > 0) throw new UsageError("build takes one folder")
  if (output === undefined) return { name: "build", folder }
  if (!output.endsWith(".pack")) {
    throw new UsageError("the name after --output must end in .pack")
  }
  return { name: "build", folder, output }
}

export function readCommand(args: readonly string[]): Command {
  const { values, positionals } = parse(args)
  if (values.help) return { name: "help" }
  if (values.version) {
    if (positionals.length === 0) return { name: "version" }
    // Exit code 0 would say that the pack is valid.
    throw new UsageError("--version goes without a command")
  }

  const [name, ...paths] = positionals
  if (paths.includes("")) throw new UsageError("the path is empty")
  if (name === "build") return build(paths, values.output)
  if (values.output !== undefined) {
    throw new UsageError("only build takes --output")
  }
  if (name === "validate") {
    const [path, ...rest] = paths
    if (path === undefined || rest.length > 0) {
      throw new UsageError("validate takes one folder or .pack file")
    }
    return { name: "validate", path }
  }
  throw new UsageError(
    name === undefined ? "a command is missing" : `unknown command: ${name}`,
  )
}
