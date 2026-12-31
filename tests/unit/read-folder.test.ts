import { mkdir, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { readPackFolder } from "../../src/disk/read-folder.ts"
import {
  folderOf,
  forbid,
  makeFifo,
  makeHuge,
  NO_LINKS,
  NO_PERMISSIONS,
  WINDOWS,
} from "../support/disk.ts"
import { MANIFEST, packFiles } from "../support/pack.ts"
import { reasons } from "../support/problems.ts"

const KIB = 1024
const MANIFEST_FILE = "pack.yaml"
const PROMPT = "agents/ads/prompt.md"

async function reasonsOf(
  changes: Parameters<typeof packFiles>[0],
): Promise<string[]> {
  return reasons(await readPackFolder(await folderOf(packFiles(changes))))
}

/** A valid folder where `path` is missing, so that a test can put something else there. */
async function folderWithout(path: string): Promise<string> {
  const root = await folderOf(packFiles())
  await rm(join(root, path), { recursive: true, force: true })
  return root
}

function manyAgents(total: number): Map<string, Uint8Array> {
  const slugs = Array.from({ length: total }, (_, index) => `a${index}`)
  const list = slugs.map((slug) => `  - ${slug}\n`).join("")
  return packFiles({
    [PROMPT]: undefined,
    [MANIFEST_FILE]: MANIFEST.replace("  - ads\n", list),
    ...Object.fromEntries(
      slugs.map((slug) => [`agents/${slug}/prompt.md`, "a".repeat(256 * KIB)]),
    ),
  })
}

describe("readPackFolder", () => {
  it("keeps the bytes of every file", async () => {
    const prompt = "\r\nCafe\u0301 and caf\u00e9\t\n\n"
    const files = packFiles({ [PROMPT]: prompt })
    const pack = await readPackFolder(await folderOf(files))
    expect(reasons(pack)).toEqual([])
    expect(pack).toMatchObject({
      value: { files, agents: [{ slug: "ads", prompt }] },
    })
  })

  it("ignores dot entries at every level, and built packs at the root", async () => {
    const root = await folderOf(
      packFiles({
        ".DS_Store": "x",
        ".git/config": "x",
        ".pack": "x",
        "agents/.cache/prompt.md": "x",
        "agents/ads/.prompt.md.swp": "x",
        "marketing.pack": "not a pack",
        "old one.pack": "not a pack",
      }),
    )
    const pack = await readPackFolder(root)
    expect(reasons(pack)).toEqual([])
    expect(pack).toMatchObject({ value: { files: packFiles() } })
  })

  it.skipIf(WINDOWS)("ignores dot links and dot FIFOs", async () => {
    const root = await folderOf(packFiles())
    await symlink("/dev/zero", join(root, ".link"))
    await symlink("nothing", join(root, "agents/.broken"))
    makeFifo(join(root, "agents/ads/.fifo"))
    expect(reasons(await readPackFolder(root))).toEqual([])
  })

  it.skipIf(NO_PERMISSIONS)("does not open what it ignores", async () => {
    const root = await folderOf(
      packFiles({ ".git/": "", "agents/.env": "x", "marketing.pack": "x" }),
    )
    for (const name of [".git", "agents/.env", "marketing.pack"]) {
      await forbid(join(root, name))
    }
    expect(reasons(await readPackFolder(root))).toEqual([])
  })

  it.each([
    ["README.md", "README.md"],
    ["workflows/", "workflows"],
    ["old.pack/", "old.pack"],
    ["marketing.PACK", "marketing.PACK"],
    ["agents/ads/notes.md", "agents/ads/notes.md"],
    ["agents/ads/old.pack", "agents/ads/old.pack"],
    ["agents/ads/images/a/b.png", "agents/ads/images"],
  ])("refuses %s", async (added, path) => {
    expect(await reasonsOf({ [added]: "x" })).toEqual([
      `${path} is not part of the pack format`,
    ])
  })

  it.each([
    [
      "Pack.yaml",
      { [MANIFEST_FILE]: undefined, "Pack.yaml": MANIFEST },
      ["pack.yaml is missing", "Pack.yaml is not part of the pack format"],
    ],
    [
      "Agents/",
      { [PROMPT]: undefined, "Agents/ads/prompt.md": "x" },
      [
        'pack.yaml:5 agent "ads" is in the list, but there is no agents/ads',
        "Agents is not part of the pack format",
      ],
    ],
    [
      "Prompt.md",
      { [PROMPT]: undefined, "agents/ads/Prompt.md": "x" },
      [
        "agents/ads/Prompt.md is not part of the pack format",
        "agents/ads/prompt.md is missing",
      ],
    ],
    [
      "agents/Ads/",
      { [PROMPT]: undefined, "agents/Ads/prompt.md": "x" },
      [
        'pack.yaml:5 agent "ads" is in the list, but there is no agents/ads',
        'agents/Ads agent "Ads" is not a slug: use lowercase letters, digits and single hyphens, such as "social-media"',
      ],
    ],
  ])("refuses %s, also on a disk that ignores case", async (_, files, why) => {
    expect(await reasonsOf(files)).toEqual(why)
  })

  it.each([
    [
      "a folder called pack.yaml",
      { [MANIFEST_FILE]: undefined, "pack.yaml/": "" },
      ["pack.yaml is not a file"],
    ],
    [
      "a file called agents",
      { [PROMPT]: undefined, agents: "x" },
      [
        'pack.yaml:5 agent "ads" is in the list, but there is no agents/ads',
        "agents is not a folder",
      ],
    ],
    [
      "a file in the place of an agent",
      { "agents/social.pack": "x" },
      ["agents/social.pack is not a folder"],
    ],
    [
      "a folder called prompt.md",
      { [PROMPT]: undefined, "agents/ads/prompt.md/a.md": "x" },
      ["agents/ads/prompt.md is not a file"],
    ],
    [
      "an agent without a prompt",
      { [PROMPT]: undefined, "agents/ads/": "" },
      ["agents/ads/prompt.md is missing"],
    ],
    [
      "an agent that is not in the list",
      { "agents/social/prompt.md": "x" },
      ['agents/social agent "social" is not in the agents list of pack.yaml'],
    ],
    [
      "an agent inside another folder",
      { [PROMPT]: undefined, "agents/ads/team/prompt.md": "x" },
      [
        "agents/ads/prompt.md is missing",
        "agents/ads/team is not part of the pack format",
      ],
    ],
    [
      "an agent in the list without a folder",
      { [PROMPT]: undefined },
      ['pack.yaml:5 agent "ads" is in the list, but there is no agents/ads'],
    ],
  ])("refuses %s", async (_, files, why) => {
    expect(await reasonsOf(files)).toEqual(why)
  })

  it.skipIf(NO_LINKS).each([
    ["pack.yaml", "a file", "original/pack.yaml"],
    ["notes", "a file", "original/pack.yaml"],
    ["marketing.pack", "a file", "original/pack.yaml"],
    ["notes", "a folder", "original/agents"],
    ["agents/social", "a folder", "original/agents/ads"],
    [PROMPT, "a file", `original/${PROMPT}`],
    [PROMPT, "nothing", "original/nothing"],
    [PROMPT, "a device", "/dev/zero"],
  ])("refuses %s as a link to %s", async (path, _, target) => {
    const root = await folderWithout(path)
    const original = await folderOf(packFiles())
    await symlink(target.replace("original", original), join(root, path))
    expect(reasons(await readPackFolder(root))).toEqual([
      `${path} is a symbolic link`,
    ])
  })

  it.skipIf(NO_LINKS)("does not enter agents as a link", async () => {
    const root = await folderWithout("agents")
    const original = await folderOf(packFiles())
    await symlink(join(original, "agents"), join(root, "agents"))
    expect(reasons(await readPackFolder(root))).toEqual([
      'pack.yaml:5 agent "ads" is in the list, but there is no agents/ads',
      "agents is a symbolic link",
    ])
  })

  it
    .skipIf(WINDOWS)
    .each([MANIFEST_FILE, "queue", "marketing.pack", "agents/social", PROMPT])(
    "refuses %s as a FIFO, without waiting on it",
    async (path) => {
      const root = await folderWithout(path)
      makeFifo(join(root, path))
      expect(reasons(await readPackFolder(root))).toEqual([
        `${path} is a special file`,
      ])
    },
  )

  it.skipIf(NO_PERMISSIONS)(
    "reports an unexpected folder without entering it",
    async () => {
      const root = await folderOf(
        packFiles({
          "node_modules/a/b.js": "x",
          "agents/ads/images/a.png": "x",
        }),
      )
      await forbid(join(root, "node_modules"))
      await forbid(join(root, "agents/ads/images"))
      expect(reasons(await readPackFolder(root))).toEqual([
        "agents/ads/images is not part of the pack format",
        "node_modules is not part of the pack format",
      ])
    },
  )

  it("gives an unknown format as the only reason", async () => {
    const files = { [MANIFEST_FILE]: "format: 4\nname: X\n", "README.md": "x" }
    expect(await reasonsOf(files)).toEqual([
      "pack.yaml:1 format 4 is not supported by this version of orbitpack, which reads formats 1, 2 and 3",
    ])
  })

  it.skipIf(NO_PERMISSIONS)(
    "looks at format before it opens any other file",
    async () => {
      const root = await folderOf(packFiles({ [MANIFEST_FILE]: "format: 4\n" }))
      await forbid(join(root, "agents"))
      expect(reasons(await readPackFolder(root))).toHaveLength(1)
    },
  )

  it.skipIf(WINDOWS).each([
    [MANIFEST_FILE, "is larger than 64 KiB"],
    [PROMPT, "is larger than 256 KiB"],
  ])("refuses a huge %s without reading it whole", async (path, why) => {
    const root = await folderOf(packFiles())
    await makeHuge(join(root, path))
    expect(reasons(await readPackFolder(root))).toEqual([`${path} ${why}`])
  })

  it("accepts a prompt of 256 KiB, and no more", async () => {
    const prompt = "a".repeat(256 * KIB)
    expect(await reasonsOf({ [PROMPT]: prompt })).toEqual([])
    expect(await reasonsOf({ [PROMPT]: `${prompt}a` })).toEqual([
      "agents/ads/prompt.md is larger than 256 KiB",
    ])
  })

  it("accepts a folder while its archive fits in 10 MiB", async () => {
    const fits = await readPackFolder(await folderOf(manyAgents(39)))
    expect(reasons(fits)).toEqual([])
    const tooMany = await readPackFolder(await folderOf(manyAgents(40)))
    expect(reasons(tooMany)).toEqual(["is larger than 10 MiB"])
  })

  it("stops reading at 10 MiB, and gives only that reason", async () => {
    const root = await folderOf(manyAgents(42))
    const last = (await readdir(join(root, "agents"))).at(-1) ?? ""
    if (!NO_PERMISSIONS) await forbid(join(root, "agents", last))
    expect(reasons(await readPackFolder(root))).toEqual([
      "is larger than 10 MiB",
    ])
  })

  it.skipIf(process.platform !== "linux")(
    "refuses names that are not valid UTF-8, without opening them",
    async () => {
      const root = await folderOf(packFiles())
      const name = Buffer.of(0xff)
      await mkdir(Buffer.concat([Buffer.from(join(root, "agents/")), name]))
      await writeFile(Buffer.concat([Buffer.from(join(root, "/")), name]), "x")
      expect(reasons(await readPackFolder(root))).toEqual([
        "agents/\uFFFD has a name that is not valid UTF-8",
        "\uFFFD has a name that is not valid UTF-8",
      ])
    },
  )

  it.skipIf(NO_PERMISSIONS)(
    "rejects when it cannot read a folder of the pack",
    async () => {
      const root = await folderOf(packFiles())
      await mkdir(join(root, "agents/social"))
      await forbid(join(root, "agents/social"))
      await expect(readPackFolder(root)).rejects.toThrow("EACCES")
    },
  )
})
