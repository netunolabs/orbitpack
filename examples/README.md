# Examples

Run the commands from the root of the repository.

```sh
orbitpack validate examples/valid/marketing
orbitpack build examples/valid/marketing
```

The second command writes `marketing.pack` in the current folder. To run the CLI from the source, write `just run` instead of `orbitpack`.

## Valid packs

| Folder | What it shows |
| --- | --- |
| [`minimal`](valid/minimal) | The shortest manifest: one agent and no description |
| [`marketing`](valid/marketing) | Four agents with complete prompts |
| [`support`](valid/support) | Text in three languages, a description written on two lines with `>-`, and a prompt that starts with text between `---` lines |
| [`engineering`](valid/engineering) | A version with pre-release and build metadata, a slug made of digits, and a YAML comment |
| [`reports`](valid/reports) | Format 2: an agent that only talks, one that asks for a model, files, a shell and limits, and one that only reads files |
| [`newsroom`](valid/newsroom) | Format 3: three agents, each with an `agent.yaml` that gives its name and what it asks for |
| [`translator`](valid/translator) | Format 3 with a single agent, whose `agent.yaml` only has a name |
| [`travel-desk`](valid/travel-desk) | Format 3: names in Persian and in Marathi and an emoji, which need characters that do not show |

The same files give the same `.pack` file on every machine. [`checksums.txt`](valid/checksums.txt) has the SHA-256 of each one. Build the eight packs, then compare:

```sh
shasum -a 256 -c examples/valid/checksums.txt
```

## Invalid packs

Beside each folder, a `.txt` file has the exact output of `orbitpack validate examples/invalid/<folder>`. The exit code is 1.

| Folder | Why it is invalid |
| --- | --- |
| [`agent-blank-name`](invalid/agent-blank-name) | The `name` in an `agent.yaml` is only a space |
| [`agent-extra-file`](invalid/agent-extra-file) | An agent folder has a `notes.md`, which the format does not have |
| [`agent-fields-in-format-1`](invalid/agent-fields-in-format-1) | An agent has a model, which only format 2 has. In format 1 an agent is its slug |
| [`agent-fields-in-format-3`](invalid/agent-fields-in-format-3) | In format 3 the list in `pack.yaml` only has slugs. The model goes in `agent.yaml` |
| [`agent-hidden-character`](invalid/agent-hidden-character) | The `name` in an `agent.yaml` has a zero width space, which a person does not see |
| [`agent-shell-with-read`](invalid/agent-shell-with-read) | An `agent.yaml` asks for a shell and for files that it only reads |
| [`agent-without-name`](invalid/agent-without-name) | An `agent.yaml` has no `name` |
| [`agent-without-slug`](invalid/agent-without-slug) | An agent has fields, and `slug` is not one of them |
| [`agent-yaml-in-format-2`](invalid/agent-yaml-in-format-2) | An agent folder has an `agent.yaml`, which only format 3 has |
| [`agent-yaml-too-large`](invalid/agent-yaml-too-large) | An `agent.yaml` is larger than 16 KiB, because a long text was pasted into it |
| [`agent-yaml-total-too-large`](invalid/agent-yaml-total-too-large) | Each of the nine `agent.yaml` is under 16 KiB, and together they are over 128 KiB |
| [`bad-model`](invalid/bad-model) | The id of the model has spaces |
| [`bad-slug`](invalid/bad-slug) | The name has capital letters and a space |
| [`boolean-slug`](invalid/boolean-slug) | Many YAML readers take `no` in the list for false. The slug needs quotes |
| [`camel-case-field`](invalid/camel-case-field) | An `agent.yaml` writes `defaultModel`. Format 3 writes `default_model` |
| [`closing-bracket`](invalid/closing-bracket) | The `]` of the list is at the start of a line, which YAML does not allow |
| [`control-character`](invalid/control-character) | The prompt has a form feed, as in text copied from a PDF |
| [`description-colon`](invalid/description-colon) | The description has a colon and no quotes |
| [`description-line-break`](invalid/description-line-break) | The description uses `\|`, which keeps the line breaks |
| [`duplicate-agent`](invalid/duplicate-agent) | The list has the same agent twice |
| [`duplicate-field`](invalid/duplicate-field) | The manifest has two versions |
| [`empty-prompt`](invalid/empty-prompt) | The prompt is a blank line |
| [`extra-file`](invalid/extra-file) | There is a `README.md`, which the format does not have |
| [`limit-too-high`](invalid/limit-too-high) | `maxSteps` is over 10000 |
| [`many-problems`](invalid/many-problems) | Ten mistakes, all reported at once |
| [`missing-agent-folder`](invalid/missing-agent-folder) | An agent in the list has no folder |
| [`missing-agent-yaml`](invalid/missing-agent-yaml) | An agent folder in format 3 has no `agent.yaml` |
| [`missing-manifest`](invalid/missing-manifest) | There is no `pack.yaml` |
| [`missing-prompt`](invalid/missing-prompt) | An agent folder has no `prompt.md` |
| [`model-colon-in-braces`](invalid/model-colon-in-braces) | The model has a colon and no quotes, between braces. Some YAML readers refuse it |
| [`newer-format`](invalid/newer-format) | The manifest declares format 4. No other rule is checked |
| [`no-agents`](invalid/no-agents) | The list of agents is empty |
| [`number-slug`](invalid/number-slug) | YAML reads `2026` in the list as a number. The slug needs quotes |
| [`number-version`](invalid/number-version) | YAML reads `1.0` as a number |
| [`quoted-format`](invalid/quoted-format) | The `1` of `format` is between quotes |
| [`quoted-number`](invalid/quoted-number) | A limit is between quotes |
| [`shell-with-read`](invalid/shell-with-read) | An agent asks for a shell and for files that it only reads. A shell also writes |
| [`shell-yes`](invalid/shell-yes) | `shell` is `yes`, which is true for some YAML readers and text for others |
| [`turn-too-long`](invalid/turn-too-long) | `turn_ms` is over 86400000, one day |
| [`unclosed-quote`](invalid/unclosed-quote) | The description has no closing quote |
| [`unknown-agent-field`](invalid/unknown-agent-field) | `email` is not a field of `agent.yaml` |
| [`unknown-capability`](invalid/unknown-capability) | `network` is not a capability of format 2 |
| [`unknown-field`](invalid/unknown-field) | `author` is not a field of the manifest |
| [`unlisted-agent`](invalid/unlisted-agent) | An agent folder is not in the list |
| [`yaml-alias`](invalid/yaml-alias) | The description repeats the name with an anchor and an alias |
| [`yaml-syntax`](invalid/yaml-syntax) | A tab indents the list |
