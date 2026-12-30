/** The README has a table with the meaning of each code. A code does not change once it is published. */
export const PROBLEM_CODES = [
  "bad-capability",
  "bad-description",
  "bad-file-name",
  "bad-gzip",
  "bad-model",
  "bad-name",
  "bad-slug",
  "bad-tar",
  "bad-version",
  "byte-order-mark",
  "control-character",
  "duplicate-agent",
  "duplicate-field",
  "empty-prompt",
  "empty-value",
  "limit-too-high",
  "limit-too-low",
  "missing-agent-folder",
  "missing-field",
  "missing-file",
  "no-agents",
  "not-a-pack",
  "not-utf8",
  "shell-needs-write",
  "special-file",
  "symbolic-link",
  "too-deep",
  "too-large",
  "too-many-problems",
  "unknown-field",
  "unknown-file",
  "unlisted-agent",
  "unsupported-format",
  "wrong-kind",
  "wrong-type",
  "yaml-alias",
  "yaml-anchor",
  "yaml-directive",
  "yaml-dispute",
  "yaml-syntax",
  "yaml-tab",
  "yaml-tag",
] as const

export type ProblemCode = (typeof PROBLEM_CODES)[number]

/** A reason why a pack or an agent is invalid. Without `path`, it is about the whole of it. */
export type Problem = {
  readonly code: ProblemCode
  readonly path?: string
  readonly line?: number
  readonly message: string
}

/** Nobody reads this many, and a pack of a few KiB can have millions. */
export const MAX_PROBLEMS = 1000

/** Whether there is already one problem over the limit: the rest of the pack does not need to be checked. */
export function isFull({ length }: readonly Problem[]): boolean {
  return length > MAX_PROBLEMS
}

/** What is wrong with a value, before anyone knows where it is. */
export type Wrong = {
  readonly code: ProblemCode
  readonly message: string
}

export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly problems: readonly Problem[] }

export function valid<T>(value: T): Result<T> {
  return { ok: true, value }
}

export function invalid(...problems: readonly Problem[]): Result<never> {
  return { ok: false, problems }
}
