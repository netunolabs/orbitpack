import { MANIFEST_PATH } from "../../src/format/manifest-yaml.ts"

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
