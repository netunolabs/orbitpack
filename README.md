# orbitpack

[![ci](https://github.com/netunolabs/orbitpack/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/netunolabs/orbitpack/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/orbitpack)](https://www.npmjs.com/package/orbitpack)

A **pack** is a versioned set of AI agents in one file, such as `marketing.pack`. You edit it as a folder of plain text and share it as a file, and the same folder gives the same file on any machine.

orbitpack is the open format, with a validator, a CLI and a library. It is not tied to any AI tool: each one decides how to install and run the agents. In format 1 an agent is its prompt. Workflows, apps and environments will come in later formats.

## A pack in 30 seconds

A folder with a manifest and one prompt for each agent:

```
marketing/
├── pack.yaml
└── agents/
    ├── ads/
    │   └── prompt.md
    ├── email-newsletter/
    │   └── prompt.md
    ├── seo/
    │   └── prompt.md
    └── social-media/
        └── prompt.md
```

`pack.yaml`:

```yaml
format: 1
name: marketing
version: 1.0.0
description: Agents that draft ads, social posts, search pages and newsletters for a person to review.
agents:
  - ads
  - email-newsletter
  - seo
  - social-media
```

Nothing else goes in the folder. Files and folders whose name starts with a dot are ignored, and stay out of the `.pack` file.

Build the file:

```console
$ orbitpack build marketing
✓ marketing 1.0.0, 4 agents
  marketing.pack  3.5 KiB  sha256:d87f4c2d1931c1527ee2dd53f0dac3f8cfca160eb5a9f4847a84e6c0a653d79a
```

The folder is in [`examples/valid/marketing`](examples/valid/marketing). A `.pack` file is a `.tar.gz`, so `tar -xzf marketing.pack` takes the files out. Only `orbitpack build` makes a valid one: an archive made with `tar` is refused.

orbitpack never changes a byte of your files. If the folder is in Git, add `* text=auto eol=lf` to `.gitattributes`. Without it, Git on Windows can change the line endings, and the same commit gives another file.

## Install

With npm, on Node 22.12 or newer:

```sh
npm install -g orbitpack
```

Without installing:

```sh
npx orbitpack validate marketing
```

With Homebrew, on macOS and Linux:

```sh
brew install netunolabs/tap/orbitpack
```

## Commands

| Command | What it does |
| --- | --- |
| `orbitpack validate <path>` | Checks a folder or a `.pack` file |
| `orbitpack build [folder] [-o file]` | Checks a folder and writes `<name>.pack` in the current folder, or the file you choose. It replaces a file that is already there, and writes nothing when the pack is invalid |

Both report every problem at once, with the file and the line. This is the same folder with a few mistakes:

```console
$ orbitpack validate marketing
✗ marketing: 4 problems

  pack.yaml:3  version must be text, and YAML reads 1.0 as a number: write 1.0.0
  pack.yaml:8  agent "search" is in the list, but there is no agents/search
  agents/seo  agent "seo" is not in the agents list of pack.yaml
  notes.txt  is not part of the pack format
```

[`examples/invalid`](examples/README.md#invalid-packs) has a folder for each common mistake, with the message it gives.

| Exit code | Meaning |
| --- | --- |
| 0 | The pack is valid |
| 1 | The pack is invalid |
| 2 | The command could not run: a wrong option, a path that does not exist |

## In CI

A GitHub Actions workflow that checks a pack in every pull request. Set the version, because the CLI can still change:

```yaml
name: packs
on: pull_request
permissions:
  contents: read
jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 26
      - run: npx --yes orbitpack@0.1.0 validate marketing
```

## Library

`npm install orbitpack` also gives you the functions, with types:

```ts
import { encodePack, openPack } from "orbitpack"

const pack = await openPack("marketing")

if (pack.ok) {
  const { manifest, agents, files } = pack.value
  console.log(manifest.name, manifest.version)
  for (const { slug, prompt } of agents) {
    console.log(slug, prompt.length)
  }

  const file = encodePack(files)
  if (file.ok) console.log(file.value.byteLength)
} else {
  for (const { path, line, message } of pack.problems) {
    console.error(path, line, message)
  }
}
```

| Function | What it does |
| --- | --- |
| `openPack(path: string): Promise<Result<Pack>>` | Reads and validates a folder or a `.pack` file. Rejects when the path does not exist or cannot be read |
| `openAgent(path: string): Promise<Result<Agent>>` | Reads and validates the folder of one agent, such as `marketing/agents/ads`, without its pack. The name of the folder is the slug, and the paths of the problems start inside it. Rejects when the path does not exist or cannot be read |
| `decodePack(file: Uint8Array): Result<Pack>` | Reads and validates the bytes of a `.pack` file |
| `encodePack(files: Files): Result<Uint8Array<ArrayBuffer>>` | Validates the files, a `ReadonlyMap` from path to bytes, and returns the bytes of the `.pack` file |

An app that runs one agent can read only its folder:

```ts
import { openAgent } from "orbitpack"

const agent = await openAgent("marketing/agents/ads")
if (agent.ok) console.log(agent.value.slug, agent.value.prompt.length)
```

A `Result` is `{ ok: true, value }` or `{ ok: false, problems }`. The `message` of a problem is safe to print. The `path` comes from the pack as it is, so escape it before you print it.

## Editor support

This comment at the top of `pack.yaml` gives completion and errors in editors that use the [YAML language server](https://github.com/redhat-developer/yaml-language-server), such as VS Code with the YAML extension:

```yaml
# yaml-language-server: $schema=https://unpkg.com/orbitpack/schema/pack-1.schema.json
```

The schema only knows the manifest. `orbitpack validate` checks the whole pack.

## Limits

| What | Limit |
| --- | --- |
| The `.pack` file, and the tar archive inside it | 10 MiB each |
| `pack.yaml` | 64 KiB |
| A `prompt.md` | 256 KiB |
| A slug: the name of the pack or of an agent | 64 characters |
| The description | 280 characters |

## What valid does not mean

`orbitpack validate` checks the form of a pack. It does not tell you that the prompts are safe, or who wrote them. Read the prompts of a pack before you run it: they can ask an agent for anything, and can contain characters that your editor does not show.

## Status

orbitpack is in 0.x, so a new minor version can change the CLI and the library.

Format 1 does not change. A new rule or a new field goes into a new format number, and orbitpack will keep reading the older ones. A pack that follows [SPEC.md](SPEC.md) today stays valid.

## More

- [SPEC.md](SPEC.md): every rule of the format, enough to write your own reader.
- [examples/](examples/README.md): valid and invalid packs.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to change the code or the format.
- [SECURITY.md](SECURITY.md): how to report a security problem in private.

## License

[MIT](LICENSE)
