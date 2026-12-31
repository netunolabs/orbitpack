import { mkdir, symlink } from "node:fs/promises"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { isAgentFolder, openAgent } from "../../src/disk/open-agent.ts"
import { openPack } from "../../src/disk/open-pack.ts"
import type { Format } from "../../src/format/limits.ts"
import {
  folderOf,
  forbid,
  makeFifo,
  NO_LINKS,
  NO_PERMISSIONS,
  WINDOWS,
} from "../support/disk.ts"
import {
  AGENT_YAML,
  AGENT_YAML_FIELDS,
  bytes,
  packFiles,
  packFiles3,
} from "../support/pack.ts"
import { reasons } from "../support/problems.ts"

const KIB = 1024

const PROMPT = { "prompt.md": "You write ads.\n" }
const FORMAT_3 = { "agent.yaml": AGENT_YAML, ...PROMPT }

/** A folder called `ads` with these files, and its path. */
async function agentFolder(
  files: Readonly<Record<string, string | Uint8Array>> = PROMPT,
  name = "ads",
): Promise<string> {
  const entries = Object.entries(files).map(
    ([path, content]) =>
      [
        `${name}/${path}`,
        typeof content === "string" ? bytes(content) : content,
      ] as const,
  )
  const root = await folderOf(new Map([[`${name}/`, bytes("")], ...entries]))
  return join(root, name)
}

async function reasonsOf(
  files: Readonly<Record<string, string | Uint8Array>>,
  format: Format = 1,
): Promise<string[]> {
  return reasons(await openAgent(await agentFolder(files), { format }))
}

describe("openAgent in format 1", () => {
  it("reads the agent, with the name of its folder as the slug", async () => {
    expect(await openAgent(await agentFolder(), { format: 1 })).toEqual({
      ok: true,
      value: { slug: "ads", prompt: "You write ads.\n" },
    })
  })

  it("gives the same agent as the pack it comes from", async () => {
    const root = await folderOf(packFiles())
    const pack = await openPack(root)
    const folder = join(root, "agents", "ads")
    const agent = await openAgent(folder, { format: 1 })
    expect(agent).toEqual({ ok: true, value: pack.ok && pack.value.agents[0] })
  })

  it("takes the slug from the folder, even when the path ends in a dot", async () => {
    const folder = await agentFolder()
    expect(await openAgent(`${folder}/.`, { format: 1 })).toMatchObject({
      value: { slug: "ads" },
    })
  })

  it("ignores hidden files", async () => {
    expect(await reasonsOf({ ...PROMPT, ".DS_Store": "x" })).toEqual([])
  })

  it("refuses a folder name that is not a slug", async () => {
    const folder = await agentFolder(undefined, "Ads")
    expect(reasons(await openAgent(folder, { format: 1 }))).toEqual([
      'agent "Ads" is not a slug: use lowercase letters, digits and single hyphens, such as "social-media"',
    ])
  })

  it.each([
    ["no prompt", {}, ["prompt.md is missing"]],
    ["an empty prompt", { "prompt.md": " \n" }, ["prompt.md is empty"]],
    [
      "a prompt larger than 256 KiB",
      { "prompt.md": "a".repeat(256 * KIB + 1) },
      ["prompt.md is larger than 256 KiB"],
    ],
    [
      "any other file",
      { "prompt.md": "You write ads.\n", "notes.txt": "x" },
      ["notes.txt is not part of the pack format"],
    ],
    [
      "a folder inside",
      { "prompt.md": "You write ads.\n", "skills/a.md": "x" },
      ["skills is not part of the pack format"],
    ],
    [
      "a prompt that is a folder",
      { "prompt.md/a.md": "x" },
      ["prompt.md is not a file"],
    ],
  ])("refuses %s", async (_, files, why) => {
    expect(await reasonsOf(files)).toEqual(why)
  })

  it("gives every problem at once", async () => {
    const folder = await agentFolder({ "notes.txt": "x" }, "Ads")
    expect(reasons(await openAgent(folder, { format: 2 }))).toEqual([
      'agent "Ads" is not a slug: use lowercase letters, digits and single hyphens, such as "social-media"',
      "notes.txt is not part of the pack format",
      "prompt.md is missing",
    ])
  })

  it.skipIf(NO_LINKS)("refuses a prompt that is a link", async () => {
    const folder = await agentFolder({ "real.md": "You write ads.\n" })
    await symlink("real.md", join(folder, "prompt.md"))
    expect(reasons(await openAgent(folder, { format: 1 }))).toEqual([
      "prompt.md is a symbolic link",
      "real.md is not part of the pack format",
    ])
  })

  it.skipIf(WINDOWS)("refuses a prompt that is a FIFO", async () => {
    const folder = await agentFolder({})
    makeFifo(join(folder, "prompt.md"))
    expect(reasons(await openAgent(folder, { format: 1 }))).toEqual([
      "prompt.md is a special file",
    ])
  })

  it("refuses a file instead of a folder", async () => {
    const folder = await agentFolder()
    expect(reasons(await openAgent(join(folder, "prompt.md")))).toEqual([
      "is not a folder: give the folder of an agent, the one that has prompt.md",
    ])
  })

  it("rejects when there is nothing at the path", async () => {
    const root = await folderOf()
    await expect(openAgent(join(root, "ads"))).rejects.toThrow("ENOENT")
  })

  it.skipIf(NO_PERMISSIONS)(
    "rejects when it cannot read the folder",
    async () => {
      const root = await folderOf()
      const folder = join(root, "ads")
      await mkdir(folder)
      await forbid(folder)
      await expect(openAgent(folder)).rejects.toThrow("EACCES")
    },
  )
})

describe("openAgent in format 3, the default", () => {
  it("reads every field of agent.yaml, beside the prompt", async () => {
    expect(await openAgent(await agentFolder(FORMAT_3))).toEqual({
      ok: true,
      value: { slug: "ads", prompt: "You write ads.\n", ...AGENT_YAML_FIELDS },
    })
  })

  it("gives the same agent as the pack it comes from", async () => {
    const root = await folderOf(packFiles3())
    const pack = await openPack(root)
    const agent = await openAgent(join(root, "agents", "ads"), { format: 3 })
    expect(agent).toEqual({ ok: true, value: pack.ok && pack.value.agents[0] })
  })

  it("needs only the name", async () => {
    const files = { ...PROMPT, "agent.yaml": "name: Ad writer\n" }
    expect(await openAgent(await agentFolder(files))).toEqual({
      ok: true,
      value: { slug: "ads", name: "Ad writer", prompt: "You write ads.\n" },
    })
  })

  it.each([
    ["no agent.yaml", PROMPT, ["agent.yaml is missing"]],
    ["no prompt", { "agent.yaml": AGENT_YAML }, ["prompt.md is missing"]],
    [
      "an agent.yaml without a name",
      { ...PROMPT, "agent.yaml": "default_model: example/large-1\n" },
      ["agent.yaml name is missing"],
    ],
    [
      "an agent.yaml that is a folder",
      { ...PROMPT, "agent.yaml/a": "x" },
      ["agent.yaml is not a file"],
    ],
    [
      "an agent.yaml larger than 16 KiB",
      { ...PROMPT, "agent.yaml": `name: a\n${"#".repeat(16 * KIB)}` },
      ["agent.yaml is larger than 16 KiB"],
    ],
    [
      "any other file",
      { ...FORMAT_3, "notes.md": "x" },
      ["notes.md is not part of the pack format"],
    ],
  ])("refuses %s", async (_, files, why) => {
    expect(await reasonsOf(files, 3)).toEqual(why)
  })

  it("accepts an agent.yaml of exactly 16 KiB", async () => {
    const yaml = "name: a\n".padEnd(16 * KIB, "#")
    expect(await reasonsOf({ ...PROMPT, "agent.yaml": yaml }, 3)).toEqual([])
  })

  it.each([1, 2] as const)(
    "refuses agent.yaml in format %i, which has no such file",
    async (format) => {
      expect(await reasonsOf(FORMAT_3, format)).toEqual([
        "agent.yaml is not part of the pack format",
      ])
    },
  )

  it.each([0, 4, "3", null])(
    "rejects the format %j, which a caller without types can pass",
    async (format) => {
      const folder = await agentFolder(FORMAT_3)
      const options = { format } as unknown as { format: Format }
      await expect(openAgent(folder, options)).rejects.toThrow(
        "format must be one of 1, 2, 3",
      )
    },
  )

  it.skipIf(NO_LINKS)("refuses an agent.yaml that is a link", async () => {
    const folder = await agentFolder({ ...PROMPT, "real.yaml": AGENT_YAML })
    await symlink("real.yaml", join(folder, "agent.yaml"))
    expect(reasons(await openAgent(folder))).toEqual([
      "agent.yaml is a symbolic link",
      "real.yaml is not part of the pack format",
    ])
  })

  it.skipIf(WINDOWS)("refuses an agent.yaml that is a FIFO", async () => {
    const folder = await agentFolder(PROMPT)
    makeFifo(join(folder, "agent.yaml"))
    expect(reasons(await openAgent(folder))).toEqual([
      "agent.yaml is a special file",
    ])
  })
})

describe("isAgentFolder", () => {
  it.each([
    ["a prompt", PROMPT, true],
    ["an agent.yaml", { "agent.yaml": AGENT_YAML }, true],
    ["both", FORMAT_3, true],
    ["a manifest beside them", { ...FORMAT_3, "pack.yaml": "x" }, false],
    ["other files", { "notes.md": "x" }, false],
    ["hidden files only", { ".prompt.md": "x" }, false],
  ])("with %s: %s", async (_, files, is) => {
    expect(await isAgentFolder(await agentFolder(files))).toBe(is)
  })

  it("is false for a file", async () => {
    const folder = await agentFolder()
    expect(await isAgentFolder(join(folder, "prompt.md"))).toBe(false)
  })
})
