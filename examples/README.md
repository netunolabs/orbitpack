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

The same files give the same `.pack` file on every machine. [`checksums.txt`](valid/checksums.txt) has the SHA-256 of each one. Build the four packs, then compare:

```sh
shasum -a 256 -c examples/valid/checksums.txt
```

## Invalid packs

Beside each folder, a `.txt` file has the exact output of `orbitpack validate examples/invalid/<folder>`. The exit code is 1.

| Folder | Why it is invalid |
| --- | --- |
| [`bad-slug`](invalid/bad-slug) | The name has capital letters and a space |
| [`boolean-slug`](invalid/boolean-slug) | Many YAML readers take `no` in the list for false. The slug needs quotes |
| [`closing-bracket`](invalid/closing-bracket) | The `]` of the list is at the start of a line, which YAML does not allow |
| [`control-character`](invalid/control-character) | The prompt has a form feed, as in text copied from a PDF |
| [`description-colon`](invalid/description-colon) | The description has a colon and no quotes |
| [`description-line-break`](invalid/description-line-break) | The description uses `\|`, which keeps the line breaks |
| [`duplicate-agent`](invalid/duplicate-agent) | The list has the same agent twice |
| [`duplicate-field`](invalid/duplicate-field) | The manifest has two versions |
| [`empty-prompt`](invalid/empty-prompt) | The prompt is a blank line |
| [`extra-file`](invalid/extra-file) | There is a `README.md`, which the format does not have |
| [`many-problems`](invalid/many-problems) | Ten mistakes, all reported at once |
| [`missing-agent-folder`](invalid/missing-agent-folder) | An agent in the list has no folder |
| [`missing-manifest`](invalid/missing-manifest) | There is no `pack.yaml` |
| [`missing-prompt`](invalid/missing-prompt) | An agent folder has no `prompt.md` |
| [`newer-format`](invalid/newer-format) | The manifest declares format 2. No other rule is checked |
| [`no-agents`](invalid/no-agents) | The list of agents is empty |
| [`number-slug`](invalid/number-slug) | YAML reads `2026` in the list as a number. The slug needs quotes |
| [`number-version`](invalid/number-version) | YAML reads `1.0` as a number |
| [`quoted-format`](invalid/quoted-format) | The `1` of `format` is between quotes |
| [`unclosed-quote`](invalid/unclosed-quote) | The description has no closing quote |
| [`unknown-field`](invalid/unknown-field) | `author` is not a field of the manifest |
| [`unlisted-agent`](invalid/unlisted-agent) | An agent folder is not in the list |
| [`yaml-alias`](invalid/yaml-alias) | The description repeats the name with an anchor and an alias |
| [`yaml-syntax`](invalid/yaml-syntax) | A tab indents the list |
