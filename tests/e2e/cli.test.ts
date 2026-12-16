import { spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { closeSync, openSync, readFileSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { text } from "node:stream/consumers"
import { describe, expect, it } from "vitest"
import manifest from "../../package.json" with { type: "json" }
import { folderOf, WINDOWS } from "../support/disk.ts"
import { packFiles } from "../support/pack.ts"
import { CLI, filesIn, orbitpack, run } from "./orbitpack.ts"

const EXAMPLE = "examples/valid/minimal"
const VALID_LINE = "✓ marketing 1.0.0, 1 agent\n"
const VERSION = { status: 0, stdout: `${manifest.version}\n`, stderr: "" }

describe("help and version", () => {
  it.each(["--help", "-h"])("%s goes to stdout", (option) => {
    const { status, stdout, stderr } = orbitpack([option])
    expect({ status, stderr }).toEqual({ status: 0, stderr: "" })
    expect(stdout).toContain("orbitpack validate <path>")
    expect(stdout).toContain("orbitpack build [folder] [-o file]")
  })

  it.each(["--version", "-v"])("%s is the one in package.json", (option) => {
    expect(orbitpack([option])).toEqual(VERSION)
  })
})

describe("a command that cannot run", () => {
  it.each([
    "",
    "publish",
    "--force",
    "validate",
    `validate ${EXAMPLE} ${EXAMPLE}`,
    `validate ${EXAMPLE} -o minimal.pack`,
    `build ${EXAMPLE} ${EXAMPLE}`,
    `build ${EXAMPLE} -o`,
    `build ${EXAMPLE} -o minimal.zip`,
    "build package.json",
  ])("orbitpack %s points to the help", (line) => {
    const { status, stdout, stderr } = orbitpack(
      line.split(" ").filter(Boolean),
    )
    expect({ status, stdout }).toEqual({ status: 2, stdout: "" })
    expect(stderr).toMatch(
      /^orbitpack: .+\nRun orbitpack --help to see the commands\.\n$/,
    )
  })

  it.each(["validate", "build"])(
    "%s names a path that is not there",
    (name) => {
      const { status, stdout, stderr } = orbitpack([name, "nowhere"])
      expect({ status, stdout }).toEqual({ status: 2, stdout: "" })
      expect(stderr).toMatch(/^orbitpack: there is nothing at ".*nowhere"\n$/)
    },
  )
})

describe("paths", () => {
  it("accepts spaces and letters of any script", async () => {
    const source = "my packs/pão 日本語"
    const files = [...packFiles()].map(
      ([path, content]) => [`${source}/${path}`, content] as const,
    )
    const folder = await folderOf(new Map(files))
    const output = "my packs/são joão.pack"
    const built = orbitpack(["build", source, "-o", output], folder)
    expect(built).toMatchObject({ status: 0, stderr: "" })
    expect(built.stdout).toContain(`${VALID_LINE}  "${output}"  `)

    const validated = orbitpack(["validate", output], folder)
    expect(validated).toEqual({ status: 0, stdout: VALID_LINE, stderr: "" })
  })

  it("builds the current folder into itself, twice", async () => {
    const folder = await folderOf(packFiles())
    const first = orbitpack(["build"], folder)
    expect(first).toMatchObject({ status: 0, stderr: "" })
    expect(orbitpack(["build"], folder)).toEqual(first)
    expect(filesIn(folder)).toEqual([
      "agents/ads/prompt.md",
      "marketing.pack",
      "pack.yaml",
    ])
  })

  it.skipIf(WINDOWS)("runs through a link, as npm installs it", async () => {
    const link = join(await folderOf(), "orbitpack")
    symlinkSync(CLI, link)
    expect(run(process.execPath, [link, "--version"])).toEqual(VERSION)
  })
})

describe("output", () => {
  it("is whole when stdout is a file", async () => {
    const path = join(await folderOf(), "help.txt")
    const file = openSync(path, "w")
    spawnSync(process.execPath, [CLI, "--help"], { stdio: ["ignore", file] })
    closeSync(file)
    expect(readFileSync(path, "utf8")).toBe(orbitpack(["--help"]).stdout)
  })

  it.each([
    { closed: "stdout", open: "stderr", command: "--help", code: 0 },
    { closed: "stderr", open: "stdout", command: "publish", code: 2 },
  ] as const)(
    "ends quietly when nobody reads $closed",
    async ({ closed, open, command, code }) => {
      const child = spawn(process.execPath, [CLI, command])
      child[closed].destroy()
      const [printed, end] = await Promise.all([
        text(child[open]),
        once(child, "close"),
      ])
      expect(printed).toBe("")
      expect(end).toEqual([code, null])
    },
  )
})
