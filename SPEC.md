# The pack format, version 1

A **pack** is a versioned set of AI building blocks in one file, such as `marketing.pack`. In format 1 the building blocks are agents, and an agent is its prompt. Workflows, apps and environments will join in later versions of the format.

A pack carries definitions only. Conversations, run history, generated files and credentials stay out of it. How a tool installs or runs a pack is outside this document.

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

A pack contains `pack.yaml`, one `agents/<slug>/prompt.md` for each agent, and nothing else. Any other file or folder makes it invalid, unless [the folder form](#the-folder-form) ignores it.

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
| `format` | yes | The version of this format, not of the pack: the digit `1`, without quotes |
| `name` | yes | The slug of the pack |
| `version` | yes | The version of the pack: a full [SemVer 2.0.0](https://semver.org) version, up to 256 characters |
| `description` | no | One line of text, 1 to 280 characters |
| `agents` | yes | The slugs of the agents, at least one, with no repeats. The order means nothing |

- A **slug** has 1 to 64 characters: lowercase ASCII letters, digits, and single hyphens between them. The whole value matches `[a-z0-9]+(-[a-z0-9]+)*`. Names that Windows reserves are not slugs: `con`, `prn`, `aux`, `nul`, `com0` to `com9` and `lpt0` to `lpt9`.
- The `agents` list and the folders in `agents/` MUST match, in both directions.
- An unknown field makes the pack invalid.
- The `version` matches the [regular expression that SemVer suggests](https://semver.org/#is-there-a-suggested-regular-expression-regex-to-check-a-semver-string), in full. There is no `v` in front.
- After YAML escapes are read, the `description` has no control characters (so no line break), no U+2028 or U+2029, no surrogates, and no characters that reorder text (U+202A to U+202E, U+2066 to U+2069).

A pack is identified by `name` and `version`, compared character by character. The name of the folder or of the `.pack` file means nothing.

The manifest is one [YAML 1.2](https://yaml.org/spec/1.2.2/) document, read with the core schema, up to 64 KiB. YAML readers disagree on some of YAML, so the manifest MUST NOT have:

- tabs, not even in a comment;
- directives, duplicate keys, anchors, aliases or tags;
- a field name in more than one line, or without its colon beside it;
- surrogate escapes, such as `\uD83D`, not even as a pair that makes one character;
- a block of text with an indentation number, such as `|2`;
- the characters U+2028, U+2029, U+FEFF, U+FFFE and U+FFFF, unless they are written as escapes.

Apart from `format`, every value is a string, and nothing is converted. A plain `1.0`, `123` or `true`, or an empty value, is not a string. Write `version: 1.0.0`, and quote a slug such as `"123"`.

Many tools still read YAML 1.1, where more plain values are not strings. These values MUST be in quotes, or in a block of text. Case does not matter in the patterns, and they match the whole value:

| Plain value | Pattern |
| --- | --- |
| Words, such as `no` | `y`, `n`, `yes`, `no`, `on`, `off`, `=`, `<<` |
| Dates, such as `2024-01-15` | `[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}`, alone or with a time: `(T\| +)[0-9]{1,2}:[0-9]{2}:[0-9]{2}(\.[0-9]*)? *(Z\|[-+][0-9]{1,2}(:?[0-9]{2})?)?` |
| Numbers in another base, such as `0b1` | `[-+]?(0b[01_]+\|0o[0-7_]+\|0x[0-9a-f_]+)` |
| Numbers with colons, such as `12:30` | `[-+]?[0-9][0-9_]*(:[0-5]?[0-9])+(\.[0-9_]*)?` |
| Numbers with underscores, such as `1_000` | `[-+]?([0-9][0-9_]*(\.[0-9_]*)?\|\.[0-9][0-9_]*)(e[-+]?[0-9]+)?` |

## The agent: `agents/<slug>/prompt.md`

The slug identifies the agent inside the pack. The whole file is the prompt, up to 256 KiB, with at least one character other than space, tab, line feed and carriage return. There is no front matter: text between `---` lines at the top is part of the prompt.

## Text

`pack.yaml` and `prompt.md` are valid UTF-8, without a byte order mark. The only control characters (U+0000 to U+001F and U+007F to U+009F) they contain are tab, line feed and carriage return. A tool MUST NOT change the bytes: it does not convert line endings or normalize Unicode. A character is a Unicode code point.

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

A reader MUST check the whole file before it uses any part of it other than `format`, and MUST stop decompressing at the size limit.

A writer SHOULD set the time in the gzip header to `0` and the operating system to `255`, and SHOULD write the same bytes for the same files on any machine. Two writers may still compress differently. Two packs hold the same files exactly when their tar archives are equal.

## Versions of the format

`format` goes up whenever the format changes, including when it gains a field or a folder.

Every version keeps this: `pack.yaml` follows the rules in [Text](#text) and is a YAML mapping of at most 64 KiB, with `format` as an integer in decimal digits. In a `.pack` file it is the first entry of a tar archive compressed with gzip. A reader looks at `format` before any other rule. When it does not know that version, it MUST refuse the pack and give that as the only reason.

A pack is checked against the rules of the `format` it declares, even by a reader that knows newer ones. A reader that knows format N SHOULD also read the older ones.

## What valid does not mean

A valid pack is well formed, not safe. A prompt says whatever its author wrote, and can contain characters that editors do not show. Nothing in a pack proves who made it, and two different packs can carry the same `name` and `version`.
