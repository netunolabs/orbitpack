# Contributing

Issues and pull requests are welcome, in English. For a security problem, don't open an issue: follow [SECURITY.md](SECURITY.md).

- **A bug:** open an issue with the version, the command, its output, and the smallest pack that shows it.
- **A small fix:** go straight to a pull request.
- **A new command or option, or a change to the format:** open an issue first, so that we agree on the idea before you write code.

## Setup

You need Node 26, pnpm 12 and [just](https://just.systems). The comment check also needs Python 3.

```sh
just install
just run validate examples/valid/marketing
```

`just run` builds the CLI from the source and runs it. `just` alone lists every command. [CLAUDE.md](CLAUDE.md#map) has the map of the folders and the rules of the code.

## Before you open a pull request

```sh
just format     # fixes the formatting
just check      # lint, types, tests and the npm package
just quality    # size, complexity, dead code and layers
just comments   # the comment rule
```

Every change in behavior needs a test. The default is no code comment: [CLAUDE.md](CLAUDE.md#comments) says when one is worth it.

### Title and description

We squash on merge, and only the title of the pull request becomes the commit on `main`. The description stays in the pull request.

Write the title as a [Conventional Commit](https://www.conventionalcommits.org), such as `fix: accept a prompt that starts with ---`. No check does it for you, and the title decides the next version:

| Title | Release |
| --- | --- |
| `feat:` | Minor |
| Any type with `!`, such as `fix!:` | Minor, while orbitpack is in 0.x |
| `fix:`, `perf:`, `revert:` | Patch |
| `docs:`, `refactor:`, `test:`, `chore:`, `ci:` | None |

## Changing the format

[SPEC.md](SPEC.md) is the source of the rules, and the code follows it. Where the two disagree, the code is wrong: send a fix.

The rules of a published format do not change. A new field, a new folder or a different rule goes into the next `format` number. In the issue, show the folder and the manifest that you want to write, and what people do today without it.

After we agree, one pull request has all of this:

1. The rule in `SPEC.md`.
2. The code in `src/format/`, and a new file in `schema/` when the manifest changes.
3. A valid example that uses it and an invalid one that breaks it.
4. Unit tests.

## Adding an example

A **valid** pack goes in `examples/valid/<name>/`, with `name: <name>` in its manifest. Build it and add the line that `shasum` prints to [`examples/valid/checksums.txt`](examples/valid/checksums.txt), in alphabetical order:

```sh
just run build examples/valid/<name>
shasum -a 256 <name>.pack
```

An **invalid** pack goes in `examples/invalid/<name>/`, with one mistake. Save its output beside the folder, and read it: it must tell the person what to fix.

```sh
just build
node dist/cli/main.js validate examples/invalid/<name> 2> examples/invalid/<name>.txt
```

Both also need a row in [`examples/README.md`](examples/README.md). Invent the content, and use `example.com` for addresses. Never put real customer data or secrets in an example.

## What the CI checks

Every check is required, and each one runs the command that you can run:

| Check | Command |
| --- | --- |
| `repo / secrets` | `just secrets-scan` (Docker) |
| `repo / lint` | `just ci-lint` (Docker) |
| `repo / comments` | `just comments` |
| `quality` | `just quality` |
| `check` | `just check` |
| `audit` | `just audit` |
| `test / <system> / node <version>` | `just test-all`, on Linux, macOS and Windows, with Node 22, 24 and 26 |
| `pack` | `just pack 0.0.0` |
| `formula / <system>` | `just test-formula orbitpack-0.0.0.tgz`, on macOS and Linux. It installs or upgrades the Node of your Homebrew |

A maintainer approves the CI run of a pull request from outside. When the checks pass, an AI review may add comments, and it is not required to merge.

By contributing, you agree that your work is released under the [MIT license](LICENSE).
