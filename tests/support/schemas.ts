import { Ajv } from "ajv"
import schema1 from "../../schema/pack-1.schema.json" with { type: "json" }
import schema2 from "../../schema/pack-2.schema.json" with { type: "json" }
import type { Format } from "../../src/format/limits.ts"
import { readManifest } from "../../src/format/manifest.ts"
import { bytes } from "./pack.ts"

const ajv = new Ajv()

export const MATCHES = {
  1: ajv.compile(schema1),
  2: ajv.compile(schema2),
} as const

/** Who accepts the value as a manifest of this format. The reader gets it as JSON, which is also YAML. */
export function acceptedBy(format: Format, value: unknown): string[] {
  const { manifest } = readManifest(bytes(JSON.stringify(value)))
  const accepted = {
    schema: MATCHES[format](value),
    reader: manifest?.format === format,
  }
  return Object.entries(accepted).flatMap(([who, yes]) => (yes ? [who] : []))
}
