import { crc32, inflateRawSync } from "node:zlib"
import {
  HEADER_BYTES,
  refusedHeader,
  TOO_LARGE_INSIDE,
  TRAILER_BYTES,
} from "./gzip.ts"
import { invalid, type Result, valid } from "./problem.ts"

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
      message: tooLarge ? TOO_LARGE_INSIDE : "has damaged gzip data",
    })
  }
}

/** One gzip member with a plain header and nothing after it: gunzipSync() would accept more. */
export function gunzip(file: Uint8Array, limit: number): Result<Uint8Array> {
  const refused = refusedHeader(file)
  if (refused) return refused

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
