# orbitpack

An open package format for AI tools, with a validator, a library and a CLI. [SPEC.md](SPEC.md) is the format, and the [README](README.md) is what people who use it read.

The repository is public: no secret, internal URL, customer data or name of a private repository in the code, commits, pull requests or issues. Everything is in English, and examples use invented content and `example.com`.

This file has the map and the rules. Add what would make someone act differently tomorrow, in one line, in place of the line that aged. The why goes in the commit and in the pull request. Plans and drafts stay in `notes/`, which git ignores.

## Map

| Path | What it is |
| --- | --- |
| `src/format/` | The bottom layer, and pure: bytes in, a pack or a list of problems out. It imports no other layer, and `zlib` is its only Node module, which `src/core.ts` never reaches |
| `src/disk/` | Reads a folder or a file, and saves the result. It uses `format/` |
| `src/cli/` | The top layer: arguments, messages, exit codes. Nothing imports it. Only `main.ts` touches `process` |
| `src/index.ts`, `src/core.ts` | What the library exports, and the part of it that runs without Node (`orbitpack/core`). Anything new here is public API |
| `schema/` | The JSON schemas of `pack.yaml`, one for each format, and of `agent.yaml`, for editors. Their test compares them with the reader |
| `examples/` | Packs for people to read, which the e2e tests build and compare |
| `tests/` | `unit/` (95% coverage), `e2e/` with the built CLI, and the helpers in `support/` |
| `scripts/quality/`, `scripts/release/`, `packaging/` | The quality gate, the release and the Homebrew formula. See [RELEASING.md](RELEASING.md) |

## Rules

- **A change in the format starts in `SPEC.md`**, and needs an example and a test. A format does not change after it is published: a new rule is a new format number.
- **`examples/valid/checksums.txt` locks the bytes of the valid packs.** When it fails and the example did not change, the code is wrong: do not update the line to make the test pass.
- **Runtime dependencies are few and have exact versions**: `fflate` and `yaml`. A new one needs a strong reason, because each one reads hostile files on someone else's machine.
- **`fflate` writes the gzip.** The `zlib` in Node compresses differently on each CPU, so the same folder would give different files. It only reads.
- **Every byte of a pack is hostile.** Text from a pack goes through `quote()` or `escapeText()` before it is printed, reads have a limit, and links are not followed inside a folder.
- **A problem says what to fix**, with the file and the line, and a pack gets all of them at once, up to 1,000.
- **Exit codes are a contract**: 0 valid, 1 invalid, 2 the command could not run.

## Comments

The default is no comment: names, types and tests say what the code does. A comment exists only when it says what the code cannot say:

- a trap or an invisible boundary;
- the reason for something that looks wrong or redundant;
- a contract with something outside the file.

When it exists: **at most 2 lines and 160 characters**, in the present tense, one idea only. **Never**: a date, history, what was already tried, measurements, an all-caps title, a separator, a header that repeats the path, JSDoc that repeats the signature, commented-out code, a TODO without an issue. When in doubt, delete it or rename something.

## Commands

`just` lists them all. Before you call something done: `just check`, `just quality` and `just comments`. The CI runs the same commands ([the list](CONTRIBUTING.md#what-the-ci-checks)). A hook runs the comment lint on every file that an agent edits.

Node comes from nvm (version in `.nvmrc`). In a shell that is not interactive it may be missing from `PATH`: the `just` commands find it.

## Commits

Conventional Commits. `feat` releases a minor version, `fix`, `perf` and `revert` a patch, and a breaking change (`!`) a minor while orbitpack is in 0.x. The other types release nothing. Only the title of the pull request becomes the commit on `main`.
