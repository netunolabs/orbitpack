#!/usr/bin/env node
import { readFileSync } from "node:fs"
import { run } from "./run.ts"

const manifest: unknown = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
)
const version =
  typeof manifest === "object" && manifest !== null && "version" in manifest
    ? String(manifest.version)
    : ""

process.exitCode = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  version,
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
})
