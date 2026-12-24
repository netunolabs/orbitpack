import { describe, expect, it } from "vitest"
import {
  type Content,
  checkContent,
  type Pack,
} from "../../src/format/content.ts"
import { readManifestOf } from "../../src/format/files.ts"
import { agentFileNames, agentPathParts } from "../../src/format/paths.ts"
import type { Result } from "../../src/format/problem.ts"
import { accepted } from "../support/accepted.ts"
import { bytes, MANIFEST_2, packFiles } from "../support/pack.ts"
import { reasons } from "../support/problems.ts"

const PROMPT = "agents/ads/prompt.md"
const MAX_PROMPT = 256 * 1024

function check(
  files: Map<string, Uint8Array>,
  found: Partial<Content> = {},
): Result<Pack> {
  const content = { files, agentFolders: new Set(["ads"]), problems: [] }
  return checkContent(readManifestOf(files), { ...content, ...found })
}

function checkPrompt(prompt: string | Uint8Array): Result<Pack> {
  return check(packFiles({ [PROMPT]: prompt }))
}

describe("agentPathParts", () => {
  it("finds the slug and the file of a path in an agent folder", () => {
    expect(agentPathParts("agents/social-media/prompt.md")).toEqual({
      slug: "social-media",
      file: "prompt.md",
    })
    expect(agentPathParts("agents/ads/agent.yaml")).toEqual({
      slug: "ads",
      file: "agent.yaml",
    })
  })

  it.each([
    "pack.yaml",
    "agents/prompt.md",
    "agents//prompt.md",
    "agents/a/b/prompt.md",
    "agents/ads/prompt.md/",
    "agents/ads/",
    "/agents/ads/prompt.md",
    "Agents/ads/prompt.md",
  ])("finds no agent in %j", (path) => {
    expect(agentPathParts(path)).toBeUndefined()
  })
})

describe("agentFileNames", () => {
  it.each([
    [1, ["prompt.md"]],
    [2, ["prompt.md"]],
    [3, ["agent.yaml", "prompt.md"]],
    [undefined, ["agent.yaml", "prompt.md"]],
  ] as const)("in format %s are %j", (format, names) => {
    expect(agentFileNames(format)).toEqual(names)
  })
})

describe("checkContent", () => {
  it("returns the manifest, the agents by slug and the files", () => {
    const files = packFiles({
      "pack.yaml":
        'format: 1\nname: marketing\nversion: 1.0.0-rc.1+5\ndescription: "Content: and media."\nagents: [seo, ads]\n',
      "agents/seo/prompt.md": "You check pages.",
    })
    const agentFolders = new Set(["seo", "ads"])
    expect(accepted(check(files, { agentFolders }))).toEqual({
      manifest: {
        format: 1,
        name: "marketing",
        version: "1.0.0-rc.1+5",
        description: "Content: and media.",
        agents: ["seo", "ads"],
      },
      agents: [
        { slug: "ads", prompt: "You write ads.\n" },
        { slug: "seo", prompt: "You check pages." },
      ],
      files,
    })
  })

  it("returns what each agent asks for in format 2, beside its prompt", () => {
    const files = packFiles({
      "pack.yaml": `${MANIFEST_2}  - seo\n`,
      "agents/seo/prompt.md": "You check pages.",
    })
    const pack = accepted(
      check(files, { agentFolders: new Set(["seo", "ads"]) }),
    )
    expect(pack.manifest).toMatchObject({ format: 2, agents: ["ads", "seo"] })
    expect(pack.agents).toStrictEqual([
      {
        slug: "ads",
        prompt: "You write ads.\n",
        defaultModel: "example/large-1",
        capabilities: { files: "write", shell: true },
        limits: { steps: 40, commandMs: 60_000 },
      },
      { slug: "seo", prompt: "You check pages." },
    ])
  })

  it("compares the folders with the slugs of format 2, in both directions", () => {
    const files = packFiles({
      "pack.yaml": MANIFEST_2.replace("slug: ads", "slug: seo"),
    })
    expect(reasons(check(files))).toEqual([
      'pack.yaml:5 agent "seo" is in the list, but there is no agents/seo',
      'agents/ads agent "ads" is not in the agents list of pack.yaml',
    ])
  })

  it.each([
    ["Windows line endings", "a\r\nb\r\n"],
    ["a line feed and nothing else at the start", "\n\na"],
    ["no line feed at the end", "a"],
    ["a decomposed accent", "e\u0301"],
    ["a precomposed accent", "\u00e9"],
    ["front matter", "---\nname: ads\n---\nYou write ads.\n"],
    ["a byte order mark after the start", "a\ufeff"],
    ["characters that do not show", "a\u200b\u2028\u202e\u{e0041}"],
    ["tabs", "\ta\t"],
    ["only a no-break space", "\u00a0"],
    ["only a zero width space", "\u200b"],
    ["only an em space", "\u2003"],
    ["exactly 256 KiB", "a".repeat(MAX_PROMPT)],
    ["exactly 256 KiB of two-byte characters", "é".repeat(MAX_PROMPT / 2)],
  ])("keeps a prompt with %s as it is", (_, prompt) => {
    const { agents, files } = accepted(checkPrompt(prompt))
    expect(agents).toEqual([{ slug: "ads", prompt }])
    expect(files.get(PROMPT)).toEqual(bytes(prompt))
  })

  it.each([
    ["no bytes", "", "is empty"],
    ["only blank characters", " \t\r\n \n", "is empty"],
    [
      "one byte over 256 KiB",
      "a".repeat(MAX_PROMPT + 1),
      "is larger than 256 KiB",
    ],
    [
      "more than 256 KiB in fewer characters",
      "é".repeat(MAX_PROMPT / 2 + 1),
      "is larger than 256 KiB",
    ],
    ["a byte that is not UTF-8", Uint8Array.of(97, 255), "is not valid UTF-8"],
    ["half a character", Uint8Array.of(0xc3), "is not valid UTF-8"],
    [
      "an encoded surrogate",
      Uint8Array.of(0xed, 0xa0, 0x80),
      "is not valid UTF-8",
    ],
  ])("refuses a prompt with %s", (_, prompt, reason) => {
    expect(reasons(checkPrompt(prompt))).toEqual([`${PROMPT} ${reason}`])
  })

  it.each([
    [
      "a byte order mark",
      "\ufeffa",
      1,
      "starts with a byte order mark: save it as plain UTF-8",
    ],
    ["a NUL", "a\0", 1, "has the control character U+0000"],
    ["an escape", "a\nb\n\x1b[2J", 3, "has the control character U+001B"],
    ["a form feed", "a\r\n\f", 2, "has the control character U+000C"],
    ["a delete", "\x7f", 1, "has the control character U+007F"],
    ["a C1 control", "\n\u0085", 2, "has the control character U+0085"],
    ["two controls", "a\x01\n\x02", 1, "has the control character U+0001"],
  ])("says the line of %s in a prompt", (_, prompt, line, reason) => {
    expect(reasons(checkPrompt(prompt))).toEqual([
      `${PROMPT}:${line} ${reason}`,
    ])
  })

  it("reports every problem at once, by path and by line", () => {
    const files = packFiles({
      "pack.yaml":
        "format: 1\nname: Marketing\nversion: 1.0.0\nagents:\n  - zeta\n  - ads\n  - ads\ncolor: red\n",
      "agents/ads/prompt.md": "\n",
      "agents/Seo/prompt.md": "\0",
    })
    const result = check(files, {
      agentFolders: new Set(["seo-2", "Seo", "ads"]),
      problems: [
        {
          code: "unknown-file",
          path: "notes.txt",
          message: "is not part of the pack format",
        },
        {
          code: "unknown-file",
          path: "README.md",
          message: "is not part of the pack format",
        },
      ],
    })
    const slug =
      'is not a slug: use lowercase letters, digits and single hyphens, such as "social-media"'
    expect(reasons(result)).toEqual([
      `pack.yaml:2 name "Marketing" ${slug}`,
      'pack.yaml:5 agent "zeta" is in the list, but there is no agents/zeta',
      'pack.yaml:7 agent "ads" is in the list more than once',
      'pack.yaml:8 "color" is not a field of format 1',
      "README.md is not part of the pack format",
      `agents/Seo agent "Seo" ${slug}`,
      "agents/Seo/prompt.md:1 has the control character U+0000",
      "agents/ads/prompt.md is empty",
      'agents/seo-2 agent "seo-2" is not in the agents list of pack.yaml',
      "agents/seo-2/prompt.md is missing",
      "notes.txt is not part of the pack format",
    ])
  })

  it("does not compare the folders with a list that it cannot read", () => {
    const manifest = "format: 1\nname: marketing\nversion: 1.0.0\nagents: ads\n"
    const files = packFiles({ "pack.yaml": manifest })
    expect(reasons(check(files))).toEqual([
      "pack.yaml:4 agents must be a list of slugs",
    ])
  })

  it("does not say that a prompt is missing when the reader refused it", () => {
    const files = packFiles({ [PROMPT]: undefined })
    const problems = [
      { code: "symbolic-link", path: PROMPT, message: "is a symbolic link" },
    ] as const
    expect(reasons(check(files, { problems }))).toEqual([
      `${PROMPT} is a symbolic link`,
    ])
  })

  it("reports the size of the archive between the manifest and the other files", () => {
    const files = packFiles({
      "pack.yaml": "format: 1\nversion: 1.0.0\nagents: [ads]\n",
      [PROMPT]: new Uint8Array(10 * 1024 * 1024),
    })
    expect(reasons(check(files))).toEqual([
      "pack.yaml name is missing",
      "is larger than 10 MiB",
      `${PROMPT} is larger than 256 KiB`,
    ])
  })
})
