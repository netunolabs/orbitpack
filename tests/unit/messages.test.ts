import fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  agentMessage,
  builtMessage,
  diskMessage,
  failureMessage,
  packMessage,
  problemsMessage,
  usageMessage,
} from "../../src/cli/messages.ts"
import type { Pack } from "../../src/format/content.ts"
import { packFiles } from "../support/pack.ts"

const HOSTILE = [
  "::error::",
  "##[error]",
  "###[group]",
  "##vso[task.setvariable variable=PATH]",
  "##teamcity[buildStop]",
  "\n",
  "\r",
  "\u001b[2J",
  "\u009b31m",
  "\u202e",
  "\u2028",
  " ",
]
const hostileText = fc
  .array(fc.oneof(fc.constantFrom(...HOSTILE), fc.string({ unit: "binary" })))
  .map((parts) => parts.join(""))

/** What a terminal obeys, and what CI systems read as a command: `##[` and `##vso[` count anywhere in a line. */
function expectSafe(output: string): void {
  expect(output).toMatch(/\n$/)
  for (const line of output.slice(0, -1).split("\n")) {
    expect(line).not.toMatch(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u)
    expect(line).not.toMatch(/^\s*::|##/)
  }
}

function packOfAgents(total: number): Pack {
  const agents = Array.from({ length: total }, (_, index) => `a${index}`)
  return {
    manifest: { format: 1, name: "marketing", version: "1.0.0", agents },
    agents: agents.map((slug) => ({ slug, prompt: "x" })),
    files: packFiles(),
  }
}

function diskError(code: string, path?: string): Error {
  return Object.assign(new Error(`${code}: raw words`), { code, path })
}

describe("problemsMessage", () => {
  it("shows the place of each problem when there is one", () => {
    const problems = [
      {
        code: "empty-value",
        path: "pack.yaml",
        line: 3,
        message: "name is empty",
      },
      {
        code: "missing-file",
        path: "agents/ads/prompt.md",
        message: "is missing",
      },
      { code: "too-large", message: "is larger than 10 MiB" },
    ] as const
    expect(problemsMessage("marketing", problems)).toBe(
      [
        "✗ marketing: 3 problems",
        "",
        "  pack.yaml:3  name is empty",
        "  agents/ads/prompt.md  is missing",
        "  is larger than 10 MiB",
        "",
        "",
      ].join("\n"),
    )
  })

  it.each([
    [1, "1 problem", undefined],
    [2, "2 problems", undefined],
    [50, "50 problems", undefined],
    [51, "51 problems", "  and 1 more problem"],
    [52, "52 problems", "  and 2 more problems"],
  ])("lists at most 50 of %i problems", (total, title, rest) => {
    const problems = Array.from({ length: total }, (_, index) => ({
      code: "unknown-file" as const,
      message: `problem ${index}`,
    }))
    const shown = problems.slice(0, 50).map(({ message }) => `  ${message}`)
    expect(problemsMessage("x", problems).split("\n")).toEqual([
      `✗ x: ${title}`,
      "",
      ...shown,
      ...(rest === undefined ? [] : [rest]),
      "",
      "",
    ])
  })

  it.each([
    [50, "more than 50 problems", undefined],
    [1000, "more than 1000 problems", "  and more than 950 more problems"],
  ])("says that a list of %i was cut", (total, title, rest) => {
    const problems = Array.from({ length: total }, (_, index) => ({
      code: "unknown-file" as const,
      message: `problem ${index}`,
    }))
    const more = { code: "too-many-problems", message: "has more" } as const
    const lines = problemsMessage("x", [...problems, more]).split("\n")
    expect(lines[0]).toBe(`✗ x: ${title}`)
    expect(lines.slice(51)).toEqual([
      "  problem 49",
      ...(rest === undefined ? [] : [rest]),
      "",
      "",
    ])
  })

  it.each([
    ["a b.md", '"a b.md"'],
    ["", '""'],
    ["::error::x", '"::error::x"'],
    ["-rf", "-rf"],
    ["a\n::error::b", '"a\\u{000A}::error::b"'],
    ["\u001b[31mred", '"\\u{001B}[31mred"'],
    ["gpj.\u202eexe", '"gpj.\\u{202E}exe"'],
    ["caf\u00e9", '"caf\u00e9"'],
  ])("quotes a strange path: %j", (path, shown) => {
    const message = problemsMessage("x", [
      { code: "unknown-file", path, line: 2, message: "is bad" },
    ])
    expect(message.split("\n")[2]).toBe(`  ${shown}:2  is bad`)
  })

  it("is safe to print for any path and any text", () => {
    fc.assert(
      fc.property(hostileText, hostileText, (text, path) => {
        const message = `agent ${text} is not a slug`
        const code = "bad-slug"
        const output = problemsMessage(text, [
          { code, path, message },
          { code, message },
        ])
        expectSafe(output)
        expect(output.split("\n")).toHaveLength(6)
      }),
    )
  })
})

describe("packMessage", () => {
  it.each([
    [1, "1 agent"],
    [2, "2 agents"],
  ])("counts %i", (total, agents) => {
    expect(packMessage(packOfAgents(total))).toBe(
      `✓ marketing 1.0.0, ${agents}\n`,
    )
  })

  it("shows what each agent asks for, and leaves out the ones that only talk", () => {
    const pack = packOfAgents(4)
    const settings = [
      {
        defaultModel: "example/large-1",
        capabilities: { files: "write", shell: true },
        limits: { steps: 40, commandMs: 60_000 },
      },
      {},
      { capabilities: { files: "read" } },
      { capabilities: {}, limits: {} },
    ] as const
    const agents = pack.agents.map((agent, index) => ({
      ...agent,
      ...settings[index],
    }))
    expect(packMessage({ ...pack, agents })).toBe(
      [
        "✓ marketing 1.0.0, 4 agents",
        "  a0  model: example/large-1, files: write, shell: true, maxSteps: 40, commandDeadlineMs: 60000",
        "  a2  files: read",
        "",
      ].join("\n"),
    )
  })

  it("never leaves out a shell, however many agents there are", () => {
    const pack = packOfAgents(500)
    const agents = pack.agents.map((agent) => ({
      ...agent,
      capabilities: { shell: true },
    }))
    const lines = packMessage({ ...pack, agents }).split("\n")
    expect(lines.filter((line) => line.endsWith("shell: true"))).toHaveLength(
      500,
    )
  })
})

describe("packMessage and agentMessage in format 3", () => {
  const agent = {
    slug: "ads",
    name: "Ad writer",
    prompt: "x",
    defaultModel: "example/large-1",
    capabilities: { files: "read" },
    limits: { steps: 4, turnMs: 5, commandMs: 6 },
  } as const

  it("use the words of agent.yaml", () => {
    const pack = packOfAgents(1)
    const manifest = { ...pack.manifest, format: 3 } as const
    expect(packMessage({ ...pack, manifest, agents: [agent] })).toBe(
      "✓ marketing 1.0.0, 1 agent\n  ads  default_model: example/large-1, files: read, steps: 4, turn_ms: 5, command_ms: 6\n",
    )
  })

  it("name one agent and its format", () => {
    expect(agentMessage(agent, 3)).toBe(
      "✓ agent ads, format 3\n  ads  default_model: example/large-1, files: read, steps: 4, turn_ms: 5, command_ms: 6\n",
    )
    expect(agentMessage({ slug: "ads", prompt: "x" }, 1)).toBe(
      "✓ agent ads, format 1\n",
    )
  })
})

describe("builtMessage", () => {
  it.each([
    ["x.pack", 0, "  x.pack  0.0 KiB  sha256:abc\n"],
    ["dist/x.pack", 1536, "  dist/x.pack  1.5 KiB  sha256:abc\n"],
    ["::error::x.pack", 1024, '  "::error::x.pack"  1.0 KiB  sha256:abc\n'],
  ])("shows %s with %i bytes", (path, size, message) => {
    expect(builtMessage(path, size, "abc")).toBe(message)
  })

  it("is safe to print for any path", () => {
    fc.assert(
      fc.property(hostileText, (path) => {
        expectSafe(builtMessage(`${path}.pack`, 1, "abc"))
      }),
    )
  })
})

describe("diskMessage", () => {
  it.each([
    ["EACCES", 'no permission to use "a/x.pack"'],
    ["EPERM", 'no permission to use "a/x.pack"'],
    ["EISDIR", 'there is a folder at "a/x.pack"'],
    ["ENOENT", 'there is nothing at "a/x.pack"'],
    ["ENOTDIR", 'there is nothing at "a/x.pack"'],
    ["ENOSPC", "ENOSPC: raw words"],
  ])("says %s in words when it is a common one", (code, message) => {
    expect(diskMessage(diskError(code, "a/x.pack"))).toBe(message)
  })

  it("keeps the end of a long path, which is what the person mistyped", () => {
    const path = `/${"folder/".repeat(20)}typo.pack`
    expect(diskMessage(diskError("ENOENT", path))).toBe(
      `there is nothing at "${path}"`,
    )
  })

  it.each([
    [diskError("ENOENT"), "ENOENT: raw words"],
    [new TypeError("other words"), "other words"],
    ["not an error", "not an error"],
  ])("falls back to the words of the error: %s", (error, message) => {
    expect(diskMessage(error)).toBe(message)
  })
})

describe("failureMessage and usageMessage", () => {
  it("say who is talking, and how to get help after a wrong command", () => {
    expect(failureMessage("it broke")).toBe("orbitpack: it broke\n")
    expect(usageMessage("it broke")).toBe(
      "orbitpack: it broke\nRun orbitpack --help to see the commands.\n",
    )
  })

  it("are safe to print for any text", () => {
    fc.assert(
      fc.property(hostileText, (text) => {
        expectSafe(failureMessage(text))
        expectSafe(usageMessage(diskMessage(diskError("ENOENT", text))))
      }),
    )
  })
})
