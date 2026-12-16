import { describe, expect, it } from "vitest"
import { writeTar } from "../../src/format/tar.ts"
import { packFiles } from "../support/pack.ts"
import { tarOf } from "../support/tar.ts"

describe("tests/support/tar.ts", () => {
  it("writes the same archive as the source, without sharing code with it", () => {
    const files = packFiles()
    const entries = [...files].map(([path, content]) => ({ path, content }))
    expect(Buffer.from(tarOf(entries))).toEqual(
      Buffer.from(writeTar(files, "pack.yaml")),
    )
  })
})
