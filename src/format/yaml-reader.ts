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
import type { Problem, ProblemCode, Wrong } from "./problem.ts"
import { escapeText, quote, shorten } from "./text.ts"
import {
  dispute,
  disputedCharacter,
  disputedSource,
  UNCLOSED_QUOTE,
} from "./yaml-disputes.ts"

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
  /** The field to write instead of a name that is close to it, such as one from another format. */
  readonly renamed?: ReadonlyMap<string, string>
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
  UNEXPECTED_TOKEN:
    "has text that YAML does not expect here: put the whole value in quotes",
}

function yamlError({ code, message }: YAMLParseError): Wrong {
  if (code === "RESOURCE_EXHAUSTION")
    return { code: "too-deep", message: TOO_DEEP }
  if (message.startsWith("Missing closing")) return UNCLOSED_QUOTE
  const known = YAML_ERRORS[code]
  return {
    code: "yaml-syntax",
    message: known ?? `is not valid YAML: ${message}`,
  }
}

/** The YAML side of a file of the format: syntax, lines and fields, with no type conversion. */
export class YamlReader {
  readonly problems: Problem[] = []
  readonly #path: string
  readonly #lines = new LineCounter()
  readonly #text: string
  readonly #parsed: Parsed | undefined

  constructor(path: string, text: string) {
    this.#path = path
    // In YAML a lone carriage return ends a line, and the library takes it as text.
    this.#text = text.replace(/\r\n?/g, "\n")
    this.#parsed = parse(this.#text, this.#lines)
  }

  add(code: ProblemCode, text: string, line?: number): void {
    const path = this.#path
    const message = escapeText(shorten(text, MAX_MESSAGE_CHARS))
    this.problems.push(
      line ? { code, path, line, message } : { code, path, message },
    )
  }

  #addWrong({ code, message }: Wrong, line?: number): void {
    this.add(code, message, line)
  }

  line(node: unknown): number {
    const offset = isNode(node) ? (node.range?.[0] ?? 0) : 0
    return this.#lines.linePos(offset).line
  }

  /** The mapping at the top of the file. `example` is a field that the file could have. */
  root(example: string): Mapping | undefined {
    if (!this.#parsed) {
      this.add("too-deep", TOO_DEEP)
      return undefined
    }
    const { document, errors } = this.#parsed
    const { contents } = document
    const [error] = errors
    if (error) {
      // An error at the end of the file is on the line after the last one.
      const last = this.#text.trimEnd().split("\n").length
      const line = Math.min(this.#lines.linePos(error.pos[0]).line, last)
      this.#addWrong(yamlError(error), line)
      return undefined
    }
    if (!isMap(contents)) {
      this.add("wrong-type", `is not a list of fields, such as \`${example}\``)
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
    const line = this.line(key)
    if (this.#source(key).includes("\n")) {
      this.#addWrong(dispute("has a field name in more than one line"), line)
    } else if (!/^ *:/.test(after)) {
      this.#addWrong(
        dispute("has a field name without its colon beside it"),
        line,
      )
    } else if (
      isScalar(key) &&
      key.type === "PLAIN" &&
      /^ *:[[{]/.test(after)
    ) {
      this.#addWrong(dispute("has no space after the colon"), line)
    }
    this.checkClosing(mapping, value)
  }

  /** In YAML the bracket that closes a value is indented more than what the value is in. */
  checkClosing(parent: Mapping | YAMLSeq.Parsed, value: Value): void {
    if (parent.flow || !isCollection(value) || !value.flow) return
    const closing = this.#lines.linePos(value.range[1] - 1)
    if (closing.col <= this.#lines.linePos(parent.range[0]).col) {
      this.#addWrong(
        dispute(
          "has a closing bracket that is not indented: put spaces before it",
        ),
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
        const instead = shape.renamed?.get(name)
        const hint = instead ? `: write ${instead}` : ""
        const message = `${quote(name)} is not a field of ${shape.of}${hint}`
        this.add("unknown-field", message, line)
      } else if (fields.has(name)) {
        const message = `${name} is in ${shape.in} more than once`
        this.add("duplicate-field", message, line)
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
      this.#addWrong(character, line)
    }
    for (const offset of this.#parsed?.directives ?? []) {
      const { line } = this.#lines.linePos(offset)
      const message = "has a YAML directive (a line that starts with %)"
      this.add("yaml-directive", message, line)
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
    this.#addWrong(
      dispute(
        `has a ${name} in text between braces, and not every YAML reader accepts it: write ${quote(value)}, with quotes`,
      ),
      this.line(node),
    )
  }

  #checkNode(node: Node, format: Format): void {
    const line = this.line(node)
    if (isAlias(node)) {
      this.add("yaml-alias", `has a YAML alias, *${node.source}`, line)
      return
    }
    if (node.anchor) {
      this.add("yaml-anchor", `has a YAML anchor, &${node.anchor}`, line)
    }
    if (node.tag) this.add("yaml-tag", `has a YAML tag, ${node.tag}`, line)
    const wrong = isScalar(node) && disputedSource(this.#source(node), format)
    if (wrong) this.#addWrong(wrong, line)
  }
}
