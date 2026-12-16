import {
  type Document,
  type ErrorCode,
  isAlias,
  isCollection,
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
  type YAMLParseError,
} from "yaml"
import { FORMAT } from "./limits.ts"
import type { Problem } from "./problem.ts"
import { codePoint, escapeText, quote, shorten } from "./text.ts"
import {
  disputedCharacter,
  disputedSource,
  UNCLOSED_QUOTE,
} from "./yaml-disputes.ts"

export const MANIFEST_PATH = "pack.yaml"

const FIELDS = ["format", "name", "version", "description", "agents"]

export type Field = { readonly line: number; readonly value: unknown }

type Root = YAMLMap.Parsed<ParsedNode, ParsedNode | null>

const MAX_MESSAGE_CHARS = 1000
const TOO_DEEP = "is nested too deeply"

type Parsed = {
  readonly document: Document.Parsed
  /** The offsets of the lines that start with %. */
  readonly directives: readonly number[]
}

function parse(text: string, lineCounter: LineCounter): Parsed | undefined {
  try {
    // `uniqueKeys` compares every pair of keys, which is slow on a hostile manifest: fields() does it.
    const document = parseDocument(text, {
      lineCounter,
      prettyErrors: false,
      schema: "core",
      uniqueKeys: false,
      version: "1.2",
    })
    const tokens = [...new Parser().parse(text)]
    const directives = tokens.filter(({ type }) => type === "directive")
    return { document, directives: directives.map(({ offset }) => offset) }
  } catch (error) {
    // The library limits the depth only after its parser, which is recursive.
    if (error instanceof RangeError) return undefined
    throw error
  }
}

/** The errors that the library words for a programmer. */
const YAML_ERRORS: Partial<Record<ErrorCode, string>> = {
  BAD_SCALAR_START:
    "has a value that starts with a special character: put the whole value in quotes",
  BLOCK_AS_IMPLICIT_KEY:
    "has a colon inside a value, or a line with the wrong indentation: put the value in quotes, or align the line",
  MULTIPLE_DOCS: "has more than one YAML document",
  MULTILINE_IMPLICIT_KEY:
    'has a line that is not "field: value": check the space after the colon',
  RESOURCE_EXHAUSTION: TOO_DEEP,
  UNEXPECTED_TOKEN:
    "has text that YAML does not expect here: put the whole value in quotes",
}

function yamlError({ code, message }: YAMLParseError): string {
  if (message.startsWith("Missing closing")) return UNCLOSED_QUOTE
  return YAML_ERRORS[code] ?? `is not valid YAML: ${message}`
}

/** The YAML side of the manifest: syntax, lines and the top-level fields, with no type conversion. */
export class ManifestReader {
  readonly problems: Problem[] = []
  readonly #lines = new LineCounter()
  readonly #text: string
  readonly #parsed: Parsed | undefined

  constructor(text: string) {
    // In YAML a lone carriage return ends a line, and the library takes it as text.
    this.#text = text.replace(/\r\n?/g, "\n")
    this.#parsed = parse(this.#text, this.#lines)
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
    if (!this.#parsed) {
      this.add(TOO_DEEP)
      return undefined
    }
    const { contents, errors } = this.#parsed.document
    const [error] = errors
    if (error) {
      // An error at the end of the file is on the line after the last one.
      const last = this.#text.trimEnd().split("\n").length
      const line = Math.min(this.#lines.linePos(error.pos[0]).line, last)
      this.add(yamlError(error), line)
      return undefined
    }
    if (!isMap(contents)) {
      this.add("is not a list of fields, such as `name: marketing`")
      return undefined
    }
    return contents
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

  /** The library is more lenient than YAML with these two, and other readers are not. */
  #checkLayout(root: Root, key: ParsedNode, value: ParsedNode | null): void {
    if (!/^[ \t]*:/.test(this.#text.slice(key.range[1]))) {
      this.add("has a field name without its colon beside it", this.line(key))
    }
    if (root.flow || !isCollection(value) || !value.flow) return
    const closing = this.#lines.linePos(value.range[1] - 1)
    if (closing.line === this.#lines.linePos(value.range[0]).line) return
    // Only spaces count as indentation: a tab does not.
    const spaces = /^ */.exec(this.#lineText(closing.line))?.[0].length ?? 0
    if (spaces < this.#lines.linePos(root.range[0]).col) {
      this.add(
        "has a closing bracket that is not indented: put spaces before it",
        closing.line,
      )
    }
  }

  #lineText(line: number): string {
    return this.#text.slice(this.#lines.lineStarts[line - 1])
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
        this.#checkLayout(root, key, value)
        fields.set(name, { line, value })
      }
    }
    return fields
  }

  /** What YAML allows and the format does not, because readers disagree on it. */
  plainYaml(): void {
    const character = disputedCharacter(this.#text)
    if (character) {
      const { line } = this.#lines.linePos(character.index)
      const message = `has the character U+${codePoint(character[0])}: YAML readers do not agree on it`
      this.add(message, line)
    }
    for (const offset of this.#parsed?.directives ?? []) {
      const { line } = this.#lines.linePos(offset)
      this.add("has a YAML directive (a line that starts with %)", line)
    }
    if (this.#parsed) {
      visit(this.#parsed.document, { Node: (_, node) => this.#checkNode(node) })
    }
  }

  #checkNode(node: Node): void {
    const line = this.line(node)
    if (isAlias(node)) {
      this.add(`has a YAML alias, *${node.source}`, line)
      return
    }
    if (node.anchor) this.add(`has a YAML anchor, &${node.anchor}`, line)
    if (node.tag) this.add(`has a YAML tag, ${node.tag}`, line)
    const wrong = isScalar(node) && disputedSource(this.#source(node))
    if (wrong) this.add(wrong, line)
  }
}
