import { readFileSync } from "node:fs"
import { builtinModules } from "node:module"
import { dirname, join, relative } from "node:path"
import { describe, expect, it } from "vitest"
import * as core from "../../src/core.ts"
import * as orbitpack from "../../src/index.ts"

const SRC = join(import.meta.dirname, "../../src")
const IMPORT = /^(?:import|export)\b[^;]*?\sfrom\s+"([^"]+)"/gms

/** Every module that a file reaches, following the relative imports, by path in src/ or by package name. */
function reached(start: string): Set<string> {
  const seen = new Set<string>()
  const queue = [start]
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    const path = relative(SRC, file)
    if (seen.has(path)) continue
    seen.add(path)
    for (const [, specifier = ""] of readFileSync(file, "utf8").matchAll(
      IMPORT,
    )) {
      if (specifier.startsWith(".")) queue.push(join(dirname(file), specifier))
      else seen.add(specifier)
    }
  }
  return seen
}

describe("orbitpack/core", () => {
  const modules = [...reached(join(SRC, "core.ts"))]

  it("reaches no module of Node, and no package but fflate and yaml", () => {
    const outside = modules.filter((name) => !name.endsWith(".ts"))
    expect(outside.sort()).toEqual(["fflate", "yaml"])
    const node = new Set(builtinModules)
    expect(
      modules.filter((name) => name.startsWith("node:") || node.has(name)),
    ).toEqual([])
  })

  it("stays out of the code that reads the disk", () => {
    expect(modules.filter((name) => /^(?:disk|cli)\//.test(name))).toEqual([])
    expect(modules).not.toContain("format/gunzip.ts")
  })

  it("finds the imports that it looks for", () => {
    const index = reached(join(SRC, "index.ts"))
    expect(index).toContain("node:zlib")
    expect(index).toContain("node:fs/promises")
  })

  it("exports what the full package also has", () => {
    expect(Object.keys(core).sort()).toEqual([
      "encodePack",
      "readAgent",
      "readPack",
      "readPackFile",
    ])
    expect(orbitpack).toMatchObject(core)
  })
})
