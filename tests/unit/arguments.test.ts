import { describe, expect, it } from "vitest"
import { readCommand, UsageError } from "../../src/cli/arguments.ts"

function messageOf(args: readonly string[]): string {
  try {
    readCommand(args)
  } catch (error) {
    if (error instanceof UsageError) return error.message
    throw error
  }
  return "no error"
}

describe("readCommand", () => {
  it.each([
    [["validate", "marketing"], { name: "validate", path: "marketing" }],
    [["validate", "a b.pack"], { name: "validate", path: "a b.pack" }],
    [["validate", "--", "-x.pack"], { name: "validate", path: "-x.pack" }],
    [["--", "validate", "--help"], { name: "validate", path: "--help" }],
    [["build"], { name: "build", folder: "." }],
    [["build", "marketing"], { name: "build", folder: "marketing" }],
    [["build", "--", "-o"], { name: "build", folder: "-o" }],
  ])("reads %j", (args, command) => {
    expect(readCommand(args)).toEqual(command)
  })

  it.each([
    [["build", "marketing", "-o", "x.pack"]],
    [["build", "-o", "x.pack", "marketing"]],
    [["-o", "x.pack", "build", "marketing"]],
    [["build", "marketing", "-ox.pack"]],
    [["build", "marketing", "--output", "x.pack"]],
    [["build", "marketing", "--output=x.pack"]],
    [["build", "marketing", "-o", "y.pack", "-o", "x.pack"]],
  ])("takes the output anywhere, and the last one counts: %j", (args) => {
    expect(readCommand(args)).toEqual({
      name: "build",
      folder: "marketing",
      output: "x.pack",
    })
  })

  it.each([
    [["--help"], "help"],
    [["-h"], "help"],
    [["-h", "-h"], "help"],
    [["build", "a", "b", "--help"], "help"],
    [["unknown", "-h"], "help"],
    [["-vh"], "help"],
    [["--version"], "version"],
    [["-v"], "version"],
  ])("reads %j as %s, whatever else is there", (args, name) => {
    expect(readCommand(args)).toEqual({ name })
  })

  it.each([
    [[], "a command is missing"],
    [["--"], "a command is missing"],
    [[""], "unknown command: "],
    [["publish"], "unknown command: publish"],
    [["Build"], "unknown command: Build"],
    [["-"], "unknown command: -"],
    [["validate"], "validate takes one folder or .pack file"],
    [["validate", "a", "b"], "validate takes one folder or .pack file"],
    [["validate", "a", "-o", "x.pack"], "only build takes --output"],
    [["build", "a", "b"], "build takes one folder"],
    [["validate", "a", "-v"], "--version goes without a command"],
    [["-v", "build"], "--version goes without a command"],
    [["build", "-o", "x.txt"], "the name after --output must end in .pack"],
    [["build", "-o", "x.PACK"], "the name after --output must end in .pack"],
    [["build", "-o", "x.pack/"], "the name after --output must end in .pack"],
    [["build", "--output="], "the name after --output must end in .pack"],
    [["build", "-o", ""], "the name after --output must end in .pack"],
    [["build", "-o"], "Option '-o, --output <value>' argument missing"],
    [["build", "--output"], "Option '-o, --output <value>' argument missing"],
    [["--help=yes"], "Option '-h, --help' does not take an argument"],
  ])("refuses %j", (args, message) => {
    expect(messageOf(args)).toBe(message)
  })

  it.each([[["validate", ""]], [["build", ""]]])(
    "does not take an empty path for the current folder: %j",
    (args) => {
      expect(messageOf(args)).toBe("the path is empty")
    },
  )

  it.each(["--verbose", "-x", "--no-help", "--out", "--__proto__"])(
    "refuses the unknown option %s",
    (option) => {
      expect(messageOf(["build", option])).toMatch(
        `Unknown option '${option}'. `,
      )
    },
  )

  it("keeps the message on one line when an option takes the place of the file", () => {
    const message = messageOf(["build", "-o", "--help"])
    expect(message).toMatch(/^Option '-o' argument is ambiguous\. Did you /)
    expect(message).not.toContain("\n")
  })
})
