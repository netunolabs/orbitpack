import { crc32 } from "./crc32.ts"
import {
  HEADER_BYTES,
  refusedHeader,
  TOO_LARGE_INSIDE,
  TRAILER_BYTES,
} from "./gzip.ts"
import { invalid, type Result, valid } from "./problem.ts"

// A browser decompresses a whole chunk before it stops, and 1 byte can become 1,000.
const CHUNK_BYTES = 16 * 1024
/** The 2 bytes of an empty deflate block, and another one. */
const ONE_BYTE_TOO_MANY = Uint8Array.of(3, 0, 0)

const DAMAGED = invalid({
  code: "bad-gzip",
  message: "has damaged gzip data, or data after the end of it",
})

function inChunks(
  bytes: Uint8Array,
  chunkBytes: number,
): ReadableStream<Uint8Array> {
  let at = 0
  return new ReadableStream({
    pull(controller) {
      if (at >= bytes.byteLength) {
        controller.close()
        return
      }
      controller.enqueue(bytes.slice(at, at + chunkBytes))
      at += chunkBytes
    },
  })
}

async function inflate(
  deflated: Uint8Array,
  limit: number,
  chunkBytes: number = CHUNK_BYTES,
): Promise<Result<Uint8Array>> {
  const reader = inChunks(deflated, chunkBytes)
    .pipeThrough<Uint8Array>(new DecompressionStream("deflate-raw"))
    .getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel()
        return invalid({ code: "too-large", message: TOO_LARGE_INSIDE })
      }
      chunks.push(value)
    }
  } catch {
    return DAMAGED
  }
  const bytes = new Uint8Array(size)
  let filled = 0
  for (const chunk of chunks) {
    bytes.set(chunk, filled)
    filled += chunk.byteLength
  }
  return valid(bytes)
}

/** Some runtimes ignore what follows the data, in the same chunk or in the next one, and the standard refuses it. */
async function ignoresExtraBytes(): Promise<boolean> {
  const inTheSameChunk = await inflate(ONE_BYTE_TOO_MANY, 0)
  const inTheNextChunk = await inflate(ONE_BYTE_TOO_MANY, 0, 2)
  return inTheSameChunk.ok || inTheNextChunk.ok
}

/** What gunzip() accepts, without Node: one gzip member with a plain header and nothing after it. */
export async function gunzipStream(
  file: Uint8Array,
  limit: number,
): Promise<Result<Uint8Array>> {
  const refused = refusedHeader(file)
  if (refused) return refused
  if (file.byteLength <= HEADER_BYTES + TRAILER_BYTES) return DAMAGED

  const deflated = file.subarray(HEADER_BYTES, -TRAILER_BYTES)
  const inflated = await inflate(deflated, limit)
  if (!inflated.ok) return inflated

  const { value: bytes } = inflated
  const trailer = file.subarray(-TRAILER_BYTES)
  const view = new DataView(trailer.buffer, trailer.byteOffset)
  if (
    view.getUint32(0, true) !== crc32(bytes) ||
    view.getUint32(4, true) !== bytes.byteLength
  ) {
    return DAMAGED
  }
  if (!(await ignoresExtraBytes())) return inflated
  // Without its last byte, only data with an extra one still ends.
  const shorter = await inflate(deflated.subarray(0, -1), limit)
  return shorter.ok ? DAMAGED : inflated
}
