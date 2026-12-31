import fc from "fast-check"
import { describe, expect, it } from "vitest"
import type { Pack } from "../../src/format/content.ts"
import { readPack } from "../../src/format/files.ts"
import { type OneAgent, oneAgentFiles } from "../../src/format/one-agent.ts"
import { encodePack } from "../../src/format/pack.ts"
import type { Files } from "../../src/format/tar.ts"
import { accepted } from "../support/accepted.ts"
import { contents } from "../support/contents.ts"
import { MODELS } from "../support/manifest-cases.ts"
import {
  AGENT_YAML,
  MANIFEST_2,
  MANIFEST_3,
  packFiles,
  packFiles3,
} from "../support/pack.ts"

const CHOICE: OneAgent = { slug: "ads", name: "solo", version: "2.0.0" }

function packOf(files: Files): Pack {
  return accepted(readPack(files))
}

/** The files of the new pack as text, after encodePack() has checked them. */
function built(pack: Pack, choice: OneAgent = CHOICE): Record<string, string> {
  const files = oneAgentFiles(pack, choice)
  if (!files) throw new Error("no agent")
  accepted(encodePack(files))
  return contents(files)
}

describe("oneAgentFiles", () => {
  it("keeps one agent of a pack of format 1, and gives the pack its name and version", () => {
    const pack = packOf(
      packFiles({
        "pack.yaml":
          "format: 1\nname: marketing\nversion: 1.0.0\ndescription: All.\nagents: [ads, seo]\n",
        "agents/seo/prompt.md": "You check pages.",
      }),
    )
    expect(built(pack)).toEqual({
      "pack.yaml": "format: 1\nname: solo\nversion: 2.0.0\nagents:\n  - ads\n",
      "agents/ads/prompt.md": "You write ads.\n",
    })
  })

  it("keeps the bytes of agent.yaml and of the prompt in format 3", () => {
    const pack = packOf(
      packFiles3({
        "pack.yaml": `${MANIFEST_3}  - seo\n`,
        "agents/seo/agent.yaml": "name: Search editor\n",
        "agents/seo/prompt.md": "You check pages.",
      }),
    )
    expect(built(pack)).toEqual({
      "pack.yaml": "format: 3\nname: solo\nversion: 2.0.0\nagents:\n  - ads\n",
      "agents/ads/agent.yaml": AGENT_YAML,
      "agents/ads/prompt.md": "You write ads.\n",
    })
  })

  it("writes what an agent of format 2 asks for, with the words of format 2", () => {
    const pack = packOf(
      packFiles({
        "pack.yaml": `${MANIFEST_2}  - seo\n`,
        "agents/seo/prompt.md": "x",
      }),
    )
    expect(built(pack)["pack.yaml"]).toBe(
      [
        "format: 2",
        "name: solo",
        "version: 2.0.0",
        "agents:",
        "  - slug: ads",
        "    model: example/large-1",
        "    capabilities:",
        "      files: write",
        "      shell: true",
        "    limits:",
        "      maxSteps: 40",
        "      commandDeadlineMs: 60000",
        "",
      ].join("\n"),
    )
    expect(built(pack, { ...CHOICE, slug: "seo" })["pack.yaml"]).toMatch(
      /\nagents:\n {2}- seo\n$/,
    )
  })

  it("keeps empty capabilities and limits as empty mappings", () => {
    const manifest =
      "format: 2\nname: m\nversion: 1.0.0\nagents:\n  - slug: ads\n    capabilities: {}\n    limits: {}\n"
    const pack = packOf(packFiles({ "pack.yaml": manifest }))
    expect(built(pack)["pack.yaml"]).toMatch(
      /- slug: ads\n {4}capabilities: \{\}\n {4}limits: \{\}\n$/,
    )
    const files = oneAgentFiles(pack, CHOICE)
    expect(files && packOf(files).agents).toEqual(pack.agents)
  })

  it.each([
    ["a slug of digits", "500", '"500"'],
    ["a slug that YAML 1.1 reads as false", "no", '"no"'],
    ["a slug that YAML reads as null", "null", '"null"'],
    ["a slug that YAML reads as true", "true", '"true"'],
    ["a plain slug", "ads-2", "ads-2"],
  ])("quotes %s only when it needs to", (_, slug, written) => {
    const manifest = `format: 3\nname: m\nversion: 1.0.0\nagents:\n  - "${slug}"\n`
    const files = new Map([
      ["pack.yaml", Buffer.from(manifest)],
      [`agents/${slug}/agent.yaml`, Buffer.from("name: x\n")],
      [`agents/${slug}/prompt.md`, Buffer.from("x")],
    ])
    const text = built(packOf(files), { ...CHOICE, slug })["pack.yaml"]
    expect(text).toContain(`\n  - ${written}\n`)
  })

  it.each(MODELS)(
    "writes the model %s so that it reads back the same",
    (_, model) => {
      const manifest = `format: 2\nname: m\nversion: 1.0.0\nagents:\n  - slug: ads\n    model: "${model}"\n`
      const pack = packOf(packFiles({ "pack.yaml": manifest }))
      const files = oneAgentFiles(pack, CHOICE)
      expect(files && packOf(files).agents).toEqual(pack.agents)
    },
  )

  it("gives the same agent back for anything that format 2 can ask for", () => {
    const optional = { requiredKeys: [] }
    const settings = fc.record(
      {
        model: fc.constantFrom(...MODELS.map(([, model]) => model)),
        capabilities: fc.record(
          {
            files: fc.constantFrom("read", "write"),
            shell: fc.constant(false),
          },
          optional,
        ),
        limits: fc.record(
          {
            maxSteps: fc.integer({ min: 1, max: 10_000 }),
            commandDeadlineMs: fc.integer({ min: 1, max: 86_400_000 }),
          },
          optional,
        ),
      },
      optional,
    )
    fc.assert(
      fc.property(settings, (agent) => {
        const manifest = JSON.stringify({
          format: 2,
          name: "m",
          version: "1.0.0",
          agents: [{ slug: "ads", ...agent }],
        })
        const pack = packOf(packFiles({ "pack.yaml": manifest }))
        const files = oneAgentFiles(pack, CHOICE)
        expect(files && packOf(files).agents).toEqual(pack.agents)
      }),
      { numRuns: 300 },
    )
  })

  it("finds no agent that the pack does not have", () => {
    expect(
      oneAgentFiles(packOf(packFiles()), { ...CHOICE, slug: "seo" }),
    ).toBeUndefined()
  })
})
