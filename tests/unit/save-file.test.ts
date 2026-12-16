import { chmod, lstat, readFile, symlink } from "node:fs/promises"
import { join } from "node:path"
import { describe, expect, it, onTestFinished } from "vitest"
import { saveFile } from "../../src/disk/save-file.ts"
import {
  folderOf,
  NO_LINKS,
  NO_PERMISSIONS,
  namesIn,
  WINDOWS,
} from "../support/disk.ts"
import { bytes } from "../support/pack.ts"

const NAME = "x.pack"

describe("saveFile", () => {
  it.each([
    ["writes a new file", new Map<string, Uint8Array>()],
    ["replaces the file", new Map([[NAME, bytes("a longer old file")]])],
  ])("%s, and leaves nothing else behind", async (_, files) => {
    const root = await folderOf(files)
    await saveFile(join(root, NAME), bytes("new"))
    expect(await readFile(join(root, NAME), "utf8")).toBe("new")
    expect(await namesIn(root)).toEqual([NAME])
  })

  it.skipIf(NO_LINKS)(
    "replaces a link, without writing through it",
    async () => {
      const root = await folderOf(new Map([["target", bytes("old")]]))
      await symlink("target", join(root, NAME))
      await saveFile(join(root, NAME), bytes("new"))
      expect((await lstat(join(root, NAME))).isFile()).toBe(true)
      expect(await readFile(join(root, NAME), "utf8")).toBe("new")
      expect(await readFile(join(root, "target"), "utf8")).toBe("old")
    },
  )

  it("leaves a folder at the path as it was", async () => {
    const root = await folderOf(new Map([[`${NAME}/inside`, bytes("old")]]))
    await expect(saveFile(join(root, NAME), bytes("new"))).rejects.toThrow()
    expect(await namesIn(root)).toEqual([NAME])
    expect(await namesIn(join(root, NAME))).toEqual(["inside"])
  })

  it("does not create a missing folder", async () => {
    const root = await folderOf()
    const path = join(root, "missing", NAME)
    await expect(saveFile(path, bytes("new"))).rejects.toThrow("ENOENT")
    expect(await namesIn(root)).toEqual([])
  })

  it.skipIf(NO_PERMISSIONS)(
    "leaves the old file in a folder that refuses writes",
    async () => {
      const root = await folderOf(new Map([[NAME, bytes("old")]]))
      await chmod(root, 0o500)
      onTestFinished(() => chmod(root, 0o700))
      const saved = saveFile(join(root, NAME), bytes("new"))
      await expect(saved).rejects.toThrow("EACCES")
      expect(await readFile(join(root, NAME), "utf8")).toBe("old")
      expect(await namesIn(root)).toEqual([NAME])
    },
  )

  // Windows refuses a rename over a file that another rename is replacing.
  it.skipIf(WINDOWS)(
    "leaves one whole file when many write at once",
    async () => {
      const root = await folderOf()
      const contents = Array.from({ length: 20 }, (_, index) =>
        String(index).repeat(50_000),
      )
      await Promise.all(
        contents.map((text) => saveFile(join(root, NAME), bytes(text))),
      )
      expect(contents).toContain(await readFile(join(root, NAME), "utf8"))
      expect(await namesIn(root)).toEqual([NAME])
    },
  )
})
