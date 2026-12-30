import {
  Composer,
  type Document,
  type LineCounter,
  Parser,
  YAMLParseError,
} from "yaml"

export type ParsedYaml = {
  readonly document: Document.Parsed
  readonly errors: readonly YAMLParseError[]
  /** The offsets of the lines that start with %. */
  readonly directives: readonly number[]
}

/** The library makes an Error for each mistake, and their stack traces cost more than reading the file. */
function withoutStackTraces<T>(run: () => T): T {
  const { stackTraceLimit } = Error
  // Not an assignment, which throws where Error is frozen.
  Reflect.set(Error, "stackTraceLimit", 0)
  try {
    return run()
  } finally {
    Reflect.set(Error, "stackTraceLimit", stackTraceLimit)
  }
}

/** What parseDocument() of the library does, with the tokens kept, so that the text is parsed only once. */
function parse(text: string, lineCounter: LineCounter): ParsedYaml | undefined {
  const tokens = [...new Parser(lineCounter.addNewLine).parse(text)]
  // `uniqueKeys` compares every pair of keys, which is slow on a hostile manifest: fields() does it.
  const composer = new Composer({
    schema: "core",
    uniqueKeys: false,
    version: "1.2",
  })
  const [document, another] = composer.compose(tokens, true, text.length)
  // With forceDoc there is always a first document, also in an empty file.
  if (!document) return undefined
  const errors = document.errors.filter((error) => !isFalse(error, text))
  if (another) {
    const [start, end] = another.range
    errors.push(new YAMLParseError([start, end], "MULTIPLE_DOCS", ""))
  }
  const directives = tokens
    .filter(({ type }) => type === "directive")
    .map(({ offset }) => offset)
  return { document, errors, directives }
}

/** The library refuses a comment at the start of a line after some values, and YAML does not. */
function isFalse({ message, pos: [start] }: YAMLParseError, text: string) {
  return (
    message.startsWith("Comments must be separated") && text[start - 1] === "\n"
  )
}

/** The document, or undefined when it is nested too deeply to read. */
export function parseYaml(
  text: string,
  lineCounter: LineCounter,
): ParsedYaml | undefined {
  try {
    return withoutStackTraces(() => parse(text, lineCounter))
  } catch (error) {
    // The library limits the depth only after its parser, which is recursive.
    if (error instanceof RangeError) return undefined
    throw error
  }
}
