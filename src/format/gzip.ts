import { crc32, inflateRawSync } from "node:zlib"
import { Gunzip, gzipSync } from "fflate"
import { invalid, type Result, valid } from "./problem.ts"

const HEADER_BYTES = 10
const TRAILER_BYTES = 8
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

type Inflated = { readonly bytes: Uint8Array; readonly read: number }

function inflate(deflated: Uint8Array, limit: number): Result<Inflated> {
  try {
    // `info` is not in the types of Node: it also returns the engine, which knows where the data ended.
    const { buffer, engine } = inflateRawSync(deflated, {
      info: true,
      maxOutputLength: limit,
    }) as unknown as { buffer: Uint8Array; engine: { bytesWritten: number } }
    return valid({ bytes: buffer, read: engine.bytesWritten })
  } catch (error) {
    const tooLarge =
      error instanceof Error &&
      "code" in error &&
      error.code === "ERR_BUFFER_TOO_LARGE"
    return invalid({
      code: tooLarge ? "too-large" : "bad-gzip",
      message: tooLarge
        ? "is larger than 10 MiB when decompressed"
        : "has damaged gzip data",
    })
  }
}

/** One gzip member with a plain header and nothing after it: gunzipSync() would accept more. */
export function gunzip(file: Uint8Array, limit: number): Result<Uint8Array> {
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
  const inflated = inflate(file.subarray(HEADER_BYTES), limit)
  if (!inflated.ok) return inflated

  const { bytes, read } = inflated.value
  const trailer = file.subarray(HEADER_BYTES + read)
  if (trailer.byteLength < TRAILER_BYTES) {
    return invalid({ code: "bad-gzip", message: "has damaged gzip data" })
  }
  const view = new DataView(trailer.buffer, trailer.byteOffset)
  if (
    view.getUint32(0, true) !== crc32(bytes) ||
    view.getUint32(4, true) !== bytes.byteLength
  ) {
    return invalid({ code: "bad-gzip", message: "has damaged gzip data" })
  }
  if (trailer.byteLength > TRAILER_BYTES) {
    return invalid({
      code: "bad-gzip",
      message: "has data after the end of the gzip data",
    })
  }
  return valid(bytes)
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
