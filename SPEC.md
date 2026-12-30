# The pack format, versions 1 to 3

A **pack** is a versioned set of AI building blocks in one file, such as `marketing.pack`. The building blocks are agents, and a pack has one or more of them. In format 1 an agent is its prompt. In format 2 it can also ask for a model, for capabilities and for limits, in `pack.yaml`. In format 3 each agent has its own folder with an `agent.yaml`, which names its job and holds what it asks for. Workflows, apps and environments will join in later versions of the format.

This document has the rules of the three versions. A rule that does not name a version holds for all of them, and [Versions of the format](#versions-of-the-format) says what changed.

A pack carries definitions only. Conversations, run history, generated files and credentials stay out of it. An agent in a pack is a job, such as "Copywriter": the person or the tool that installs the pack gives it a name, a face and access. How a tool installs or runs a pack is outside this document.

The words MUST, MUST NOT, SHOULD and MAY follow [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## Two forms

A pack exists as a **folder**, which people edit, and as a **`.pack` file**, which people share. Both hold the same files, byte for byte, at the same paths.

```
marketing/
├── pack.yaml
└── agents/
    ├── ads/
    │   └── prompt.md
    └── social-media/
        └── prompt.md
```

In formats 1 and 2, a pack contains `pack.yaml`, one `agents/<slug>/prompt.md` for each agent, and nothing else. In format 3, each agent folder also has an `agent.yaml`:

```
translator/
├── pack.yaml
└── agents/
    └── translator/
        ├── agent.yaml
        └── prompt.md
```

Any other file or folder makes the pack invalid, unless [the folder form](#the-folder-form) ignores it.

Paths are compared byte for byte, on every operating system: `Pack.yaml` is not `pack.yaml`.

## The manifest: `pack.yaml`

```yaml
format: 1
name: marketing
version: 1.0.0
description: Agents for content and paid media.
agents:
  - ads
  - social-media
```

| Field | Required | Rule |
| --- | --- | --- |
| `format` | yes | The version of this format, not of the pack: the digit `1`, `2` or `3`, without quotes |
| `name` | yes | The slug of the pack |
| `version` | yes | The version of the pack: a full [SemVer 2.0.0](https://semver.org) version, up to 256 characters |
| `description` | no | One line of text, 1 to 280 characters |
| `agents` | yes | The list of the agents, at least one, with no repeated slug. The order means nothing |

- A **slug** has 1 to 64 characters: lowercase ASCII letters, digits, and single hyphens between them. The whole value matches `[a-z0-9]+(-[a-z0-9]+)*`. Names that Windows reserves are not slugs: `con`, `prn`, `aux`, `nul`, `com0` to `com9` and `lpt0` to `lpt9`.
- In formats 1 and 3, each item of `agents` is a slug. In format 2, it is a slug or [an agent with fields](#an-agent-with-fields-format-2).
- The slugs in `agents` and the folders in `agents/` MUST match, in both directions.
- An unknown field, at any level, makes the pack invalid.
- The `version` matches the [regular expression that SemVer suggests](https://semver.org/#is-there-a-suggested-regular-expression-regex-to-check-a-semver-string), in full. There is no `v` in front.
- After YAML escapes are read, the `description` has no control characters (so no line break), no U+2028 or U+2029, no surrogates, and no characters that reorder text (U+202A to U+202E, U+2066 to U+2069). In format 3, it also has at least one [visible character](#visible-text-format-3).

A pack is identified by `name` and `version`, compared character by character. The name of the folder or of the `.pack` file means nothing.

A pack with a single agent is as valid as one with many:

```yaml
format: 3
name: translator
version: 1.0.0
agents:
  - translator
```

### An agent with fields (format 2)

In format 2, an item of `agents` is the slug alone, as in format 1, or a mapping with the slug and what the agent asks for. One list can have both:

```yaml
format: 2
name: reports
version: 1.0.0
agents:
  - outline
  - slug: charts
    model: example/large-1
    capabilities:
      files: write
      shell: true
    limits:
      maxSteps: 40
      commandDeadlineMs: 60000
```

| Field | Required | Rule |
| --- | --- | --- |
| `slug` | yes | The slug of the agent |
| `model` | no | The id of the model that the agent asks for: 1 to 200 characters that match `[A-Za-z0-9@~][A-Za-z0-9._:/@~-]*`. An id that starts with `@` needs quotes, as in any YAML. The format does not say which ids exist |
| `capabilities` | no | A mapping with what the agent asks to do besides talking |
| `limits` | no | A mapping with when to stop the agent |

Every field of `capabilities` and `limits` is optional, and so an empty mapping, `{}`, is valid:

| Field | Value | What it asks for |
| --- | --- | --- |
| `capabilities.files` | `read` or `write` | `read`: to read, list and search files. `write`: also to create, change and delete them. They are the files that the host gives the agent to work on, not the ones of the pack |
| `capabilities.shell` | A boolean | `true`: to run commands, and so also to do everything that `files: write` does. `false` is the same as no field |
| `limits.maxSteps` | An integer from 1 to 10000 | To stop after this many steps in one turn. A turn is all the work that answers one message, and a step is one response of the model, with the tools that it calls |
| `limits.commandDeadlineMs` | An integer from 1 to 86400000, which is 24 hours | To stop a command of the shell that runs for longer than this many milliseconds |

- An agent with no capability only talks: it asks for no files and no shell.
- `files: read` together with `shell: true` is invalid, because a shell writes files anyway.

These fields are **requests, not permissions**. The host, which is the tool that runs the agent, decides what the agent gets. It MAY refuse the pack, use another model, give fewer capabilities or set lower limits. Where a pack asks for no model or no limit, the host chooses.

### The YAML of the manifest

The manifest is one [YAML 1.2](https://yaml.org/spec/1.2.2/) document, read with the core schema, up to 64 KiB. YAML readers disagree on some of YAML, so the manifest MUST NOT have:

- tabs, not even in a comment;
- directives, duplicate keys, anchors, aliases or tags;
- a field name in more than one line, or without its colon beside it;
- a field name without quotes and with a brace or a bracket right after its colon, such as `{ limits:{ maxSteps: 1 } }`;
- surrogate escapes, such as `\uD83D`, not even as a pair that makes one character;
- a block of text with an indentation number, such as `|2`;
- the characters U+2028, U+2029, U+FEFF, U+FFFE and U+FFFF, unless they are written as escapes;
- in format 2 and later, a string with a colon or a question mark and without quotes between braces or brackets, such as `{ model: a:b }`;
- in format 2 and later, a backslash before a slash in a string in double quotes, such as `"a\/b"`.

Each value has one type, and nothing is converted:

| Type | Fields | How it is written |
| --- | --- | --- |
| Integer | `format`, in format 2 `maxSteps` and `commandDeadlineMs`, and in format 3 `steps`, `turn_ms` and `command_ms` | Plain decimal digits that match `[1-9][0-9]*`. Quotes, a sign, a zero in front, a dot, an exponent, an underscore or another base are invalid |
| Boolean | In formats 2 and 3, `shell` | Plain `true` or `false`, in lowercase. Quotes and any other word, such as `True`, `yes` or `on`, are invalid |
| String | Every other value | Plain, in quotes or in a block of text. A plain `1.0`, `123` or `true`, or an empty value, is not a string. Write `version: 1.0.0`, and quote a slug such as `"123"` |

YAML 1.1, YAML 1.2 and JSON read these integers and booleans as the same values. For strings that is not so: many tools still read YAML 1.1, where more plain values are not strings. These values MUST be in quotes, or in a block of text. Case does not matter in the patterns, and they match the whole value:

| Plain value | Pattern |
| --- | --- |
| Words, such as `no` | `y`, `n`, `yes`, `no`, `on`, `off`, `=`, `<<` |
| Dates, such as `2024-01-15` | `[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}`, alone or with a time: `(T\| +)[0-9]{1,2}:[0-9]{2}:[0-9]{2}(\.[0-9]*)? *(Z\|[-+][0-9]{1,2}(:?[0-9]{2})?)?` |
| Numbers in another base, such as `0b1` | `[-+]?(0b[01_]+\|0o[0-7_]+\|0x[0-9a-f_]+)` |
| Numbers with colons, such as `12:30` | `[-+]?[0-9][0-9_]*(:[0-5]?[0-9])+(\.[0-9_]*)?` |
| Numbers with underscores, such as `1_000` | `[-+]?([0-9][0-9_]*(\.[0-9_]*)?\|\.[0-9][0-9_]*)(e[-+]?[0-9]+)?` |

## The agent

The slug, which is the name of its folder in `agents/`, identifies the agent inside the pack.

### `prompt.md`

The whole file is the prompt, up to 256 KiB, with at least one character other than space, tab, line feed and carriage return. In format 3, it has at least one [visible character](#visible-text-format-3). There is no front matter: text between `---` lines at the top is part of the prompt.

### `agent.yaml` (format 3)

In format 3, every agent folder has exactly two files: `agent.yaml` and `prompt.md`. `agent.yaml` names the job of the agent, for people, and says what the agent asks for. Only `name` is required:

```yaml
name: Copywriter
default_model: example/large-1

capabilities:
  # It saves drafts in a folder, so it needs to write.
  files: write

limits:
  steps: 40
  turn_ms: 600000
  command_ms: 60000
```

| Field | Required | Rule |
| --- | --- | --- |
| `name` | yes | The name of the job, for people: one line of text, 1 to 80 characters, with the same rules as the `description` of the manifest, and [only with characters that show](#visible-text-format-3) |
| `default_model` | no | The id of the model that the agent uses when the host picks no other one for a turn. The same rules as `model` in format 2 |
| `capabilities` | no | A mapping with what the agent asks to do besides talking |
| `limits` | no | A mapping with when to stop the agent |

Every field of `capabilities` and `limits` is optional, and so an empty mapping, `{}`, is valid:

| Field | Value | What it asks for |
| --- | --- | --- |
| `capabilities.files` | `read` or `write` | As in format 2 |
| `capabilities.shell` | A boolean | As in format 2. `files: read` together with `shell: true` is invalid |
| `limits.steps` | An integer from 1 to 10000 | To stop after this many steps in one turn, as `maxSteps` in format 2 |
| `limits.turn_ms` | An integer from 1 to 86400000, which is 24 hours | To stop a turn that runs for longer than this many milliseconds |
| `limits.command_ms` | An integer from 1 to 86400000 | To stop a command of the shell that runs for longer than this many milliseconds, as `commandDeadlineMs` in format 2 |

- Field names are in `snake_case`, and a deadline is in milliseconds, with `_ms` at the end of its name.
- An unknown field, at any level, makes the pack invalid. So the name of a person, an address, a picture, an access or the engine that runs the agent has no place in `agent.yaml`.
- The fields are **requests, not permissions**, as in format 2.
- `agent.yaml` follows the rules of [the YAML of the manifest](#the-yaml-of-the-manifest) for format 3, with a limit of 16 KiB instead of 64 KiB.
- All the `agent.yaml` files of a pack together have at most 128 KiB. YAML is slow to read, and this limit is what keeps a small `.pack` file from taking a reader many seconds.

In formats 1 and 2, an `agent.yaml` makes the pack invalid, as any other file does.

### One agent outside its pack

A tool MAY read the folder of one agent, such as `marketing/agents/ads`, without its pack. The slug is then the name of the folder, and the folder follows the rules of an agent folder in a pack of the format that the tool chooses. A folder of format 3 has everything that the agent asks for. In formats 1 and 2, the folder only has the prompt: what an agent of format 2 asks for is in `pack.yaml`.

## Text

`pack.yaml`, `agent.yaml` and `prompt.md` are valid UTF-8, without a byte order mark. The only control characters (U+0000 to U+001F and U+007F to U+009F) they contain are tab, line feed and carriage return. A tool MUST NOT change the bytes: it does not convert line endings or normalize Unicode. A character is a Unicode code point.

### Visible text (format 3)

A person reads the name of an agent to choose it, so in format 3 the text that a person sees cannot be blank, and a name cannot hide a character. Formats 1 and 2 do not have these rules.

The lists are of code points, and not of Unicode properties, so that they do not change with the version of Unicode:

- **White space**: U+0009 to U+000D, U+0020, U+0085, U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F and U+3000.
- **Hidden characters**: U+00AD, U+034F, U+061C, U+115F, U+1160, U+17B4, U+17B5, U+180B to U+180F, U+200B to U+200F, U+202A to U+202E, U+2060 to U+206F, U+2800, U+3164, U+FE00 to U+FE0F, U+FEFF, U+FFA0, U+FFF0 to U+FFFC, U+13430 to U+13442, U+16FE4, U+1BCA0 to U+1BCA3, U+1D159, U+1D173 to U+1D17A, U+E0000 to U+E0FFF, and the 66 noncharacters: U+FDD0 to U+FDEF and the last two code points of each plane, such as U+FFFE and U+FFFF.
- **Visible characters**: all the others.

The `name` of an agent, the `description` of the pack and each `prompt.md` MUST have at least one visible character.

The `name` of an agent also MUST NOT start or end with white space, and MUST NOT have a hidden character, except in these places, where a script or an emoji needs it:

| Hidden character | Where a name can have it |
| --- | --- |
| U+200C and U+200D | Directly after a character from U+0600 to U+0DFF or from U+1780 to U+18AF, as Persian, Hindi and Bengali write them |
| U+200D | Between two symbols, as in U+1F469 U+200D U+1F680, an astronaut. The first symbol can have a U+FE0F after it |
| U+FE0E and U+FE0F | Directly after a symbol, as in U+2764 U+FE0F, a red heart |
| U+FE0F | Between a digit from `0` to `9`, `#` or `*` and U+20E3, as in U+0031 U+FE0F U+20E3, a key with the number 1 |
| U+FE00 to U+FE02 and U+E0100 to U+E01EF | Directly after a Han character: one from U+3400 to U+4DBF, U+4E00 to U+9FFF, U+F900 to U+FAFF or U+20000 to U+3FFFD |
| U+200B | Directly after a character from U+0E00 to U+0EFF, U+1000 to U+109F or U+1780 to U+17FF. Thai, Lao, Burmese and Khmer have no spaces between words, and some keyboards write it there |
| U+180B to U+180F | Directly after a character from U+1820 to U+18AA, which are Mongolian letters |

A **symbol** is U+00A9, U+00AE, U+203C, U+2049, U+3030, U+303D, U+3297, U+3299, or a character from U+2100 to U+2BFF or from U+1F000 to U+1FFFD.

*Directly after* is about the text as it is written: of two U+200D in a row, the second one is never valid. The flags of England, Scotland and Wales are the emoji that a name cannot have, because they are written with hidden characters that can also spell a whole sentence.

## The folder form

- An entry whose name starts with a dot, whatever its type, is ignored without being opened. It never reaches the `.pack` file.
- A regular file at the root whose name ends in `.pack` is also ignored, so that a pack can be built inside its own folder.
- Any other symbolic link or special file makes the pack invalid.
- A folder whose tar archive would be larger than 10 MiB is invalid.

The path given to a tool MAY go through a link.

## The `.pack` file

A `.pack` file is one tar archive in exactly one gzip member ([RFC 1952](https://www.rfc-editor.org/rfc/rfc1952)), with a flag byte of 0, so with no optional header fields, and nothing after it. It is at most 10 MiB, and so is the tar archive inside it.

The tar archive has exactly one valid encoding for a given set of files, and a reader MUST refuse any other. To check it, rebuild the archive from its paths and contents, and compare the bytes.

- `pack.yaml` is the first entry. The other paths follow in ascending byte order.
- Each entry is a 512-byte `ustar` header, the content, and zeros up to the next multiple of 512.
- Two blocks of 512 zeros end the archive, and nothing follows them.

| Header field | Value |
| --- | --- |
| `name` | The path, then zeros |
| `mode` | `0000644` and a NUL |
| `uid`, `gid`, `devmajor`, `devminor` | `0000000` and a NUL |
| `size` | The size in 11 octal digits, and a NUL |
| `mtime` | `00000000000` and a NUL |
| `chksum` | The sum of the header bytes, with this field as spaces: 6 octal digits, a NUL and a space |
| `typeflag` | `0` |
| `magic`, `version` | `ustar` and a NUL, then `00` |
| Everything else | Zeros |

So there are no entries for folders, no links and no extended headers. Nothing is ignored inside a `.pack` file: a hidden file makes the pack invalid.

A reader MUST check the whole file before it uses any part of it other than `format`, and MUST stop decompressing at the size limit. It MAY stop at the first thing that breaks a rule, because that is enough to refuse the pack.

A writer SHOULD set the time in the gzip header to `0` and the operating system to `255`, and SHOULD write the same bytes for the same files on any machine. Two writers may still compress differently. Two packs hold the same files exactly when their tar archives are equal.

## Versions of the format

`format` goes up whenever the format changes, including when it gains a field or a folder.

| Version | What changed |
| --- | --- |
| 1 | The first one |
| 2 | An agent can have [fields](#an-agent-with-fields-format-2): `model`, `capabilities` and `limits`. A string with a colon or a question mark needs quotes between braces or brackets, and a slash is written without a backslash before it. Everything else is as in format 1 |
| 3 | The fields of an agent move to [`agents/<slug>/agent.yaml`](#agentyaml-format-3), which every agent has, and the list in `pack.yaml` has only slugs again. An agent has a `name`, `model` is now `default_model`, and the limits are `steps`, `turn_ms`, which is new, and `command_ms`. All the `agent.yaml` together have at most 128 KiB. The text that a person sees cannot be [blank](#visible-text-format-3). The YAML rules are those of format 2 |

Every version keeps this: `pack.yaml` follows the rules in [Text](#text) and is a YAML mapping of at most 64 KiB, with `format` as an integer in decimal digits. In a `.pack` file it is the first entry of a tar archive compressed with gzip. A reader looks at `format` before any other rule. When it does not know that version, it MUST refuse the pack and give that as the only reason.

A pack is checked against the rules of the `format` it declares, even by a reader that knows newer ones: a field of format 2 makes a pack of format 1 invalid, and an `agent.yaml` makes a pack of format 2 invalid. A reader that knows format N SHOULD also read the older ones.

## What valid does not mean

A valid pack is well formed, not safe. A prompt and a description say whatever their author wrote, and can contain characters that editors do not show. An agent of format 2 or 3 can ask for a shell, which runs any command, so a person should see what a pack asks for before it runs. Nothing in a pack proves who made it, and two different packs can carry the same `name` and `version`.
