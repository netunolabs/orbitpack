import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"
import { folderOf } from "../support/disk.ts"
import { bomb, gzipMember } from "../support/gzip-member.ts"
import { bytes, MANIFEST } from "../support/pack.ts"
import { type Entry, packOf } from "../support/tar.ts"
import { CLI, filesIn, run } from "./orbitpack.ts"

const TIME_LIMIT_MS = 10_000
const MEMORY_LIMIT_KIB = 512 * 1024
const PRINT_PEAK_MEMORY = `data:text/javascript,${encodeURIComponent(`
  import { writeSync } from "node:fs"
  process.on("exit", () => writeSync(1, String(process.resourceUsage().maxRSS)))
`)}`

const PROMPT = "agents/ads/prompt.md"
const NOT_REGULAR = `has a tar entry that is not a regular file, "${PROMPT}": build it again from its folder`

function packWith(path: string, header: Entry["header"] = {}): Uint8Array {
  return packOf([
    { path: "pack.yaml", content: bytes(MANIFEST) },
    { path, header },
  ])
}

/** The header says that a file name follows, and the name takes the whole file. */
function endlessName(): Uint8Array {
  const fields = new Uint8Array(9 * 1024 * 1024).fill(0x41)
  return gzipMember(bytes(""), { header: { 3: 8 }, fields })
}

/** A pack of format 3 of a few KiB, where every agent has the same agent.yaml, made of one text repeated. */
function manyAgents(total: number, start: string, repeated: string) {
  const slugs = Array.from({ length: total }, (_, index) => `a${index}`)
  const yaml = start.padEnd(16 * 1024, repeated)
  const list = slugs.map((slug) => `  - ${slug}\n`).join("")
  const manifest = `format: 3\nname: a\nversion: 1.0.0\nagents:\n${list}`
  return packOf([
    { path: "pack.yaml", content: bytes(manifest) },
    ...slugs.sort().flatMap((slug) => [
      { path: `agents/${slug}/agent.yaml`, content: bytes(yaml) },
      { path: `agents/${slug}/prompt.md`, content: bytes("x") },
    ]),
  ])
}

it.each([
  {
    what: "a million repeated fields",
    file: manyAgents(550, "", "name: A\n"),
    reason: "agents  has more than 128 KiB of agent.yaml files",
  },
  {
    what: "as many repeated fields as fit in the limit",
    file: manyAgents(8, "", "name: A\n"),
    reason: "and more than 950 more problems",
  },
  {
    what: "agents with thousands of YAML errors",
    file: manyAgents(8, "name: [", ",-"),
    reason: "agents/a7/agent.yaml:1  has ",
  },
  {
    what: "a path that climbs out",
    file: packWith("../../evil.txt"),
    reason: "../../evil.txt  is not part of the pack format",
  },
  {
    what: "an absolute path",
    file: packWith("/evil.txt"),
    reason: "/evil.txt  is not part of the pack format",
  },
  {
    what: "a Windows path",
    file: packWith("..\\..\\evil.txt"),
    reason: '"..\\..\\evil.txt"  is not part of the pack format',
  },
  {
    what: "an agent that climbs out",
    file: packWith("agents/../prompt.md"),
    reason: 'agents/..  agent ".." is not a slug',
  },
  {
    what: "a symbolic link",
    file: packWith(PROMPT, { 156: "2/etc/passwd" }),
    reason: NOT_REGULAR,
  },
  {
    what: "a hard link",
    file: packWith(PROMPT, { 156: "1/etc/passwd" }),
    reason: NOT_REGULAR,
  },
  {
    what: "a bomb",
    file: bomb(),
    reason: "is larger than 10 MiB when decompressed",
  },
  {
    what: "a gzip header of 9 MiB",
    file: endlessName(),
    reason: "has optional fields in the gzip header",
  },
  {
    what: "two gzip members",
    file: Buffer.concat([packWith(PROMPT), packWith(PROMPT)]),
    reason: "has data after the end of the gzip data",
  },
  {
    what: "a path that drives the terminal",
    file: packWith("\x1b]0;owned\x07.txt"),
    reason: '"\\u{001B}]0;owned\\u{0007}.txt"  is not part of the pack format',
  },
  {
    what: "a path that a CI reads as a command",
    file: packWith("\n::error::owned"),
    reason: '"\\u{000A}::error::owned"  is not part of the pack format',
  },
  {
    what: "a manifest that drives the terminal",
    file: packOf([
      {
        path: "pack.yaml",
        content: bytes('format: 1\nname: "\\x9B2J\\u202E"\n'),
      },
    ]),
    reason: 'pack.yaml:2  name "\\u{009B}2J\\u{202E}" is not a slug',
  },
])("refuses $what", async ({ file, reason }) => {
  const outside = await folderOf()
  const cwd = join(outside, "a/b")
  mkdirSync(cwd, { recursive: true })
  writeFileSync(join(cwd, "hostile.pack"), file)

  const { status, stdout, stderr } = run(
    process.execPath,
    ["--import", PRINT_PEAK_MEMORY, CLI, "validate", "hostile.pack"],
    { cwd, timeout: TIME_LIMIT_MS },
  )
  expect(status).toBe(1)
  expect(stderr).toMatch(
    /^✗ hostile\.pack: (?:more than )?\d+ problems?\n\n( {2}\S.*\n)+\n$/,
  )
  expect(stderr).toContain(`\n  ${reason}`)
  expect(stderr).not.toMatch(/[^\P{Cc}\n]|\p{Cf}/u)
  expect(Number(stdout)).toBeLessThan(MEMORY_LIMIT_KIB)
  expect(filesIn(outside)).toEqual(["a/b/hostile.pack"])
})
