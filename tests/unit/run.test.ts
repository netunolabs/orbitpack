import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { HELP } from "../../src/cli/messages.ts"
import { run } from "../../src/cli/run.ts"
import {
  folderOf,
  forbid,
  NO_PERMISSIONS,
  namesIn,
  WINDOWS,
} from "../support/disk.ts"
import {
  AGENT_YAML,
  MANIFEST,
  MANIFEST_2,
  MANIFEST_3,
  packFiles,
  packFiles3,
} from "../support/pack.ts"

const VALID = "✓ marketing 1.0.0, 1 agent\n"
const SEE_HELP = "Run orbitpack --help to see the commands.\n"
const INVALID =
  "✗ marketing: 1 problem\n\n  notes.txt  is not part of the pack format\n\n"

async function orbitpack(cwd: string, ...args: readonly string[]) {
  let out = ""
  let err = ""
  const exit = await run(args, {
    cwd,
    version: "1.2.3",
    out: (text) => {
      out += text
    },
    err: (text) => {
      err += text
    },
  })
  return { exit, out, err }
}

/** A folder with the source of a pack in marketing/. */
async function workFolder(
  changes?: Parameters<typeof packFiles>[0],
): Promise<string> {
  const files = [...packFiles(changes)].map(
    ([path, content]) => [`marketing/${path}`, content] as const,
  )
  return folderOf(new Map(files))
}

describe("run", () => {
  it.each([
    [["--help"], HELP],
    [["--version"], "1.2.3\n"],
  ])("answers %j on the standard output", async (args, out) => {
    expect(await orbitpack("", ...args)).toEqual({ exit: 0, out, err: "" })
  })

  it("exits with 2 and points at the help when the command is wrong", async () => {
    expect(await orbitpack("", "publish")).toEqual({
      exit: 2,
      out: "",
      err: `orbitpack: unknown command: publish\n${SEE_HELP}`,
    })
  })
})

describe("run validate", () => {
  it("accepts a folder and the .pack file built from it", async () => {
    const cwd = await workFolder()
    const valid = { exit: 0, out: VALID, err: "" }
    expect(await orbitpack(cwd, "validate", "marketing")).toEqual(valid)
    await orbitpack(cwd, "build", "marketing")
    expect(await orbitpack(cwd, "validate", "marketing.pack")).toEqual(valid)
  })

  it("shows what the agents of format 2 ask for", async () => {
    const cwd = await workFolder({ "pack.yaml": MANIFEST_2 })
    const out = `${VALID}  ads  model: example/large-1, files: write, shell: true, maxSteps: 40, commandDeadlineMs: 60000\n`
    const valid = { exit: 0, out, err: "" }
    expect(await orbitpack(cwd, "validate", "marketing")).toEqual(valid)
    const built = await orbitpack(cwd, "build", "marketing")
    expect(built.out.startsWith(`${out}  marketing.pack  `)).toBe(true)
    expect(await orbitpack(cwd, "validate", "marketing.pack")).toEqual(valid)
  })

  it("exits with 1 and lists the problems of an invalid pack", async () => {
    const cwd = await workFolder({ "notes.txt": "x" })
    expect(await orbitpack(cwd, "validate", "marketing")).toEqual({
      exit: 1,
      out: "",
      err: INVALID,
    })
  })

  it("exits with 2 when there is nothing at the path", async () => {
    const cwd = await folderOf()
    expect(await orbitpack(cwd, "validate", "nothing")).toEqual({
      exit: 2,
      out: "",
      err: `orbitpack: there is nothing at "${join(cwd, "nothing")}"\n`,
    })
  })

  it.skipIf(NO_PERMISSIONS)(
    "exits with 2 when a file cannot be read",
    async () => {
      const cwd = await workFolder()
      const prompt = join(cwd, "marketing/agents/ads/prompt.md")
      await forbid(prompt)
      expect(await orbitpack(cwd, "validate", "marketing")).toEqual({
        exit: 2,
        out: "",
        err: `orbitpack: no permission to use "${prompt}"\n`,
      })
    },
  )

  it.skipIf(WINDOWS)("escapes the names that a pack brings", async () => {
    const cwd = await workFolder({
      "::error::a": "x",
      "\u001b[2Jb": "x",
      "c\n::error::d": "x",
      "agents/ads/\u202egpj.exe": "x",
    })
    const { err } = await orbitpack(cwd, "validate", "marketing")
    expect(err.split("\n")).toEqual([
      "✗ marketing: 4 problems",
      "",
      '  "\\u{001B}[2Jb"  is not part of the pack format',
      '  "::error::a"  is not part of the pack format',
      '  "agents/ads/\\u{202E}gpj.exe"  is not part of the pack format',
      '  "c\\u{000A}::error::d"  is not part of the pack format',
      "",
      "",
    ])
  })

  it("never prints the old command syntax of GitHub Actions", async () => {
    const cwd = await workFolder({
      "##[error]a": "x",
      "pack.yaml": `${MANIFEST}"##[error]b": 1\n`,
    })
    const { exit, err } = await orbitpack(cwd, "validate", "marketing")
    expect(exit).toBe(1)
    expect(err).not.toContain("##[")
  })
})

describe("run build", () => {
  it("writes <name>.pack in the current folder, and only there", async () => {
    const cwd = await workFolder()
    const { exit, out, err } = await orbitpack(cwd, "build", "marketing")
    const file = await readFile(join(cwd, "marketing.pack"))
    const sha256 = createHash("sha256").update(file).digest("hex")
    const size = `${(file.byteLength / 1024).toFixed(1)} KiB`
    expect({ exit, out, err }).toEqual({
      exit: 0,
      out: `${VALID}  marketing.pack  ${size}  sha256:${sha256}\n`,
      err: "",
    })
    expect(await namesIn(cwd)).toEqual(["marketing", "marketing.pack"])
    expect(await namesIn(join(cwd, "marketing"))).toEqual([
      "agents",
      "pack.yaml",
    ])
  })

  it("gives the same bytes when it runs again inside its own folder", async () => {
    const cwd = join(await workFolder(), "marketing")
    const first = await orbitpack(cwd, "build")
    const file = await readFile(join(cwd, "marketing.pack"))
    expect(first.exit).toBe(0)
    expect(await orbitpack(cwd, "build")).toEqual(first)
    expect(await readFile(join(cwd, "marketing.pack"))).toEqual(file)
  })

  it("writes where --output says, from the current folder", async () => {
    const cwd = await workFolder()
    await mkdir(join(cwd, "dist"))
    const built = await orbitpack(
      cwd,
      "build",
      "marketing",
      "-o",
      "dist/x.pack",
    )
    expect(built.exit).toBe(0)
    expect(built.out).toMatch(/^ {2}dist\/x\.pack {2}/m)
    expect(await namesIn(join(cwd, "dist"))).toEqual(["x.pack"])
    expect(await namesIn(cwd)).toEqual(["dist", "marketing"])
  })

  it("leaves the previous file as it was when the pack is invalid", async () => {
    const cwd = await workFolder({ "notes.txt": "x" })
    await writeFile(join(cwd, "marketing.pack"), "previous")
    expect(await orbitpack(cwd, "build", "marketing")).toEqual({
      exit: 1,
      out: "",
      err: INVALID,
    })
    expect(await readFile(join(cwd, "marketing.pack"), "utf8")).toBe("previous")
    expect(await namesIn(cwd)).toEqual(["marketing", "marketing.pack"])
  })

  it.each(["../../x", "/x", "..", "a/b"])(
    "never writes outside for the name %s",
    async (name) => {
      const manifest = MANIFEST.replace("marketing", name)
      const root = await workFolder({ "pack.yaml": manifest })
      const cwd = join(root, "a/b")
      await mkdir(cwd, { recursive: true })
      const { exit, err } = await orbitpack(cwd, "build", "../../marketing")
      expect(exit).toBe(1)
      expect(err).toContain(`pack.yaml:2  name "${name}" is not a slug: `)
      expect(await namesIn(root)).toEqual(["a", "marketing"])
      expect(await namesIn(cwd)).toEqual([])
    },
  )

  it("refuses a file", async () => {
    const cwd = await workFolder()
    await orbitpack(cwd, "build", "marketing")
    expect(await orbitpack(cwd, "build", "marketing.pack")).toEqual({
      exit: 2,
      out: "",
      err: `orbitpack: build takes a folder, and this is a file\n${SEE_HELP}`,
    })
  })

  it("says that the folder of the output is missing", async () => {
    const cwd = await workFolder()
    const args = ["build", "marketing", "-o", "missing/x.pack"]
    expect(await orbitpack(cwd, ...args)).toEqual({
      exit: 2,
      out: "",
      err: `orbitpack: there is nothing at "${join(cwd, "missing")}"\n`,
    })
  })

  it("says that the output is a folder", async () => {
    const cwd = await workFolder()
    await mkdir(join(cwd, "x.pack"))
    const why = WINDOWS ? "no permission to use" : "there is a folder at"
    expect(await orbitpack(cwd, "build", "marketing", "-o", "x.pack")).toEqual({
      exit: 2,
      out: "",
      err: `orbitpack: ${why} "${join(cwd, "x.pack")}"\n`,
    })
    expect(await namesIn(cwd)).toEqual(["marketing", "x.pack"])
  })
})

/** A folder with the files of one agent in ads/. */
async function agentWorkFolder(
  files: Readonly<Record<string, string>>,
): Promise<string> {
  const entries = Object.entries(files).map(
    ([name, content]) => [`ads/${name}`, Buffer.from(content)] as const,
  )
  return folderOf(new Map(entries))
}

const SETTINGS_3 =
  "  ads  default_model: example/large-1, files: write, shell: true, steps: 40, turn_ms: 600000, command_ms: 60000\n"

describe("run validate, with format 3", () => {
  it("shows what the agents of format 3 ask for, in the words of agent.yaml", async () => {
    const cwd = await workFolder(Object.fromEntries(packFiles3()))
    const out = `${VALID}${SETTINGS_3}`
    expect(await orbitpack(cwd, "validate", "marketing")).toEqual({
      exit: 0,
      out,
      err: "",
    })
  })

  it("checks the folder of one agent, by format 3 by default", async () => {
    const cwd = await agentWorkFolder({
      "agent.yaml": AGENT_YAML,
      "prompt.md": "You write ads.",
    })
    expect(await orbitpack(cwd, "validate", "ads")).toEqual({
      exit: 0,
      out: `✓ agent ads, format 3\n${SETTINGS_3}`,
      err: "",
    })
  })

  it("checks the folder of one agent by the format that --format says", async () => {
    const cwd = await agentWorkFolder({ "prompt.md": "You write ads." })
    expect(await orbitpack(cwd, "validate", "ads", "--format", "1")).toEqual({
      exit: 0,
      out: "✓ agent ads, format 1\n",
      err: "",
    })
    expect(await orbitpack(cwd, "validate", "ads")).toEqual({
      exit: 1,
      out: "",
      err: "✗ ads: 1 problem\n\n  agent.yaml  is missing\n\n",
    })
  })

  it("refuses --format for a pack, which says its format itself", async () => {
    const cwd = await workFolder()
    expect(
      await orbitpack(cwd, "validate", "marketing", "--format", "3"),
    ).toEqual({
      exit: 2,
      out: "",
      err: `orbitpack: --format is for the folder of one agent: a pack says its format in pack.yaml\n${SEE_HELP}`,
    })
  })
})

describe("run build --agent", () => {
  const changes3 = {
    ...Object.fromEntries(packFiles3()),
    "pack.yaml": `${MANIFEST_3}  - seo\n`,
    "agents/seo/agent.yaml": "name: Search editor\n",
    "agents/seo/prompt.md": "You check pages.",
  }

  it("writes a pack with only that agent, named <pack>-<slug>, in the same format", async () => {
    const cwd = await workFolder(changes3)
    const built = await orbitpack(cwd, "build", "marketing", "--agent", "ads")
    expect(built.exit).toBe(0)
    expect(built.out).toMatch(
      /^✓ marketing-ads 1\.0\.0, 1 agent\n {2}ads {2}default_model: .*\n {2}marketing-ads\.pack {2}/,
    )
    expect(await namesIn(cwd)).toEqual(["marketing", "marketing-ads.pack"])
    expect(await orbitpack(cwd, "validate", "marketing-ads.pack")).toEqual({
      exit: 0,
      out: `✓ marketing-ads 1.0.0, 1 agent\n${SETTINGS_3}`,
      err: "",
    })
  })

  it("takes the name, the version and the output that the person gives", async () => {
    const cwd = await workFolder({ "pack.yaml": MANIFEST_2 })
    const args = ["--agent", "ads", "--name", "solo", "--version", "2.0.0"]
    const built = await orbitpack(
      cwd,
      "build",
      "marketing",
      ...args,
      "-o",
      "x.pack",
    )
    expect(built.exit).toBe(0)
    expect(built.out.split("\n")[0]).toBe("✓ solo 2.0.0, 1 agent")
    expect(await namesIn(cwd)).toEqual(["marketing", "x.pack"])
  })

  it.each([
    [["--agent", "seo"], 'marketing has no agent "seo"'],
    [
      ["--agent", "ads", "--name", "Solo"],
      'the name of the pack "Solo" is not a slug: use lowercase letters, digits and single hyphens, such as "social-media"',
    ],
    [
      ["--agent", "ads", "--version", "2"],
      '--version "2" is not a full SemVer version, such as "1.0.0"',
    ],
  ])("exits with 2 for %j", async (args, message) => {
    const cwd = await workFolder()
    expect(await orbitpack(cwd, "build", "marketing", ...args)).toEqual({
      exit: 2,
      out: "",
      err: `orbitpack: ${message}\n${SEE_HELP}`,
    })
    expect(await namesIn(cwd)).toEqual(["marketing"])
  })

  it("asks for --name when <pack>-<slug> is too long for a name", async () => {
    const long = "a".repeat(61)
    const cwd = await workFolder({
      "pack.yaml": MANIFEST.replace("name: marketing", `name: ${long}`),
    })
    const { exit, err } = await orbitpack(
      cwd,
      "build",
      "marketing",
      "--agent",
      "ads",
    )
    expect(exit).toBe(2)
    expect(err).toContain(
      `has more than 64 characters: choose one with --name\n`,
    )
  })

  it("exits with 1 when the source pack is invalid", async () => {
    const cwd = await workFolder({ "notes.txt": "x" })
    expect(
      await orbitpack(cwd, "build", "marketing", "--agent", "ads"),
    ).toEqual({
      exit: 1,
      out: "",
      err: INVALID,
    })
  })

  it("does not build the folder of one agent", async () => {
    const cwd = await agentWorkFolder({
      "agent.yaml": AGENT_YAML,
      "prompt.md": "x",
    })
    expect(await orbitpack(cwd, "build", "ads")).toEqual({
      exit: 2,
      out: "",
      err: `orbitpack: build takes the folder of a pack: for one agent, give its pack and --agent <slug>\n${SEE_HELP}`,
    })
  })
})
