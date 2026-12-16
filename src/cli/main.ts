#!/usr/bin/env node
import { readFileSync } from "node:fs"
import { failureMessage } from "./messages.ts"
import { EXIT, run } from "./run.ts"

const manifest: unknown = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
)
const version =
  typeof manifest === "object" && manifest !== null && "version" in manifest
    ? String(manifest.version)
    : ""

// Nobody reads the output any more, as in `orbitpack --help | head -1`: the exit code still counts.
for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code !== "EPIPE") throw error
  })
}

// Node exits with 1 when it crashes, and here 1 means an invalid pack.
process.on("uncaughtException", (error) => {
  process.stderr.write(failureMessage(error.message))
  process.exit(EXIT.failed)
})

process.exitCode = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  version,
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
})
