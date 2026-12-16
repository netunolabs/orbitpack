import { createHash } from "node:crypto"
import { mkdirSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { folderOf } from "../support/disk.ts"
import { filesIn, orbitpack, ROOT, run } from "./orbitpack.ts"

const VALID = "examples/valid"
const INVALID = "examples/invalid"
const CHECKSUMS = read(`${VALID}/checksums.txt`).trimEnd().split("\n")
const HAS_TAR = run("tar", ["--version"]).status === 0

function read(path: string): string {
  return readFileSync(join(ROOT, path), "utf8")
}

function listed(folder: string) {
  const entries = readdirSync(join(ROOT, folder), { withFileTypes: true })
  const names = (kind: typeof entries) => kind.map(({ name }) => name).sort()
  return {
    folders: names(entries.filter((entry) => entry.isDirectory())),
    files: names(entries.filter((entry) => entry.isFile())),
  }
}

/** The bytes as text, which a failed comparison shows better than a buffer. */
function contents(folder: string, paths: readonly string[]) {
  return paths.map((path) => [path, readFileSync(join(folder, path), "latin1")])
}

describe("the valid examples", () => {
  const { folders } = listed(VALID)

  it("are the ones in checksums.txt", () => {
    const names = CHECKSUMS.map((line) => line.split("  ")[1])
    expect(names).toEqual(folders.map((name) => `${name}.pack`))
  })

  describe.each(folders)("%s", (name) => {
    const example = join(ROOT, VALID, name)

    it("builds the same valid file on every machine", async () => {
      const validated = orbitpack(["validate", example])
      expect(validated).toMatchObject({ status: 0, stderr: "" })

      const folder = await folderOf()
      const built = orbitpack(["build", example], folder)
      expect(built).toMatchObject({ status: 0, stderr: "" })
      expect(filesIn(folder)).toEqual([`${name}.pack`])

      const pack = join(folder, `${name}.pack`)
      expect(orbitpack(["validate", pack])).toEqual(validated)

      const hash = createHash("sha256").update(readFileSync(pack))
      const sha256 = hash.digest("hex")
      expect(built.stdout).toContain(`sha256:${sha256}\n`)
      expect(CHECKSUMS).toContain(`${sha256}  ${name}.pack`)
    })

    it.skipIf(!HAS_TAR)("unpacks with tar to the same files", async () => {
      const folder = await folderOf()
      orbitpack(["build", example, "-o", "example.pack"], folder)
      const unpacked = join(folder, "unpacked")
      mkdirSync(unpacked)
      // GNU tar takes the colon of a Windows path for a remote host.
      const tar = run("tar", ["-xzf", "../example.pack"], { cwd: unpacked })
      expect(tar).toMatchObject({ status: 0 })

      const visible = filesIn(example).filter((path) => !/^\.|\/\./.test(path))
      expect(contents(unpacked, filesIn(unpacked))).toEqual(
        contents(example, visible),
      )
    })
  })
})

describe("the invalid examples", () => {
  const { folders, files } = listed(INVALID)

  it("have one .txt for each folder", () => {
    expect(files).toEqual(folders.map((name) => `${name}.txt`))
  })

  it.each(folders)("%s gives its .txt", async (name) => {
    const path = `${INVALID}/${name}`
    const refused = { status: 1, stdout: "", stderr: read(`${path}.txt`) }
    expect(orbitpack(["validate", path])).toEqual(refused)

    const folder = await folderOf()
    const output = join(folder, "refused.pack")
    expect(orbitpack(["build", path, "-o", output])).toEqual(refused)
    expect(filesIn(folder)).toEqual([])
  })
})
