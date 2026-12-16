import { constants } from "node:fs"
import { open } from "node:fs/promises"

type Options = { readonly limit: number; readonly followLinks: boolean }

/**
 * Reads a regular file up to one byte over the limit, which is how the caller
 * knows that it is too large. Returns undefined when it is not a regular file.
 */
export async function readBytes(
  path: string,
  { limit, followLinks }: Options,
): Promise<Uint8Array | undefined> {
  // Without O_NONBLOCK, opening a FIFO waits forever. Windows has neither flag.
  const flags =
    constants.O_RDONLY |
    (constants.O_NONBLOCK ?? 0) |
    (followLinks ? 0 : (constants.O_NOFOLLOW ?? 0))
  const file = await open(path, flags)
  try {
    const stats = await file.stat()
    if (!stats.isFile()) return undefined
    const buffer = new Uint8Array(Math.min(stats.size, limit) + 1)
    let filled = 0
    while (filled < buffer.byteLength) {
      const { bytesRead } = await file.read(buffer, filled)
      if (bytesRead === 0) break
      filled += bytesRead
    }
    return buffer.subarray(0, filled)
  } finally {
    await file.close()
  }
}
