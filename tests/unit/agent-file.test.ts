import { describe, expect, it } from "vitest"
import { readAgentFile } from "../../src/format/agent-file.ts"
import { accepted } from "../support/accepted.ts"
import { AGENT_YAML, AGENT_YAML_FIELDS, bytes } from "../support/pack.ts"
import { reasons } from "../support/problems.ts"

const PATH = "agents/ads/agent.yaml"

function read(yaml: string | Uint8Array) {
  return readAgentFile(PATH, typeof yaml === "string" ? bytes(yaml) : yaml)
}

function reasonsOf(yaml: string): string[] {
  return reasons(read(yaml))
}

function steps(max: number): string {
  return `must be a whole number from 1 to ${max}, with only digits and no quotes`
}

describe("readAgentFile", () => {
  it("reads every field, with the names of the library", () => {
    expect(accepted(read(AGENT_YAML))).toStrictEqual(AGENT_YAML_FIELDS)
  })

  it.each([
    ["JSON", '{"name":"Ad writer","limits":{"turn_ms":5}}'],
    [
      "comments",
      "# The writer\nname: Ad writer # for people\nlimits:\n  turn_ms: 5\n",
    ],
    ["braces", "{ name: Ad writer, limits: { turn_ms: 5 } }"],
    ["a folded block", "name: >-\n  Ad writer\nlimits: { turn_ms: 5 }\n"],
  ])("accepts the fields written in %s", (_, yaml) => {
    expect(accepted(read(yaml))).toStrictEqual({
      name: "Ad writer",
      limits: { turnMs: 5 },
    })
  })

  it.each([
    ["no name", "default_model: a\n", "name is missing"],
    ["an empty name", "name:\n", "1 name is empty"],
    [
      "a name in empty quotes",
      'name: ""\n',
      "1 name is empty: write the name of the job, such as Copywriter",
    ],
    [
      "a name of two lines",
      "name: |\n  Ad\n  writer\n",
      '1 name has a line break: keep it on one line (in YAML, use ">-" instead of ">" or "|")',
    ],
    [
      "a name of 81 characters",
      `name: ${"a".repeat(81)}\n`,
      "1 name has more than 80 characters",
    ],
    [
      "a number as the name",
      "name: 2026\n",
      '1 name must be text, and YAML reads 2026 as a number: write "2026", with quotes',
    ],
    [
      "a word that YAML 1.1 reads as a boolean",
      "name: no\n",
      '1 name is not text for every YAML reader: write "no", with quotes',
    ],
    ["a list as the name", "name: [a]\n", "1 name must be text"],
    [
      "the model of format 2",
      "name: a\nmodel: example/large-1\n",
      '2 "model" is not a field of agent.yaml in format 3: write default_model',
    ],
    [
      "a field in camelCase",
      "name: a\ndefaultModel: example/large-1\n",
      '2 "defaultModel" is not a field of agent.yaml in format 3: write default_model',
    ],
    [
      "what belongs to a person",
      "name: a\nemail: someone@example.com\n",
      '2 "email" is not a field of agent.yaml in format 3',
    ],
    [
      "a slug",
      "name: a\nslug: ads\n",
      '2 "slug" is not a field of agent.yaml in format 3',
    ],
    [
      "a bad model",
      "name: a\ndefault_model: large one\n",
      '2 default_model "large one" is not a model id, such as "example/large-1": use letters, digits and . _ : / @ ~ - and start with a letter, a digit, @ or ~',
    ],
    [
      "a limit of format 2",
      "name: a\nlimits:\n  maxSteps: 40\n",
      '3 "maxSteps" is not a field of limits in format 3: write steps',
    ],
    [
      "a limit in camelCase",
      "name: a\nlimits:\n  commandMs: 40\n",
      '3 "commandMs" is not a field of limits in format 3: write command_ms',
    ],
    [
      "a turn longer than a day",
      "name: a\nlimits:\n  turn_ms: 86400001\n",
      `3 turn_ms ${steps(86_400_000)}`,
    ],
    [
      "a limit in quotes",
      'name: a\nlimits:\n  steps: "40"\n',
      `3 steps ${steps(10_000)}`,
    ],
    [
      "a limit of zero",
      "name: a\nlimits:\n  command_ms: 0\n",
      `3 command_ms ${steps(86_400_000)}`,
    ],
    [
      "limits as a number",
      "name: a\nlimits: 40\n",
      "2 limits must be a list of fields, such as `steps: 40`",
    ],
    [
      "an unknown capability",
      "name: a\ncapabilities:\n  network: true\n",
      '3 "network" is not a field of capabilities in format 3',
    ],
    [
      "a shell that only reads files",
      "name: a\ncapabilities:\n  files: read\n  shell: true\n",
      "3 files is read and shell is true, but a shell also writes: change files to write, or remove shell",
    ],
    ["a tab", "name: a\n\t# comment\n", "2 has a tab: use spaces"],
    ["an alias", "name: &a a\nother: *a\n", "1 has a YAML anchor, &a"],
    [
      "a colon in braces, as in format 2",
      "{ name: a, default_model: a:b }\n",
      '1 has a colon in text between braces, and not every YAML reader accepts it: write "a:b", with quotes',
    ],
    [
      "a slash after a backslash, as in format 2",
      'name: "a\\/b"\n',
      "1 has a backslash before a slash, and not every YAML reader accepts it: write only the slash",
    ],
    [
      "text that is not a mapping",
      "Ad writer\n",
      "is not a list of fields, such as `name: Copywriter`",
    ],
    [
      "broken YAML",
      'name: "Ad writer\n',
      "1 has a quote that opens on this line or above it, and never closes",
    ],
  ])("refuses %s", (_, yaml, reason) => {
    const place = /^\d/.test(reason) ? `${PATH}:` : `${PATH} `
    expect(reasonsOf(yaml)).toContain(`${place}${reason}`)
  })

  it("gives every problem at once, in the order that it finds them", () => {
    const yaml =
      "model: a\nlimits:\n  steps: 0\n  turn_ms: 1.5\ncapabilities:\n  files: all\n"
    expect(reasonsOf(yaml)).toEqual([
      `${PATH}:1 "model" is not a field of agent.yaml in format 3: write default_model`,
      `${PATH} name is missing`,
      `${PATH}:6 files must be read or write, not "all"`,
      `${PATH}:3 steps ${steps(10_000)}`,
      `${PATH}:4 turn_ms ${steps(86_400_000)}`,
    ])
  })

  it.each([
    ["not UTF-8", Uint8Array.of(0x6e, 0xff), "is not valid UTF-8"],
    [
      "a byte order mark",
      bytes("\uFEFFname: a\n"),
      ":1 starts with a byte order mark: save it as plain UTF-8",
    ],
    [
      "a control character",
      bytes("name: a\u0007\n"),
      ":1 has the control character U+0007",
    ],
    [
      "more than 16 KiB",
      bytes(`name: a\n${"#".repeat(16 * 1024)}`),
      "is larger than 16 KiB",
    ],
  ])("refuses a file that is %s", (_, content, reason) => {
    const place = reason.startsWith(":") ? PATH : `${PATH} `
    expect(reasons(read(content))).toEqual([`${place}${reason}`])
  })

  it("gives a code with each problem", () => {
    const result = read("model: a\nlimits:\n  steps: 10001\n")
    expect(result.ok ? [] : result.problems.map(({ code }) => code)).toEqual([
      "unknown-field",
      "missing-field",
      "limit-too-high",
    ])
  })
})
