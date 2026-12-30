import { beforeEach, expect, it, vi } from "vitest"
import { decodePack } from "../../src/format/decode-pack.ts"
import { gunzipStart } from "../../src/format/gzip.ts"
import { encodePack } from "../../src/format/pack.ts"
import { readPackFile } from "../../src/format/read-pack-file.ts"
import { accepted } from "../support/accepted.ts"
import { gzipMember } from "../support/gzip-member.ts"
import { bytes, packFiles } from "../support/pack.ts"
import { packOf } from "../support/tar.ts"

vi.mock("../../src/format/gzip.ts", { spy: true })

beforeEach(() => {
  vi.clearAllMocks()
})

const newer = packOf([{ path: "pack.yaml", content: bytes("format: 4\n") }])

// Handmade blocks make the start of a file slow to read, and all of it is read anyway.
it.each([
  ["valid", accepted(encodePack(packFiles()))],
  ["invalid", packOf([{ path: "pack.yaml", content: bytes("format: 1\n") }])],
  ["of a newer format", newer],
])("a pack that is %s is not decompressed twice", async (_, file) => {
  expect((await readPackFile(file)).ok).toBe(decodePack(file).ok)
  expect(gunzipStart).not.toHaveBeenCalled()
})

it("a file that cannot be decompressed is, to find its format", () => {
  const damaged = newer.subarray(0, -1)
  expect(decodePack(damaged)).toEqual(decodePack(newer))
  expect(decodePack(gzipMember(bytes("format: 4\n"))).ok).toBe(false)
  expect(gunzipStart).toHaveBeenCalledTimes(2)
})
