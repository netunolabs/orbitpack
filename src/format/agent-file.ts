import { NAME } from "./fields.ts"
import { MAX_AGENT_FILE_BYTES } from "./limits.ts"
import { invalid, type Result, valid } from "./problem.ts"
import {
  type AgentSettings,
  readCapabilities,
  readLimits,
  readModel,
  WORDS_3,
} from "./settings.ts"
import { decodeText } from "./text.ts"
import { readText } from "./values.ts"
import { type Shape, YamlReader } from "./yaml-reader.ts"

/** What `agent.yaml` says of an agent in format 3. */
export type AgentFile = AgentSettings & { readonly name: string }

const AGENT_FILE_SHAPE: Shape = {
  fields: ["name", "default_model", "capabilities", "limits"],
  of: "agent.yaml in format 3",
  in: "agent.yaml",
  renamed: new Map([
    ["model", "default_model"],
    ["defaultModel", "default_model"],
  ]),
}

function readFields(reader: YamlReader): AgentFile | undefined {
  const root = reader.root("name: Copywriter")
  if (!root) return undefined
  reader.plainYaml(3)
  const fields = reader.fields(root, AGENT_FILE_SHAPE)
  const nameField = fields.get("name")
  if (!nameField) reader.add("missing-field", "name is missing")
  const name = nameField && readText(reader, "name", nameField, NAME)
  const defaultModel = readModel(reader, WORDS_3, fields)
  const capabilities = fields.get("capabilities")
  const limits = fields.get("limits")
  const settings: AgentSettings = {
    ...(defaultModel !== undefined && { defaultModel }),
    ...(capabilities && {
      capabilities: readCapabilities(reader, WORDS_3, capabilities),
    }),
    ...(limits && { limits: readLimits(reader, WORDS_3, limits) }),
  }
  return name === undefined ? undefined : { name, ...settings }
}

/** Reads and checks the `agent.yaml` at `path`, which is where its problems point. */
export function readAgentFile(
  path: string,
  bytes: Uint8Array,
): Result<AgentFile> {
  if (bytes.byteLength > MAX_AGENT_FILE_BYTES) {
    return invalid({
      code: "too-large",
      path,
      message: "is larger than 16 KiB",
    })
  }
  const text = decodeText(path, bytes)
  if (!text.ok) return text
  const reader = new YamlReader(path, text.value)
  const file = readFields(reader)
  const { problems } = reader
  if (problems.length > 0 || !file) return { ok: false, problems }
  return valid(file)
}
