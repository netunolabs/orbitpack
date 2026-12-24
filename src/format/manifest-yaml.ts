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
  type YAMLSeq,
} from "yaml"
import type { Format } from "./limits.ts"
import type { Problem } from "./problem.ts"
import { escapeText, quote, shorten } from "./text.ts"
import {
  disputedCharacter,
  disputedSource,
  UNCLOSED_QUOTE,
} from "./yaml-disputes.ts"

export const MANIFEST_PATH = "pack.yaml"

type Value = ParsedNode | null

export type Field = { readonly line: number; readonly value: Value }

type Mapping = YAMLMap.Parsed<ParsedNode, Value>

/** A mapping that the format describes, with what the problems call it. */
export type Shape = {
  readonly fields: readonly string[]
  /** What an unknown field is not a field of. */
  readonly of: string
  /** Where a repeated field is. */
  readonly in: string
}

const MAX_MESSAGE_CHARS = 1000
const TOO_DEEP = "is nested too deeply"

type Parsed = {
  readonly document: Document.Parsed
  readonly errors: readonly YAMLParseError[]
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
    const errors = document.errors.filter((error) => !isFalse(error, text))
    if (errors.length > 0) return { document, errors, directives: [] }
    const tokens = [...new Parser().parse(text)]
    const directives = tokens.filter(({ type }) => type === "directive")
    const offsets = directives.map(({ offset }) => offset)
    return { document, errors, directives: offsets }
  } catch (error) {
    // The library limits the depth only after its parser, which is recursive.
    if (error instanceof RangeError) return undefined
    throw error
  }
}

/** The library refuses a comment at the start of a line after some values, and YAML does not. */
function isFalse({ message, pos: [start] }: YAMLParseError, text: string) {
  return (
    message.startsWith("Comments must be separated") && text[start - 1] === "\n"
  )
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

  root(): Mapping | undefined {
    if (!this.#parsed) {
      this.add(TOO_DEEP)
      return undefined
    }
    const { document, errors } = this.#parsed
    const { contents } = document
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

  /** The library is more lenient than YAML with these, and other readers are not. */
  #checkLayout(mapping: Mapping, key: ParsedNode, value: Value): void {
    const after = this.#text.slice(key.range[1])
    if (this.#source(key).includes("\n")) {
      this.add("has a field name in more than one line", this.line(key))
    } else if (!/^ *:/.test(after)) {
      this.add("has a field name without its colon beside it", this.line(key))
    } else if (
      isScalar(key) &&
      key.type === "PLAIN" &&
      /^ *:[[{]/.test(after)
    ) {
      this.add("has no space after the colon", this.line(key))
    }
    this.checkClosing(mapping, value)
  }

  /** In YAML the bracket that closes a value is indented more than what the value is in. */
  checkClosing(parent: Mapping | YAMLSeq.Parsed, value: Value): void {
    if (parent.flow || !isCollection(value) || !value.flow) return
    const closing = this.#lines.linePos(value.range[1] - 1)
    if (closing.col <= this.#lines.linePos(parent.range[0]).col) {
      this.add(
        "has a closing bracket that is not indented: put spaces before it",
        closing.line,
      )
    }
  }

  fields(mapping: Mapping, shape: Shape): Map<string, Field> {
    const fields = new Map<string, Field>()
    for (const { key, value } of mapping.items) {
      const line = this.line(key)
      const name = this.#keyName(key)
      if (!shape.fields.includes(name)) {
        this.add(`${quote(name)} is not a field of ${shape.of}`, line)
      } else if (fields.has(name)) {
        this.add(`${name} is in ${shape.in} more than once`, line)
      } else {
        this.#checkLayout(mapping, key, value)
        fields.set(name, { line, value })
      }
    }
    return fields
  }

  /** What YAML allows and the format does not, because readers disagree on it. */
  plainYaml(format: Format): void {
    const character = disputedCharacter(this.#text)
    if (character) {
      const { line } = this.#lines.linePos(character.index)
      this.add(character.message, line)
    }
    for (const offset of this.#parsed?.directives ?? []) {
      const { line } = this.#lines.linePos(offset)
      this.add("has a YAML directive (a line that starts with %)", line)
    }
    if (!this.#parsed) return
    visit(this.#parsed.document, {
      Node: (key, node, path) => {
        this.#checkNode(node, format)
        const inBraces = path.findLast(isCollection)?.flow
        if (format !== 1 && inBraces && key !== "key") this.#checkQuotes(node)
      },
    })
  }

  /** Some readers refuse `{ model: a:b }` and `{ description: Why? }`. */
  #checkQuotes(node: Node): void {
    if (!isScalar(node) || node.type !== "PLAIN") return
    const { value } = node
    if (typeof value !== "string") return
    const character = /[:?]/.exec(value)?.[0]
    if (!character) return
    const name = character === ":" ? "colon" : "question mark"
    this.add(
      `has a ${name} in text between braces, and not every YAML reader accepts it: write ${quote(value)}, with quotes`,
      this.line(node),
    )
  }

  #checkNode(node: Node, format: Format): void {
    const line = this.line(node)
    if (isAlias(node)) {
      this.add(`has a YAML alias, *${node.source}`, line)
      return
    }
    if (node.anchor) this.add(`has a YAML anchor, &${node.anchor}`, line)
    if (node.tag) this.add(`has a YAML tag, ${node.tag}`, line)
    const wrong = isScalar(node) && disputedSource(this.#source(node), format)
    if (wrong) this.add(wrong, line)
  }
}
