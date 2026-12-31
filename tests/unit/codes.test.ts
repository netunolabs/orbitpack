import type { Dirent } from "node:fs"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { readPackFolder, whyRefused } from "../../src/disk/read-folder.ts"
import { readAgentFile } from "../../src/format/agent-file.ts"
import { decodePack } from "../../src/format/decode-pack.ts"
import { readPack } from "../../src/format/files.ts"
import {
  PROBLEM_CODES,
  type Problem,
  type ProblemCode,
  type Result,
} from "../../src/format/problem.ts"
import { gzipMember } from "../support/gzip-member.ts"
import { manifestText } from "../support/manifest-cases.ts"
import { bytes, MANIFEST, packFiles } from "../support/pack.ts"
import { packOf } from "../support/tar.ts"

const ROOT = join(import.meta.dirname, "../..")

function problemsOf(result: Result<unknown>): readonly Problem[] {
  return result.ok ? [] : result.problems
}

function manifest(changes: Readonly<Record<string, string>>) {
  return problemsOf(readPack(packFiles({ "pack.yaml": manifestText(changes) })))
}

function agentFile(yaml: string | Uint8Array) {
  const content = typeof yaml === "string" ? bytes(yaml) : yaml
  return problemsOf(readAgentFile("agent.yaml", content))
}

function prompt(content: string | Uint8Array) {
  return problemsOf(readPack(packFiles({ "agents/ads/prompt.md": content })))
}

/** An entry of a folder listing, as the disk would give it. */
function entry(
  name: string,
  kind: "file" | "folder" | "link" | "fifo",
): Dirent {
  return {
    name,
    isFile: () => kind === "file",
    isDirectory: () => kind === "folder",
    isSymbolicLink: () => kind === "link",
  } as Dirent
}

function refused(name: string, kind: Parameters<typeof entry>[1]) {
  return [{ path: name, ...whyRefused(entry(name, kind), "file") }]
}

/** One input that gives each code. The type makes a new code fail here until it has one. */
const CASES: Readonly<Record<ProblemCode, () => readonly Problem[]>> = {
  "bad-capability": () => agentFile("name: a\ncapabilities:\n  files: all\n"),
  "bad-description": () => manifest({ description: '""' }),
  "bad-file-name": () => refused("\uFFFD", "file"),
  "bad-gzip": () => problemsOf(decodePack(gzipMember(bytes("x"), { crc: 0 }))),
  "bad-model": () => agentFile("name: a\ndefault_model: a b\n"),
  "bad-name": () => agentFile('name: ""\n'),
  "bad-slug": () => manifest({ name: "Bad" }),
  "bad-tar": () =>
    problemsOf(
      decodePack(
        packOf(
          [...packFiles()].map(([path, content]) => ({ path, content })),
          3,
        ),
      ),
    ),
  "bad-version": () => manifest({ version: "v1" }),
  "byte-order-mark": () => agentFile("\uFEFFname: a\n"),
  "control-character": () => prompt("a\0"),
  "duplicate-agent": () => manifest({ agents: "[ads, ads]" }),
  "duplicate-field": () => agentFile("name: a\nname: b\n"),
  "empty-prompt": () => prompt("\n"),
  "empty-value": () => agentFile("name:\n"),
  "limit-too-high": () => agentFile("name: a\nlimits:\n  steps: 10001\n"),
  "limit-too-low": () => agentFile("name: a\nlimits:\n  steps: 0\n"),
  "missing-agent-folder": () => manifest({ agents: "[ads, seo]" }),
  "missing-field": () => agentFile("default_model: a\n"),
  "missing-file": () => problemsOf(readPack({})),
  "no-agents": () => manifest({ agents: "[]" }),
  "not-a-pack": () => problemsOf(decodePack(bytes("not a pack"))),
  "not-utf8": () => prompt(Uint8Array.of(0xff)),
  "shell-needs-write": () =>
    agentFile("name: a\ncapabilities:\n  files: read\n  shell: true\n"),
  "special-file": () => refused("prompt.md", "fifo"),
  "symbolic-link": () => refused("prompt.md", "link"),
  "too-deep": () => agentFile("[".repeat(15_000)),
  "too-large": () => prompt("a".repeat(256 * 1024 + 1)),
  "too-many-problems": () => manifest({ name: `ads\n${"a:\n".repeat(1001)}` }),
  "unknown-field": () => agentFile("name: a\nemail: someone@example.com\n"),
  "unknown-file": () => problemsOf(readPack(packFiles({ "notes.txt": "x" }))),
  "unlisted-agent": () =>
    problemsOf(readPack(packFiles({ "agents/seo/prompt.md": "x" }))),
  "unsupported-format": () => manifest({ format: "4" }),
  "wrong-kind": () => refused("prompt.md", "folder"),
  "wrong-type": () => manifest({ version: "1.0" }),
  "yaml-alias": () => manifest({ name: "&a ads", description: "*a" }),
  "yaml-anchor": () => manifest({ name: "&a ads" }),
  "yaml-directive": () =>
    problemsOf(
      readPack(packFiles({ "pack.yaml": `%YAML 1.2\n---\n${MANIFEST}` })),
    ),
  "yaml-dispute": () => agentFile("name: yes\n"),
  "yaml-syntax": () => agentFile('name: "a\n'),
  "yaml-tab": () => agentFile("name: a\n\t# a\n"),
  "yaml-tag": () => manifest({ name: "!!str ads" }),
}

describe("the problem codes", () => {
  it.each(PROBLEM_CODES)("%s comes from its input", (code) => {
    const codes = CASES[code]().map((problem) => problem.code)
    expect(codes).toContain(code)
  })

  it("are kebab-case, in order, and with no repeat", () => {
    for (const code of PROBLEM_CODES)
      expect(code).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    expect([...PROBLEM_CODES].sort()).toEqual([...new Set(PROBLEM_CODES)])
  })

  it("are the ones in the table of the README", () => {
    const readme = readFileSync(join(ROOT, "README.md"), "utf8")
    const section =
      readme.split("\n## Problem codes\n")[1]?.split("\n## ")[0] ?? ""
    const documented = [...section.matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map(
      ([, code]) => code,
    )
    expect(documented).toEqual([...PROBLEM_CODES])
  })

  it.each(
    readdirSync(join(ROOT, "examples/invalid"), { withFileTypes: true })
      .filter((item) => item.isDirectory())
      .map(({ name }) => name),
  )("come with every problem of examples/invalid/%s", async (name) => {
    const result = await readPackFolder(join(ROOT, "examples/invalid", name))
    const problems = problemsOf(result)
    expect(problems.length).toBeGreaterThan(0)
    for (const { code } of problems) expect(PROBLEM_CODES).toContain(code)
  })
})
