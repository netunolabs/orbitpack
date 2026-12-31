import { Ajv } from "ajv"
import agentSchema3 from "../../schema/agent-3.schema.json" with {
  type: "json",
}
import schema1 from "../../schema/pack-1.schema.json" with { type: "json" }
import schema2 from "../../schema/pack-2.schema.json" with { type: "json" }
import schema3 from "../../schema/pack-3.schema.json" with { type: "json" }
import { readAgentFile } from "../../src/format/agent-file.ts"
import type { Format } from "../../src/format/limits.ts"
import { readManifest } from "../../src/format/manifest.ts"
import { bytes } from "./pack.ts"

const ajv = new Ajv()

export const MATCHES = {
  1: ajv.compile(schema1),
  2: ajv.compile(schema2),
  3: ajv.compile(schema3),
} as const

export const MATCHES_AGENT_FILE = ajv.compile(agentSchema3)

function who(accepted: Readonly<Record<string, boolean>>): string[] {
  return Object.entries(accepted).flatMap(([name, yes]) => (yes ? [name] : []))
}

/** Who accepts the value as a manifest of this format. The reader gets it as JSON, which is also YAML. */
export function acceptedBy(format: Format, value: unknown): string[] {
  const { manifest } = readManifest(bytes(JSON.stringify(value)))
  return who({
    schema: MATCHES[format](value),
    reader: manifest?.format === format,
  })
}

/** Who accepts the value as an agent.yaml of format 3. */
export function agentFileAcceptedBy(value: unknown): string[] {
  const file = readAgentFile("agent.yaml", bytes(JSON.stringify(value)))
  return who({ schema: MATCHES_AGENT_FILE(value), reader: file.ok })
}
