import type { Result } from "../../src/format/problem.ts"

/** The problems as a person reads them: `path:line message`. Empty when the result is valid. */
export function reasons(result: Result<unknown>): string[] {
  if (result.ok) return []
  return result.problems.map(({ path, line, message }) =>
    [line === undefined ? path : `${path}:${line}`, message]
      .filter((part) => part !== undefined)
      .join(" "),
  )
}
