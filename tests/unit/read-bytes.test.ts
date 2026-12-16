import { symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { readBytes } from "../../src/disk/read-bytes.ts"
import {
  folderOf,
  forbid,
  makeFifo,
  makeHuge,
  NO_LINKS,
  NO_PERMISSIONS,
  WINDOWS,
} from "../support/disk.ts"
import { bytes } from "../support/pack.ts"

const OPTIONS = { limit: 8, followLinks: false }

describe("readBytes", () => {
  it("returns the whole file, or one byte more than the limit", async () => {
    const path = join(await folderOf(), "file")
    await fc.assert(
      fc.asyncProperty(
        fc.uint8Array({ maxLength: 40 }),
        fc.nat({ max: 40 }),
        async (content, limit) => {
          await writeFile(path, content)
          const read = await readBytes(path, { limit, followLinks: false })
          expect(read).toEqual(content.slice(0, limit + 1))
        },
      ),
    )
  })

  it.skipIf(WINDOWS)("stops at the limit of a huge file", async () => {
    const path = join(await folderOf(), "huge")
    await makeHuge(path)
    expect(await readBytes(path, OPTIONS)).toEqual(new Uint8Array(9))
  })

  it.skipIf(WINDOWS)("does not wait for a writer on a FIFO", async () => {
    const path = join(await folderOf(), "fifo")
    makeFifo(path)
    expect(await readBytes(path, OPTIONS)).toBeUndefined()
  })

  it.skipIf(WINDOWS)("does not read a device or a folder", async () => {
    expect(await readBytes("/dev/zero", OPTIONS)).toBeUndefined()
    expect(await readBytes(await folderOf(), OPTIONS)).toBeUndefined()
  })

  it.skipIf(NO_LINKS)("follows a link when asked to", async () => {
    const root = await folderOf(new Map([["file", bytes("text")]]))
    await symlink("file", join(root, "link"))
    const read = readBytes(join(root, "link"), { limit: 8, followLinks: true })
    expect(await read).toEqual(bytes("text"))
  })

  it.skipIf(WINDOWS)("refuses a link when not asked to follow it", async () => {
    const root = await folderOf(new Map([["file", bytes("text")]]))
    await symlink("file", join(root, "link"))
    await expect(readBytes(join(root, "link"), OPTIONS)).rejects.toThrow(
      "ELOOP",
    )
  })

  it("rejects when there is no file", async () => {
    const path = join(await folderOf(), "nothing")
    await expect(readBytes(path, OPTIONS)).rejects.toThrow("ENOENT")
  })

  it.skipIf(NO_PERMISSIONS)(
    "rejects when it cannot read the file",
    async () => {
      const path = join(await folderOf(new Map([["file", bytes("x")]])), "file")
      await forbid(path)
      await expect(readBytes(path, OPTIONS)).rejects.toThrow("EACCES")
    },
  )
})
