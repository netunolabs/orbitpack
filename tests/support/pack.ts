import { MANIFEST_PATH } from "../../src/format/paths.ts"

export function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

export const MANIFEST = `format: 1
name: marketing
version: 1.0.0
agents:
  - ads
`

/** The agent of MANIFEST, asking for everything that format 2 has. */
export const MANIFEST_2 = `format: 2
name: marketing
version: 1.0.0
agents:
  - slug: ads
    model: example/large-1
    capabilities:
      files: write
      shell: true
    limits:
      maxSteps: 40
      commandDeadlineMs: 60000
`

/** The files of the smallest valid pack, with the given files added or replaced. `undefined` removes one. */
export function packFiles(
  changes: Readonly<Record<string, string | Uint8Array | undefined>> = {},
): Map<string, Uint8Array> {
  const files = new Map([
    [MANIFEST_PATH, bytes(MANIFEST)],
    ["agents/ads/prompt.md", bytes("You write ads.\n")],
  ])
  for (const [path, content] of Object.entries(changes)) {
    if (content === undefined) files.delete(path)
    else files.set(path, typeof content === "string" ? bytes(content) : content)
  }
  return files
}

/** The pack of MANIFEST in format 3, where the agent has its fields in agent.yaml. */
export const MANIFEST_3 = MANIFEST.replace("format: 1", "format: 3")

/** An agent.yaml that has every field of format 3. Its fields after the name start on line 2. */
export const AGENT_YAML = `name: Ad writer
default_model: example/large-1
capabilities:
  files: write
  shell: true
limits:
  steps: 40
  turn_ms: 600000
  command_ms: 60000
`

/** What AGENT_YAML says, as the library gives it. */
export const AGENT_YAML_FIELDS = {
  name: "Ad writer",
  defaultModel: "example/large-1",
  capabilities: { files: "write", shell: true },
  limits: { steps: 40, turnMs: 600_000, commandMs: 60_000 },
} as const

/** The files of the smallest valid pack of format 3, with the given files added, replaced or removed. */
export function packFiles3(
  changes: Readonly<Record<string, string | Uint8Array | undefined>> = {},
): Map<string, Uint8Array> {
  return packFiles({
    "pack.yaml": MANIFEST_3,
    "agents/ads/agent.yaml": AGENT_YAML,
    ...changes,
  })
}
