import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { openPack } from "../../src/disk/open-pack.ts"
import {
  folderOf,
  forbid,
  makeFifo,
  makeHuge,
  NO_LINKS,
  NO_PERMISSIONS,
  WINDOWS,
} from "../support/disk.ts"
import { bytes, MANIFEST, packFiles } from "../support/pack.ts"
import { reasons } from "../support/problems.ts"
import { packOf } from "../support/tar.ts"

const MIB = 1024 * 1024

function packFile(changes?: Parameters<typeof packFiles>[0]): Uint8Array {
  const files = packFiles(changes)
  return packOf([...files].map(([path, content]) => ({ path, content })))
}

describe("openPack", () => {
  it("gives the same pack for the folder and for the .pack file", async () => {
    const folder = await openPack(await folderOf(packFiles()))
    const root = await folderOf(new Map([["marketing.pack", packFile()]]))
    const file = await openPack(join(root, "marketing.pack"))
    expect(reasons(folder)).toEqual([])
    expect(folder).toMatchObject({
      value: {
        manifest: { name: "marketing", version: "1.0.0", agents: ["ads"] },
        agents: [{ slug: "ads", prompt: "You write ads.\n" }],
      },
    })
    expect(file).toMatchObject({ value: folder.ok && folder.value })
  })

  it("does not care about the name of the file or of the folder", async () => {
    const root = await folderOf(new Map([["pack.yaml", packFile()]]))
    expect(reasons(await openPack(join(root, "pack.yaml")))).toEqual([])
  })

  it("reads a folder called x.pack as a folder", async () => {
    const files = [...packFiles()].map(
      ([path, content]) => [`x.pack/${path}`, content] as const,
    )
    const root = await folderOf(new Map(files))
    expect(reasons(await openPack(join(root, "x.pack")))).toEqual([])
  })

  it.skipIf(NO_LINKS).each([
    ["a folder", "folder"],
    ["a .pack file", "x.pack"],
  ])("follows a link to %s", async (_, target) => {
    const root = await folderOf(
      new Map([
        ["folder/pack.yaml", bytes(MANIFEST)],
        ["folder/agents/ads/prompt.md", bytes("You write ads.\n")],
        ["x.pack", packFile()],
      ]),
    )
    await symlink(target, join(root, "link"))
    expect(reasons(await openPack(join(root, "link")))).toEqual([])
  })

  it.each([
    [
      "an empty file",
      bytes(""),
      "is not a .pack file: give a .pack file, or the folder that has pack.yaml",
    ],
    [
      "a text file",
      bytes(MANIFEST),
      "is not a .pack file: give a .pack file, or the folder that has pack.yaml",
    ],
    [
      "a file with a hidden file inside",
      packFile({ ".DS_Store": "x" }),
      ".DS_Store is not part of the pack format",
    ],
    [
      "a file larger than 10 MiB",
      new Uint8Array(10 * MIB + 1),
      "is larger than 10 MiB",
    ],
  ])("refuses %s", async (_, content, why) => {
    const root = await folderOf(new Map([["x.pack", content]]))
    expect(reasons(await openPack(join(root, "x.pack")))).toEqual([why])
  })

  it("refuses an empty folder", async () => {
    expect(reasons(await openPack(await folderOf()))).toEqual([
      "pack.yaml is missing",
    ])
  })

  it.skipIf(WINDOWS)(
    "refuses a huge file without reading it whole",
    async () => {
      const path = join(await folderOf(), "x.pack")
      await makeHuge(path)
      expect(reasons(await openPack(path))).toEqual(["is larger than 10 MiB"])
    },
  )

  it.skipIf(WINDOWS)(
    "refuses a FIFO and a device, without waiting on them",
    async () => {
      const fifo = join(await folderOf(), "x.pack")
      makeFifo(fifo)
      expect(reasons(await openPack(fifo))).toEqual(["is a special file"])
      expect(reasons(await openPack("/dev/zero"))).toEqual([
        "is a special file",
      ])
    },
  )

  it("rejects when there is nothing at the path", async () => {
    const path = join(await folderOf(), "x.pack")
    await expect(openPack(path)).rejects.toThrow("ENOENT")
  })

  it.skipIf(NO_PERMISSIONS)(
    "rejects when it cannot read the file",
    async () => {
      const root = await folderOf(new Map([["x.pack", packFile()]]))
      await forbid(join(root, "x.pack"))
      await expect(openPack(join(root, "x.pack"))).rejects.toThrow("EACCES")
    },
  )
})
