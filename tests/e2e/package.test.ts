import { cpSync, mkdtempSync, writeFileSync } from "node:fs"
import { rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, expect, it } from "vitest"
import manifest from "../../package.json" with { type: "json" }
import { WINDOWS } from "../support/disk.ts"
import { filesIn, ROOT, run } from "./orbitpack.ts"

const PROJECT = mkdtempSync(join(tmpdir(), "orbitpack-"))

const ESM = `
import { decodePack, encodePack, openPack } from "orbitpack"
const pack = await openPack("minimal")
const file = encodePack(pack.value.files)
console.log(decodePack(file.value).value.manifest.name)
`

const CORE = `
import { readAgent } from "orbitpack/core"
const agent = readAgent("writer", {
  "agent.yaml": new TextEncoder().encode("name: Writer\\n"),
  "prompt.md": new TextEncoder().encode("You write.\\n"),
})
console.log(agent.value.name)
`

const SCHEMAS = ["pack-1", "pack-2", "pack-3", "agent-3"]

const CJS = `
const { decodePack, encodePack, openPack } = require("orbitpack")
const { readPack } = require("orbitpack/core")
const schemas = ${JSON.stringify(SCHEMAS)}.map((name) => require(\`orbitpack/schema/\${name}.schema.json\`))
openPack("minimal").then((pack) => {
  const file = encodePack(pack.value.files)
  const read = readPack(pack.value.files).value.manifest.name
  console.log(decodePack(file.value).value.manifest.name, read, ...schemas.map(({ title }) => title))
})
`

const TYPED = `
import { type Agent, type Capabilities, decodePack, encodePack, type Files, type Limits, type Manifest, openAgent, openPack, type Pack, type Problem, type ProblemCode, type Result } from "orbitpack"
import { type FileMap, readAgent, readPack } from "orbitpack/core"

const agent: Result<Agent> = await openAgent("minimal/agents/summarizer", { format: 1 })
if (agent.ok) agent.value.prompt.trim()
const map: FileMap = { "prompt.md": new Uint8Array() }
const read: Result<Agent> = readAgent("summarizer", map, { format: 2 })
const code: ProblemCode | undefined = read.ok ? undefined : read.problems[0]?.code
readPack(new Map())

const opened: Result<Pack> = await openPack("minimal")
if (opened.ok) {
  const manifest: Manifest = opened.value.manifest
  const agents: readonly Agent[] = opened.value.agents
  const name: string | undefined = agents[0]?.name
  const model: string | undefined = agents[0]?.defaultModel
  const capabilities: Capabilities | undefined = agents[0]?.capabilities
  const limits: Limits | undefined = agents[0]?.limits
  const turn: number | undefined = limits?.turnMs
  const files: Files = opened.value.files
  const file = encodePack(files)
  if (file.ok) decodePack(file.value)
  if (file.ok) new Blob([file.value])
  // @ts-expect-error: the version is text
  const version: number = manifest.version
} else {
  const problems: readonly Problem[] = opened.problems
  // @ts-expect-error: an invalid pack has no value
  opened.value
}
`

/** On Windows, npm and the commands that it installs are .cmd files, which only cmd.exe runs. */
function command(name: string, args: readonly string[], cwd: string): string {
  const { status, stdout, stderr } = WINDOWS
    ? run("cmd.exe", ["/d", "/s", "/c", name, ...args], { cwd })
    : run(name, args, { cwd })
  if (status !== 0) throw new Error(`${name} ended with ${status}: ${stderr}`)
  return stdout
}

function node(args: readonly string[]) {
  return run(process.execPath, args, { cwd: PROJECT })
}

beforeAll(() => {
  const cache = join(PROJECT, "cache")
  const options = ["--ignore-scripts", "--cache", cache]
  command("npm", ["pack", ...options, "--pack-destination", PROJECT], ROOT)
  const tarball = `./orbitpack-${manifest.version}.tgz`
  const quiet = ["--no-audit", "--no-fund"]
  command("npm", ["install", ...options, ...quiet, tarball], PROJECT)
  cpSync(join(ROOT, "examples/valid/minimal"), join(PROJECT, "minimal"), {
    recursive: true,
  })
})

afterAll(() => rm(PROJECT, { recursive: true, maxRetries: 5 }))

it("has the compiled source, the schemas and the documents, and nothing else", () => {
  const compiled = filesIn(join(ROOT, "src")).flatMap((path) => [
    `dist/${path.replace(/ts$/, "d.ts")}`,
    `dist/${path.replace(/ts$/, "js")}`,
  ])
  const others = [
    "LICENSE",
    "README.md",
    "SPEC.md",
    "package.json",
    ...SCHEMAS.map((name) => `schema/${name}.schema.json`),
  ]
  expect(filesIn(join(PROJECT, "node_modules/orbitpack"))).toEqual(
    [...compiled, ...others].sort(),
  )
})

it("installs the orbitpack command", () => {
  const bin = join("node_modules", ".bin", "orbitpack")
  expect(command(bin, ["validate", "minimal"], PROJECT)).toBe(
    "✓ minimal 1.0.0, 1 agent\n",
  )
})

it("is a library for ESM and for CommonJS", () => {
  writeFileSync(join(PROJECT, "esm.mjs"), ESM)
  writeFileSync(join(PROJECT, "core.mjs"), CORE)
  writeFileSync(join(PROJECT, "cjs.cjs"), CJS)
  expect(node(["esm.mjs"])).toMatchObject({ status: 0, stdout: "minimal\n" })
  expect(node(["core.mjs"])).toMatchObject({ status: 0, stdout: "Writer\n" })
  const titles = [
    ...[1, 2, 3].map(
      (format) => `Manifest of a pack, format ${format} (pack.yaml)`,
    ),
    "An agent of a pack, format 3 (agents/<slug>/agent.yaml)",
  ]
  expect(node(["cjs.cjs"])).toMatchObject({
    status: 0,
    stdout: `minimal minimal ${titles.join(" ")}\n`,
  })
})

it("has types that need nothing else", () => {
  writeFileSync(join(PROJECT, "typed.mts"), TYPED)
  const compiler = join(ROOT, "node_modules/typescript/bin/tsc")
  const options = ["--noEmit", "--strict", "--module", "nodenext"]
  expect(node([compiler, ...options, "typed.mts"])).toEqual({
    status: 0,
    stdout: "",
    stderr: "",
  })
})
