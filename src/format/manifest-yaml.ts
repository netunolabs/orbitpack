import {
  type Document,
  isAlias,
  isMap,
  isNode,
  isScalar,
  LineCounter,
  type ParsedNode,
  parseDocument,
  visit,
  type YAMLMap,
} from "yaml"
import { FORMAT } from "./limits.ts"
import type { Problem } from "./problem.ts"
import { quote } from "./text.ts"

export const MANIFEST_PATH = "pack.yaml"

const FIELDS = ["format", "name", "version", "description", "agents"]

export type Field = { readonly line: number; readonly value: unknown }

type Root = YAMLMap<ParsedNode, ParsedNode | null>

function keyName(key: ParsedNode): string {
  if (!isScalar(key)) return key.toString()
  return typeof key.value === "string" ? key.value : (key.source ?? "")
}

/** The YAML side of the manifest: syntax, lines and the top-level fields, with no type conversion. */
export class ManifestReader {
  readonly problems: Problem[] = []
  readonly #lines = new LineCounter()
  readonly #document: Document.Parsed

  constructor(text: string) {
    // `uniqueKeys` compares every pair of keys, which is slow on a hostile manifest: fields() does it.
    this.#document = parseDocument(text, {
      lineCounter: this.#lines,
      prettyErrors: false,
      schema: "core",
      uniqueKeys: false,
      version: "1.2",
    })
  }

  add(message: string, line?: number): void {
    const path = MANIFEST_PATH
    this.problems.push(line ? { path, line, message } : { path, message })
  }

  line(node: unknown): number {
    const offset = isNode(node) ? (node.range?.[0] ?? 0) : 0
    return this.#lines.linePos(offset).line
  }

  root(): Root | undefined {
    const [error] = this.#document.errors
    if (error) {
      const { line } = this.#lines.linePos(error.pos[0])
      this.add(`is not valid YAML: ${error.message}`, line)
      return undefined
    }
    if (!isMap(this.#document.contents)) {
      this.add("is not a list of fields, such as `name: marketing`")
      return undefined
    }
    return this.#document.contents
  }

  fields(root: Root): Map<string, Field> {
    const fields = new Map<string, Field>()
    for (const { key, value } of root.items) {
      const line = this.line(key)
      const name = keyName(key)
      if (!FIELDS.includes(name)) {
        this.add(`${quote(name)} is not a field of format ${FORMAT}`, line)
      } else if (fields.has(name)) {
        this.add(`${name} is in the manifest more than once`, line)
      } else {
        fields.set(name, { line, value })
      }
    }
    return fields
  }

  /** What YAML allows and the format does not, because readers disagree on it. */
  plainYaml(): void {
    const { yaml, tags } = this.#document.directives
    if (yaml.explicit || Object.keys(tags).length > 1) {
      this.add("has a YAML directive (a line that starts with %)")
    }
    for (const warning of this.#document.warnings) {
      const { line } = this.#lines.linePos(warning.pos[0])
      this.add(`is not plain YAML: ${warning.message}`, line)
    }
    visit(this.#document, {
      Node: (_, node) => {
        if (isAlias(node)) {
          this.add(`has a YAML alias, *${node.source}`, this.line(node))
          return
        }
        if (node.anchor) {
          this.add(`has a YAML anchor, &${node.anchor}`, this.line(node))
        }
        if (node.tag) this.add(`has a YAML tag, ${node.tag}`, this.line(node))
      },
    })
  }
}
