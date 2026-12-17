import { mkdir, symlink } from "node:fs/promises"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { openAgent } from "../../src/disk/open-agent.ts"
import { openPack } from "../../src/disk/open-pack.ts"
import {
  folderOf,
  forbid,
  makeFifo,
  NO_LINKS,
  NO_PERMISSIONS,
  WINDOWS,
} from "../support/disk.ts"
import { bytes, packFiles } from "../support/pack.ts"
import { reasons } from "../support/problems.ts"

const KIB = 1024

/** A folder called `ads` with these files, and its path. */
async function agentFolder(
  files: Readonly<Record<string, string | Uint8Array>> = {
    "prompt.md": "You write ads.\n",
  },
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
): Promise<string[]> {
  return reasons(await openAgent(await agentFolder(files)))
}

describe("openAgent", () => {
  it("reads the agent, with the name of its folder as the slug", async () => {
    expect(await openAgent(await agentFolder())).toEqual({
      ok: true,
      value: { slug: "ads", prompt: "You write ads.\n" },
    })
  })

  it("gives the same agent as the pack it comes from", async () => {
    const root = await folderOf(packFiles())
    const pack = await openPack(root)
    const agent = await openAgent(join(root, "agents", "ads"))
    expect(agent).toEqual({ ok: true, value: pack.ok && pack.value.agents[0] })
  })

  it("takes the slug from the folder, even when the path ends in a dot", async () => {
    const folder = await agentFolder()
    expect(await openAgent(`${folder}/.`)).toMatchObject({
      value: { slug: "ads" },
    })
  })

  it("ignores hidden files", async () => {
    expect(
      await reasonsOf({ "prompt.md": "You write ads.\n", ".DS_Store": "x" }),
    ).toEqual([])
  })

  it("refuses a folder name that is not a slug", async () => {
    const folder = await agentFolder(undefined, "Ads")
    expect(reasons(await openAgent(folder))).toEqual([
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
    expect(reasons(await openAgent(folder))).toEqual([
      'agent "Ads" is not a slug: use lowercase letters, digits and single hyphens, such as "social-media"',
      "notes.txt is not part of the pack format",
      "prompt.md is missing",
    ])
  })

  it.skipIf(NO_LINKS)("refuses a prompt that is a link", async () => {
    const folder = await agentFolder({ "real.md": "You write ads.\n" })
    await symlink("real.md", join(folder, "prompt.md"))
    expect(reasons(await openAgent(folder))).toEqual([
      "prompt.md is a symbolic link",
      "real.md is not part of the pack format",
    ])
  })

  it.skipIf(WINDOWS)("refuses a prompt that is a FIFO", async () => {
    const folder = await agentFolder({})
    makeFifo(join(folder, "prompt.md"))
    expect(reasons(await openAgent(folder))).toEqual([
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
