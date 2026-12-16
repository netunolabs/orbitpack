import type { Result } from "../../src/format/problem.ts"
import { reasons } from "./problems.ts"

/** The value of a result that the test expects to be valid. */
export function accepted<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(reasons(result).join("\n"))
  return result.value
}
