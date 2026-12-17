/** A reason why a pack or an agent is invalid. Without `path`, it is about the whole of it. */
export type Problem = {
  readonly path?: string
  readonly line?: number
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
