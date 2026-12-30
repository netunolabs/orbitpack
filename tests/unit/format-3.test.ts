import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { readPackFolder } from "../../src/disk/read-folder.ts"
import { decodePack } from "../../src/format/decode-pack.ts"
import { readAgent, readPack } from "../../src/format/files.ts"
import type { Format } from "../../src/format/limits.ts"
import { encodePack } from "../../src/format/pack.ts"
import { accepted } from "../support/accepted.ts"
import { contents } from "../support/contents.ts"
import { folderOf, makeHuge, NO_LINKS, WINDOWS } from "../support/disk.ts"
import { BLANK_TEXTS } from "../support/manifest-cases.ts"
import {
  AGENT_YAML,
  AGENT_YAML_FIELDS,
  bytes,
  MANIFEST,
  MANIFEST_2,
  MANIFEST_3,
  packFiles,
  packFiles3,
} from "../support/pack.ts"
import { reasons } from "../support/problems.ts"

const AGENT_FILE = "agents/ads/agent.yaml"
const PROMPT = "agents/ads/prompt.md"
const SLUG_ONLY =
  "agent must be a slug: in format 3, what an agent asks for goes in agents/<slug>/agent.yaml"

/** The problems of the files, read from a map, from the .pack file and from a folder. */
async function everywhere(files: Map<string, Uint8Array>): Promise<string[]> {
  const fromMap = reasons(readPack(files))
  expect(reasons(encodePack(files))).toEqual(fromMap)
  expect(reasons(await readPackFolder(await folderOf(files)))).toEqual(fromMap)
  return fromMap
}

describe("a pack of format 3", () => {
  it("has the fields of each agent from its agent.yaml", async () => {
    const files = packFiles3({
      "pack.yaml": `${MANIFEST_3}  - seo\n`,
      "agents/seo/agent.yaml": "name: Search editor\n",
      "agents/seo/prompt.md": "You check pages.",
    })
    const pack = accepted(readPack(files))
    expect(pack.manifest).toEqual({
      format: 3,
      name: "marketing",
      version: "1.0.0",
      agents: ["ads", "seo"],
    })
    expect(pack.agents).toStrictEqual([
      { slug: "ads", prompt: "You write ads.\n", ...AGENT_YAML_FIELDS },
      { slug: "seo", name: "Search editor", prompt: "You check pages." },
    ])
    expect(await everywhere(files)).toEqual([])
  })

  it("is the same after a round trip through its .pack file", () => {
    const files = packFiles3()
    const pack = accepted(decodePack(accepted(encodePack(files))))
    expect(pack.agents).toEqual(accepted(readPack(files)).agents)
    expect(contents(pack.files)).toEqual(contents(files))
  })

  it("can have a single agent", async () => {
    expect(await everywhere(packFiles3())).toEqual([])
  })

  it.each([
    [
      "no agent.yaml",
      { [AGENT_FILE]: undefined },
      [`${AGENT_FILE} is missing`],
    ],
    ["no prompt", { [PROMPT]: undefined }, [`${PROMPT} is missing`]],
    [
      "an agent.yaml without a name",
      { [AGENT_FILE]: "limits: { steps: 4 }\n" },
      [`${AGENT_FILE} name is missing`],
    ],
    [
      "another file in the agent folder",
      { "agents/ads/notes.md": "x" },
      ["agents/ads/notes.md is not part of the pack format"],
    ],
    [
      "an agent with fields in the list",
      { "pack.yaml": MANIFEST_3.replace("- ads", "- slug: ads") },
      [`pack.yaml:5 ${SLUG_ONLY}`],
    ],
    [
      "an agent with fields and no slug in the list",
      { "pack.yaml": MANIFEST_3.replace("- ads", "- model: a") },
      [
        `pack.yaml:5 ${SLUG_ONLY}`,
        'agents/ads agent "ads" is not in the agents list of pack.yaml',
      ],
    ],
    [
      "one agent outside a list",
      { "pack.yaml": MANIFEST_3.replace("\n  - ads", " ads") },
      ["pack.yaml:4 agents must be a list of slugs"],
    ],
    [
      "a colon in braces, as in format 2",
      {
        "pack.yaml": MANIFEST_3.replace(
          "1.0.0",
          "1.0.0\ndescription: { a: b:c }",
        ),
      },
      [
        'pack.yaml:4 has a colon in text between braces, and not every YAML reader accepts it: write "b:c", with quotes',
        "pack.yaml:4 description must be text",
      ],
    ],
  ])("is invalid with %s", async (_, changes, why) => {
    expect(await everywhere(packFiles3(changes))).toEqual(why)
  })

  it("reports the problems of every agent.yaml at once, with the folders", async () => {
    const files = packFiles3({
      "pack.yaml": `${MANIFEST_3}  - seo\n`,
      [AGENT_FILE]: "name: a\nlimits: { turn_ms: 0 }\n",
      "agents/seo/prompt.md": "x",
      "agents/zeta/agent.yaml": "name: z\n",
    })
    expect(await everywhere(files)).toEqual([
      `${AGENT_FILE}:2 turn_ms must be a whole number from 1 to 86400000, with only digits and no quotes`,
      "agents/seo/agent.yaml is missing",
      'agents/zeta agent "zeta" is not in the agents list of pack.yaml',
      "agents/zeta/prompt.md is missing",
    ])
  })

  it.each([1, 2] as const)(
    "is not what a pack of format %i has: agent.yaml is an error there",
    async (format: Format) => {
      const manifest = format === 1 ? MANIFEST : MANIFEST_2
      const files = packFiles({
        [AGENT_FILE]: AGENT_YAML,
        "pack.yaml": manifest,
      })
      expect(await everywhere(files)).toEqual([
        `${AGENT_FILE} is not part of the pack format`,
      ])
    },
  )

  it.each(BLANK_TEXTS)(
    "refuses a prompt with only %s, which formats 1 and 2 accept",
    async (_, text) => {
      expect(await everywhere(packFiles3({ [PROMPT]: text }))).toEqual([
        /^ *$/.test(text)
          ? `${PROMPT} is empty`
          : `${PROMPT} has only spaces or characters that do not show`,
      ])
      for (const manifest of [MANIFEST, MANIFEST_2]) {
        const older = { "pack.yaml": manifest, [PROMPT]: `${text}\u200b` }
        expect(await everywhere(packFiles(older))).toEqual([])
      }
    },
  )

  it("accepts a prompt with a hidden character beside a visible one", async () => {
    const files = packFiles3({ [PROMPT]: "\u200b\u3164.\u{e0041}" })
    expect(await everywhere(files)).toEqual([])
  })

  describe("all the agent.yaml together", () => {
    const slugs = Array.from({ length: 9 }, (_, index) => `a${index}`)
    const list = `agents:\n${slugs.map((slug) => `  - ${slug}\n`).join("")}`
    /** A pack with agent.yaml files of these sizes. */
    const packOfSizes = (sizes: readonly number[]) => {
      const files = packFiles({
        "pack.yaml": MANIFEST_3.replace(/agents:.*/s, list),
        [PROMPT]: undefined,
      })
      sizes.forEach((size, index) => {
        const folder = `agents/${slugs[index]}`
        const yaml = "name: Ad writer\n#".padEnd(size, "a")
        files.set(`${folder}/agent.yaml`, bytes(yaml))
        files.set(`${folder}/prompt.md`, bytes("x"))
      })
      return files
    }
    const EIGHT = Array.from({ length: 8 }, () => 16 * 1024 - 5)
    const TOO_MUCH =
      "agents has more than 128 KiB of agent.yaml files: shorten them, or split the pack"

    it("can have exactly 128 KiB", async () => {
      expect(await everywhere(packOfSizes([...EIGHT, 40]))).toEqual([])
    })

    it("cannot have one byte more", async () => {
      expect(await everywhere(packOfSizes([...EIGHT, 41]))).toEqual([TOO_MUCH])
    })

    it("are not read when there is too much, and the rest is checked", async () => {
      const files = packOfSizes([...EIGHT, 41])
      files.set("agents/a0/agent.yaml", bytes("#".repeat(16 * 1024)))
      files.set("agents/a1/prompt.md", bytes(""))
      files.delete("agents/a2/prompt.md")
      expect(await everywhere(files)).toEqual([
        TOO_MUCH,
        "agents/a1/prompt.md is empty",
        "agents/a2/prompt.md is missing",
      ])
    })

    it("do not count one that is already over its own limit", async () => {
      const files = packOfSizes([200 * 1024, ...EIGHT.slice(0, 7), 40])
      expect(await everywhere(files)).toEqual([
        "agents/a0/agent.yaml is larger than 16 KiB",
      ])
    })
  })

  it("neither needs nor refuses agent.yaml when the manifest cannot be read", async () => {
    const broken = { "pack.yaml": "format: [3\n" }
    const withFile = await everywhere(packFiles3(broken))
    expect(withFile).toHaveLength(1)
    expect(withFile[0]).toMatch(/^pack\.yaml:/)
    expect(await everywhere(packFiles(broken))).toEqual(withFile)
  })

  it.skipIf(WINDOWS)(
    "refuses a huge agent.yaml without reading it whole",
    async () => {
      const root = await folderOf(packFiles3())
      await makeHuge(join(root, AGENT_FILE))
      expect(reasons(await readPackFolder(root))).toEqual([
        `${AGENT_FILE} is larger than 16 KiB`,
      ])
    },
  )

  it.skipIf(NO_LINKS)(
    "does not say that agent.yaml is missing when it is a link",
    async () => {
      const root = await folderOf(packFiles3({ [AGENT_FILE]: undefined }))
      await symlink("prompt.md", join(root, AGENT_FILE))
      expect(reasons(await readPackFolder(root))).toEqual([
        `${AGENT_FILE} is a symbolic link`,
      ])
    },
  )
})

describe("readPack", () => {
  it("takes the files as a plain object too", () => {
    const record = Object.fromEntries(packFiles3())
    const pack = accepted(readPack(record))
    expect(pack.agents).toEqual(accepted(readPack(packFiles3())).agents)
    expect(pack.files).toBeInstanceOf(Map)
  })

  it("says that the manifest is missing from an empty object", () => {
    expect(reasons(readPack({}))).toEqual(["pack.yaml is missing"])
  })
})

describe("readAgent", () => {
  const files = { "agent.yaml": bytes(AGENT_YAML), "prompt.md": bytes("Hi.") }

  it("reads one agent folder of format 3, by default, from its files", () => {
    expect(readAgent("ads", files)).toEqual({
      ok: true,
      value: { slug: "ads", prompt: "Hi.", ...AGENT_YAML_FIELDS },
    })
    expect(readAgent("ads", new Map(Object.entries(files)))).toEqual(
      readAgent("ads", files, { format: 3 }),
    )
  })

  it("reads a folder of an older format, which has only the prompt", () => {
    const prompt = { "prompt.md": bytes("Hi.") }
    expect(readAgent("ads", prompt, { format: 2 })).toEqual({
      ok: true,
      value: { slug: "ads", prompt: "Hi." },
    })
    expect(reasons(readAgent("ads", files, { format: 1 }))).toEqual([
      "agent.yaml is not part of the pack format",
    ])
  })

  it("refuses names that are not in the folder, and a bad slug", () => {
    const extra = {
      ...files,
      "agents/ads/prompt.md": bytes("x"),
      "": bytes(""),
    }
    expect(reasons(readAgent("Ads", extra))).toEqual([
      'agent "Ads" is not a slug: use lowercase letters, digits and single hyphens, such as "social-media"',
      " is not part of the pack format",
      "agents/ads/prompt.md is not part of the pack format",
    ])
  })

  it.each([0, 4, "3"])("throws for the format %j", (format) => {
    const options = { format } as unknown as { format: Format }
    expect(() => readAgent("ads", files, options)).toThrow(RangeError)
  })
})
