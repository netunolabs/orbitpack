import { Gunzip, gzipSync } from "fflate"
import { invalid, type Result } from "./problem.ts"

export const HEADER_BYTES = 10
export const TRAILER_BYTES = 8
export const TOO_LARGE_INSIDE = "is larger than 10 MiB when decompressed"

const OS_BYTE = 9
const UNKNOWN_OS = 255
const CHUNK_BYTES = 1024
const MAX_HEAD_RATIO = 4

/**
 * fflate, because the zlib in Node compresses differently on each CPU.
 * Above level 6, a large text with only two letters stops the process for too long.
 */
export function gzip(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const compressed = gzipSync(bytes, { level: 6, mtime: 0 })
  compressed[OS_BYTE] = UNKNOWN_OS
  return compressed
}

/** What is wrong with the header of a file that should have one plain gzip member. */
export function refusedHeader(file: Uint8Array): Result<never> | undefined {
  if (file[0] !== 0x1f || file[1] !== 0x8b || file[2] !== 8) {
    return invalid({
      code: "not-a-pack",
      message:
        "is not a .pack file: give a .pack file, or the folder that has pack.yaml",
    })
  }
  if (file[3]) {
    return invalid({
      code: "bad-gzip",
      message: "has optional fields in the gzip header",
    })
  }
  return undefined
}

/** The first decompressed bytes of any gzip file, or fewer when it ends or breaks before that. */
export function gunzipStart(file: Uint8Array, length: number): Uint8Array {
  // fflate reads the header again at each chunk, so a file name that never ends would take minutes.
  const head = file.subarray(0, MAX_HEAD_RATIO * length)
  const start = new Uint8Array(length)
  let filled = 0
  const stream = new Gunzip((chunk) => {
    const part = chunk.subarray(0, length - filled)
    start.set(part, filled)
    filled += part.byteLength
  })
  try {
    for (
      let at = 0;
      at < head.byteLength && filled < length;
      at += CHUNK_BYTES
    ) {
      stream.push(head.subarray(at, at + CHUNK_BYTES))
    }
  } catch {
    return start.subarray(0, filled)
  }
  return start.subarray(0, filled)
}
