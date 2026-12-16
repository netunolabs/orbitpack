import type { Files } from "../../src/format/tar.ts"

/** The files as text with one character for each byte, because toEqual() tells a Buffer from a Uint8Array. */
export function contents(files: Files): Record<string, string> {
  const entries = [...files].map(([path, content]): [string, string] => [
    path,
    Buffer.from(content).toString("latin1"),
  ])
  return Object.fromEntries(entries)
}
