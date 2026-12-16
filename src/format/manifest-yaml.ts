import {
  type Document,
  type ErrorCode,
  isAlias,
  isMap,
  isNode,
  isScalar,
  LineCounter,
  type Node,
  type ParsedNode,
  Parser,
  parseDocument,
  visit,
  type YAMLMap,
} from "yaml"
import { FORMAT } from "./limits.ts"
import type { Problem } from "./problem.ts"
import { escapeText, quote, shorten } from "./text.ts"

export const MANIFEST_PATH = "pack.yaml"

const FIELDS = ["format", "name", "version", "description", "agents"]

export type Field = { readonly line: number; readonly value: unknown }

type Root = YAMLMap<ParsedNode, ParsedNode | null>

const MAX_MESSAGE_CHARS = 1000
/** A character written as two escapes, as JSON does. Some YAML readers refuse it and others read two characters. */
const SURROGATE_PAIR =
  /(?<!\\)(?:\\\\)*\\u[dD][89abAB][0-9a-fA-F]{2}\\u[dD][c-fC-F]/

/** The errors that the library words for a programmer. */
const YAML_ERRORS: Partial<Record<ErrorCode, string>> = {
  MULTIPLE_DOCS: "has more than one YAML document",
  RESOURCE_EXHAUSTION: "is nested too deeply",
}

/** The YAML side of the manifest: syntax, lines and the top-level fields, with no type conversion. */
export class ManifestReader {
  readonly problems: Problem[] = []
  readonly #lines = new LineCounter()
  readonly #text: string
  readonly #document: Document.Parsed

  constructor(text: string) {
    // In YAML a lone carriage return ends a line, and the library takes it as text.
    this.#text = text.replace(/\r\n?/g, "\n")
    // `uniqueKeys` compares every pair of keys, which is slow on a hostile manifest: fields() does it.
    this.#document = parseDocument(this.#text, {
      lineCounter: this.#lines,
      prettyErrors: false,
      schema: "core",
      uniqueKeys: false,
      version: "1.2",
    })
  }

  add(text: string, line?: number): void {
    const path = MANIFEST_PATH
    const message = escapeText(shorten(text, MAX_MESSAGE_CHARS))
    this.problems.push(line ? { path, line, message } : { path, message })
  }

  line(node: unknown): number {
    const offset = isNode(node) ? (node.range?.[0] ?? 0) : 0
    return this.#lines.linePos(offset).line
  }

  root(): Root | undefined {
    const [error] = this.#document.errors
    if (error) {
      // An error at the end of the file is on the line after the last one.
      const last = this.#text.trimEnd().split("\n").length
      const line = Math.min(this.#lines.linePos(error.pos[0]).line, last)
      const message = YAML_ERRORS[error.code]
      this.add(message ?? `is not valid YAML: ${error.message}`, line)
      return undefined
    }
    if (!isMap(this.#document.contents)) {
      this.add("is not a list of fields, such as `name: marketing`")
      return undefined
    }
    return this.#document.contents
  }

  #source({ range }: Node): string {
    return range ? this.#text.slice(range[0], range[1]) : ""
  }

  /** A key that is not text is shown as it is in the file: its toString() takes exponential time. */
  #keyName(key: ParsedNode): string {
    return isScalar(key) && typeof key.value === "string"
      ? key.value
      : this.#source(key)
  }

  fields(root: Root): Map<string, Field> {
    const fields = new Map<string, Field>()
    for (const { key, value } of root.items) {
      const line = this.line(key)
      const name = this.#keyName(key)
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
    for (const token of new Parser().parse(this.#text)) {
      if (token.type === "directive") {
        const { line } = this.#lines.linePos(token.offset)
        this.add("has a YAML directive (a line that starts with %)", line)
      }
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
        if (
          isScalar(node) &&
          node.type === "QUOTE_DOUBLE" &&
          SURROGATE_PAIR.test(this.#source(node))
        ) {
          this.add(
            "has a character written as two escapes: write the character itself",
            this.line(node),
          )
        }
      },
    })
  }
}
