# orbitpack

[![ci](https://github.com/netunolabs/orbitpack/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/netunolabs/orbitpack/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/orbitpack)](https://www.npmjs.com/package/orbitpack)

A **pack** is a versioned set of one or more AI agents in one file, such as `marketing.pack`. You edit it as a folder of plain text and share it as a file, and the same folder gives the same file on any machine.

orbitpack is the open format, with a validator, a CLI and a library. It is not tied to any AI tool: each one decides how to install and run the agents. An agent is its prompt and, since format 2, [what it asks for](#what-an-agent-asks-for): a model, files, a shell, limits. In format 3, each agent also has [its own `agent.yaml`](#format-3-one-file-for-each-agent), with its name. Workflows, apps and environments will come in later formats.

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

## What an agent asks for

In format 2, an agent in the list can have fields. All of them but `slug` are optional, and an agent that needs none is still only its slug:

```yaml
format: 2
name: reports
version: 1.0.0
description: Agents that plan a report, make its charts from a spreadsheet, and check the numbers.
agents:
  - outline # It only talks: it asks for no model, no files and no shell.
  - slug: charts
    model: example/large-1
    capabilities:
      files: write
      shell: true
    limits:
      maxSteps: 40
      commandDeadlineMs: 60000
  - slug: fact-check
    capabilities:
      files: read
```

| Field | What it asks for |
| --- | --- |
| `model` | The id of a model. Which ids exist depends on the tool that runs the agent |
| `capabilities.files` | `read` to read, list and search files, or `write` to also create, change and delete them |
| `capabilities.shell` | `true` to run commands. A shell also writes files, so it does not go with `files: read` |
| `limits.maxSteps` | To stop after this many responses of the model in one turn |
| `limits.commandDeadlineMs` | To stop a command that runs for longer than this, in milliseconds |

These are requests, not permissions: the tool that runs the agent can refuse them, or give less. `orbitpack` shows them, so that you know before you run a pack:

```console
$ orbitpack validate reports
✓ reports 1.0.0, 3 agents
  charts  model: example/large-1, files: write, shell: true, maxSteps: 40, commandDeadlineMs: 60000
  fact-check  files: read
```

The folder is in [`examples/valid/reports`](examples/valid/reports). To move a pack to format 2, change the digit: a list of slugs is valid in both. A pack that asks for nothing can stay in format 1.

## Format 3: one file for each agent

In format 3, everything about an agent is in its folder, so the folder can go from one pack to another. `pack.yaml` lists only the slugs, and each agent folder has an `agent.yaml` beside its `prompt.md`:

```
translator/
├── pack.yaml
└── agents/
    └── translator/
        ├── agent.yaml
        └── prompt.md
```

`pack.yaml`:

```yaml
format: 3
name: translator
version: 0.1.0
agents:
  - translator
```

`agents/translator/agent.yaml`:

```yaml
name: Translator
```

A pack can have a single agent, as this one. Only `name` is required: the name of the job, for people to read. An agent that asks for more says so in the same file:

```yaml
name: Researcher
default_model: "@example/small-2"
capabilities:
  files: write
  shell: true
limits:
  steps: 60
  turn_ms: 1800000
  command_ms: 120000
```

| Field | What it is |
| --- | --- |
| `name` | Required. The name of the job, such as `Copywriter`: one line, up to 80 characters, with [no character that does not show](SPEC.md#visible-text-format-3) |
| `default_model` | The id of the model to use when the tool that runs the agent has no other choice |
| `capabilities.files` | `read` or `write`, as in format 2 |
| `capabilities.shell` | `true` to run commands, as in format 2. It does not go with `files: read` |
| `limits.steps` | To stop after this many responses of the model in one turn, up to 10,000 |
| `limits.turn_ms` | To stop a turn that runs for longer than this, in milliseconds |
| `limits.command_ms` | To stop a command that runs for longer than this, in milliseconds |

`agent.yaml` follows the YAML rules of `pack.yaml`, and a field that is not in the table is an error. The folder with three agents is in [`examples/valid/newsroom`](examples/valid/newsroom), and the one above in [`examples/valid/translator`](examples/valid/translator).

To move a pack from format 2 to format 3, write each agent's fields in its `agent.yaml`, with a `name`, and leave only its slug in the list. `model` becomes `default_model`, `maxSteps` becomes `steps`, and `commandDeadlineMs` becomes `command_ms`.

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
| `orbitpack validate <agent folder> [--format n]` | Checks the folder of one agent, such as `newsroom/agents/researcher`, without its pack. A folder with a `prompt.md` or an `agent.yaml` and no `pack.yaml` is an agent folder. It follows format 3, or the format you choose |
| `orbitpack build [folder] [-o file]` | Checks a folder and writes `<name>.pack` in the current folder, or the file you choose. It replaces a file that is already there, and writes nothing when the pack is invalid |
| `orbitpack build [folder] --agent <slug> [--name <name>] [--version <version>]` | Writes a pack with only that agent, in the format of the source. Its name is `<pack>-<slug>` and its version is the one of the source, unless you choose others. The description stays out |

To give one agent of a pack on its own:

```console
$ orbitpack build newsroom --agent researcher
✓ newsroom-researcher 1.0.0, 1 agent
  researcher  default_model: @example/small-2, files: write, shell: true, steps: 60, turn_ms: 1800000, command_ms: 120000
  newsroom-researcher.pack  0.6 KiB  sha256:231333ddafa26a2fb9809e9483a903773f8f4140ba76b884f5da9ffed3535447
```

Both report every problem at once, with the file and the line. They show the first 50, and stop looking after 1,000. This is the same folder with a few mistakes:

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
| 2 | The command could not run: a wrong option, a path that does not exist, an agent that the pack does not have |

## In CI

A GitHub Actions workflow that checks a pack in every pull request. Set the version, because the CLI can still change. The one below reads only format 1: for a pack of format 2, use 0.3.0 or later, and for format 3, 0.4.0 or later:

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
  for (const { slug, name, prompt, defaultModel, capabilities, limits } of agents) {
    console.log(slug, name, prompt.length, defaultModel, capabilities?.shell, limits?.steps)
  }

  const file = encodePack(files)
  if (file.ok) console.log(file.value.byteLength)
} else {
  for (const { code, path, line, message } of pack.problems) {
    console.error(code, path, line, message)
  }
}
```

| Function | What it does |
| --- | --- |
| `openPack(path: string): Promise<Result<Pack>>` | Reads and validates a folder or a `.pack` file. Rejects when the path does not exist or cannot be read |
| `openAgent(path: string, options?: { format?: 1 \| 2 \| 3 }): Promise<Result<Agent>>` | Reads and validates the folder of one agent, such as `newsroom/agents/researcher`, without its pack. It follows format 3 unless you choose another. The slug is the name of the folder. The paths of the problems start inside it. Rejects when the path does not exist or cannot be read |
| `decodePack(file: Uint8Array): Result<Pack>` | Reads and validates the bytes of a `.pack` file |
| `encodePack(files: Files): Result<Uint8Array<ArrayBuffer>>` | Validates the files, a `ReadonlyMap` from path to bytes, and returns the bytes of the `.pack` file |

An app that runs one agent can read only its folder:

```ts
import { openAgent } from "orbitpack"

const agent = await openAgent("newsroom/agents/researcher")
if (agent.ok) console.log(agent.value.name, agent.value.defaultModel, agent.value.limits?.turnMs)
```

Every format gives the same `Agent` type, in camelCase: `slug`, `prompt`, and the optional `name`, `defaultModel`, `capabilities` (`files`, `shell`) and `limits` (`steps`, `turnMs`, `commandMs`). `model` of format 2 is `defaultModel`, `maxSteps` is `steps`, and `commandDeadlineMs` is `commandMs`. An agent of format 1 or 2 has no name. In formats 1 and 2, the folder of an agent does not say what the agent asks for, because that is in `pack.yaml`: read the pack with `openPack` and take the agent from `agents`. A field that the files do not have is not in the agent either: orbitpack fills in no default.

`orbitpack/core` has what needs no disk and no Node, for a browser or a worker. It reads the files of an agent or of a pack from a `Map` or an object, from path to bytes, and it reads and writes `.pack` files:

```ts
import { readAgent, readPackFile } from "orbitpack/core"

const encoder = new TextEncoder()
const agent = readAgent("translator", {
  "agent.yaml": encoder.encode("name: Translator\n"),
  "prompt.md": encoder.encode("You translate text between English and Spanish.\n"),
})
if (agent.ok) console.log(agent.value.name)

const response = await fetch("https://example.com/marketing.pack")
const pack = await readPackFile(await response.bytes())
if (pack.ok) console.log(pack.value.agents.map(({ slug }) => slug))
```

| Function of `orbitpack/core` | What it does |
| --- | --- |
| `readPack(files: FileMap): Result<Pack>` | Validates the files of a pack, with `pack.yaml` and `agents/` at the root |
| `readAgent(slug: string, files: FileMap, options?: { format?: 1 \| 2 \| 3 }): Result<Agent>` | Validates the files of one agent folder, such as `prompt.md`, in format 3 unless you choose another |
| `readPackFile(file: Uint8Array): Promise<Result<Pack>>` | Reads and validates the bytes of a `.pack` file. It accepts the same files as `decodePack` |
| `encodePack(files: Files): Result<Uint8Array<ArrayBuffer>>` | The same as in `orbitpack` |

A `Result` is `{ ok: true, value }` or `{ ok: false, problems }`. The `message` of a problem is safe to print. The `path` comes from the pack as it is, so escape it before you print it. The `code` says what kind of problem it is, and does not change between versions: see [Problem codes](#problem-codes).

A result has at most 1,000 problems of the pack. When there are more, one with the code `too-many-problems` comes after them, and orbitpack stops looking: fix the ones in the list, and check it again.

## Problem codes

Each problem has a `code`, for a program to act on, and a `message`, for a person to read. A message can change in any version; a code is kept.

| Code | What it means |
| --- | --- |
| `bad-capability` | `capabilities.files` is not `read` or `write` |
| `bad-description` | The description is empty or blank, too long or has a line break |
| `bad-file-name` | A file in the folder has a name that is not valid UTF-8 |
| `bad-gzip` | The `.pack` file is not a valid gzip stream |
| `bad-model` | The id of a model is too long or has characters that an id does not have |
| `bad-name` | The `name` of an `agent.yaml` is empty or blank, too long, has a line break, a space at one end or a character that does not show |
| `bad-slug` | The name of the pack or the slug of an agent is not a slug |
| `bad-tar` | The archive inside the `.pack` file is not one that `orbitpack build` writes: an entry that is not a file, a path twice, an archive cut short |
| `bad-version` | The version is not a full SemVer version |
| `byte-order-mark` | A text file starts with a byte order mark |
| `control-character` | A text file has a control character, such as a form feed |
| `duplicate-agent` | The list of agents has the same slug twice |
| `duplicate-field` | A YAML file has the same field twice |
| `empty-prompt` | A `prompt.md` has no text, or in format 3 only characters that do not show |
| `empty-value` | A field has no value |
| `limit-too-high` | A limit is over its maximum |
| `limit-too-low` | A limit is 0 |
| `missing-agent-folder` | An agent in the list has no folder |
| `missing-field` | A required field is missing |
| `missing-file` | A required file is missing: `pack.yaml`, a `prompt.md` or an `agent.yaml` |
| `no-agents` | The list of agents is empty |
| `not-a-pack` | The file is not a `.pack` file |
| `not-utf8` | A text file is not valid UTF-8 |
| `shell-needs-write` | An agent asks for a shell and for files that it only reads |
| `special-file` | The folder has something that is neither a file nor a folder, such as a socket |
| `symbolic-link` | The folder has a symbolic link |
| `too-deep` | A YAML file is nested too deep to read |
| `too-large` | A file, all the `agent.yaml` together or the pack is over its limit of size |
| `too-many-problems` | The pack has more than 1,000 problems, and the others are not in the list. It is always the last one |
| `unknown-field` | A YAML file has a field that its format does not have, such as a capability that does not exist |
| `unknown-file` | A file or folder is not part of the pack format |
| `unlisted-agent` | An agent folder is not in the list of `pack.yaml` |
| `unsupported-format` | The format is a number that this version of orbitpack does not read |
| `wrong-kind` | The path is not the kind of thing that the command takes, such as a file for a folder |
| `wrong-type` | A value has the wrong type, such as a number where text goes |
| `yaml-alias` | A YAML file uses an alias |
| `yaml-anchor` | A YAML file uses an anchor |
| `yaml-directive` | A YAML file has a directive, a line that starts with `%` |
| `yaml-dispute` | A YAML value that YAML readers do not all read the same way, and that needs quotes |
| `yaml-syntax` | A YAML file cannot be read |
| `yaml-tab` | A tab where YAML readers do not agree on what it means |
| `yaml-tag` | A YAML file uses a tag, such as `!!str` |

## Editor support

This comment at the top of `pack.yaml` gives completion and errors in editors that use the [YAML language server](https://github.com/redhat-developer/yaml-language-server), such as VS Code with the YAML extension:

```yaml
# yaml-language-server: $schema=https://unpkg.com/orbitpack/schema/pack-1.schema.json
```

For format 2, the file is `pack-2.schema.json`, and for format 3, `pack-3.schema.json`. For an `agent.yaml` of format 3:

```yaml
# yaml-language-server: $schema=https://unpkg.com/orbitpack/schema/agent-3.schema.json
```

A schema only knows its own file. `orbitpack validate` checks the whole pack.

## Limits

| What | Limit |
| --- | --- |
| The `.pack` file, and the tar archive inside it | 10 MiB each |
| `pack.yaml` | 64 KiB |
| An `agent.yaml` | 16 KiB |
| All the `agent.yaml` of a pack together | 128 KiB |
| A `prompt.md` | 256 KiB |
| A slug: the name of the pack or of an agent | 64 characters |
| The description | 280 characters |
| The name in an `agent.yaml` | 80 characters |
| The id of a model | 200 characters |
| `maxSteps`, `steps` | 10,000 |
| `commandDeadlineMs`, `command_ms`, `turn_ms` | 86,400,000, which is 24 hours |

## What valid does not mean

`orbitpack validate` checks the form of a pack. It does not tell you that the prompts are safe, or who wrote them. Read the prompts of a pack before you run it: they can ask an agent for anything, and can contain characters that your editor does not show. Look at what the agents ask for, too: a shell runs any command.

## Status

orbitpack is in 0.x, so a new minor version can change the CLI and the library.

orbitpack reads formats 1, 2 and 3, and none of them changes. A new rule or a new field goes into a new format number, and orbitpack will keep reading the older ones. A pack that follows [SPEC.md](SPEC.md) today stays valid.

## More

- [SPEC.md](SPEC.md): every rule of the format, enough to write your own reader.
- [examples/](examples/README.md): valid and invalid packs.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to change the code or the format.
- [SECURITY.md](SECURITY.md): how to report a security problem in private.

## License

[MIT](LICENSE)
