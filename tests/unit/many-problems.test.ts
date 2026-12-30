import { describe, expect, it } from "vitest"
import { LineCounter } from "yaml"
import { readPackFolder } from "../../src/disk/read-folder.ts"
import { readAgent, readPack } from "../../src/format/files.ts"
import { readManifest } from "../../src/format/manifest.ts"
import { encodePack } from "../../src/format/pack.ts"
import type { Problem, Result } from "../../src/format/problem.ts"
import { parseYaml } from "../../src/format/yaml-document.ts"
import { folderOf } from "../support/disk.ts"
import { bytes, MANIFEST_3, packFiles, packFiles3 } from "../support/pack.ts"

const AGENT_FILE = "agents/ads/agent.yaml"
const MORE = {
  code: "too-many-problems",
  message:
    "has more than 1000 problems, and only the first ones are listed: fix them and check it again",
}

function problemsOf(result: Result<unknown>): readonly Problem[] {
  return result.ok ? [] : result.problems
}

/** A name, and then fields that agent.yaml does not have. */
function unknownFields(total: number): string {
  return `name: a\n${"a:\n".repeat(total)}`
}

describe("a pack with many problems", () => {
  it("lists 1000 of them, and says nothing more", () => {
    const files = packFiles3({ [AGENT_FILE]: unknownFields(1000) })
    const problems = problemsOf(readPack(files))
    expect(problems).toHaveLength(1000)
    expect(problems.at(-1)).toMatchObject({ line: 1001, path: AGENT_FILE })
  })

  it.each([1001, 1002, 5000])(
    "lists the first 1000 of %i, and then says that there are more",
    async (total) => {
      const files = packFiles3({ [AGENT_FILE]: unknownFields(total) })
      const problems = problemsOf(readPack(files))
      expect(problems).toHaveLength(1001)
      expect(problems[999]).toMatchObject({ line: 1001, path: AGENT_FILE })
      expect(problems[1000]).toEqual(MORE)
      expect(problemsOf(encodePack(files))).toEqual(problems)
      const folder = await folderOf(files)
      expect(problemsOf(await readPackFolder(folder))).toEqual(problems)
    },
  )

  it("counts the ones of every file together", () => {
    const agents = ["a0", "a1", "a2"]
    const files = packFiles3({
      "pack.yaml": MANIFEST_3.replace("ads", agents.join("\n  - ")),
      [AGENT_FILE]: undefined,
      "agents/ads/prompt.md": undefined,
    })
    for (const slug of agents) {
      files.set(`agents/${slug}/agent.yaml`, bytes(unknownFields(400)))
      files.set(`agents/${slug}/prompt.md`, bytes("x"))
    }
    const problems = problemsOf(readPack(files))
    expect(problems).toHaveLength(1001)
    expect(problems[999]).toMatchObject({
      path: "agents/a2/agent.yaml",
      line: 201,
    })
    expect(problems[1000]).toEqual(MORE)
  })

  it.each([
    ["fields", "a:\n".repeat(5000)],
    ["anchors", `description: [${"&a a, ".repeat(5000)}]\n`],
    ["repeated agents", `agents:\n${"- ads\n".repeat(5000)}`],
  ])("reports only what is wrong in a manifest of many %s", (_, yaml) => {
    const manifest = `format: 1\nname: a\nversion: 1.0.0\n${yaml}`
    const files = packFiles({
      "pack.yaml": manifest,
      "agents/seo/prompt.md": "x",
    })
    const problems = problemsOf(readPack(files))
    expect(problems).toHaveLength(1001)
    const paths = new Set(problems.slice(0, 1000).map(({ path }) => path))
    expect([...paths]).toEqual(["pack.yaml"])
    expect(problems[1000]).toEqual(MORE)
  })

  it("stops for one agent outside its pack too", () => {
    const files = {
      "agent.yaml": bytes(unknownFields(3000)),
      "prompt.md": bytes("x"),
    }
    const problems = problemsOf(readAgent("ads", files))
    expect(problems).toHaveLength(1001)
    expect(problems[1000]).toEqual(MORE)
  })
})

describe("the reader of a file with many problems", () => {
  it.each([
    ["fields", "a:\n".repeat(20_000)],
    ["anchors and tags", `a: [${"&a !a a, ".repeat(5000)}]\n`],
    ["repeated agents", `agents:\n${"- ads\n".repeat(9000)}`],
  ])("keeps no more than one over the limit, of %s", (_, yaml) => {
    const { problems } = readManifest(bytes(`format: 3\n${yaml}`))
    expect(problems.length).toBeLessThanOrEqual(1001)
  })

  it("does not open the agents after the limit", () => {
    const opened: string[] = []
    class Watched extends Map<string, Uint8Array> {
      override get(path: string): Uint8Array | undefined {
        opened.push(path)
        return super.get(path)
      }
    }
    const files = new Watched(
      packFiles3({
        "pack.yaml": MANIFEST_3.replace("ads", "ads\n  - seo"),
        [AGENT_FILE]: unknownFields(1001),
        "agents/seo/prompt.md": "x",
      }),
    )
    expect(problemsOf(readPack(files))).toHaveLength(1001)
    expect(opened).toContain("agents/ads/prompt.md")
    expect(opened).not.toContain("agents/seo/prompt.md")
  })

  it("makes no stack trace, which is most of the time of a YAML error", () => {
    const errors = parseYaml("a: [,-,-,-\n", new LineCounter())?.errors ?? []
    expect(errors.length).toBeGreaterThan(2)
    expect(errors.filter(({ stack }) => stack?.includes("\n"))).toEqual([])
  })
})
