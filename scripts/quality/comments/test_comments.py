"""python3 -B -m unittest scripts/quality/comments/test_comments.py"""

import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import comments as C  # noqa: E402


def slash_comments(text: str) -> list:
    spans, pos = [], 0
    for line in text.split("\n"):
        i = line.find("//")
        if i >= 0 and not line[:i].strip():
            spans.append((pos + i, pos + len(line)))
        pos += len(line) + 1
    return spans


def rules_of(path: str, text: str) -> list:
    lang = C.language(path)
    if lang == "ts":
        spans = sorted(slash_comments(text) + C.css_comments(text))
    else:
        spans = {"py": C.py_comments, "sql": C.sql_comments, "css": C.css_comments}.get(lang)
        spans = spans(text) if spans else C.hash_comments(path, text)
    return sorted({r for b in C.blocks_of(path, text, spans, lang) for r in C.check_block(b)})


def hook(path: str) -> int:
    payload = io.StringIO(json.dumps({"tool_input": {"file_path": str(path)}}))
    with mock.patch.object(sys, "stdin", payload), redirect_stderr(io.StringIO()):
        return C.main(["--hook"])


def ts_files(sources: list, ext: str, strip: bool) -> list:
    with tempfile.TemporaryDirectory() as tmp:
        files = []
        for i, source in enumerate(sources):
            files.append(str(Path(tmp, f"s{i}{ext}")))
            Path(files[-1]).write_text(source, encoding="utf-8")
        out = C.ts_comments(files, strip=strip)
        return [out[f] for f in files]


def same_ts_code(a: str, b: str, ext: str = ".ts") -> bool:
    before, after = ts_files([a, b], ext, strip=True)
    return before == after


def git(repo: Path, *args: str) -> None:
    config = ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false"]
    subprocess.run(["git", *config, *args], cwd=repo, check=True, capture_output=True)


def verify_after(change) -> tuple:
    with tempfile.TemporaryDirectory() as tmp:
        repo = Path(tmp)
        files = {"a.sh": "# a\ntrue\n", "b.json": "{}\n", "c.md": "# c\n", "d.sh": "true\n"}
        for name, text in files.items():
            (repo / name).write_text(text, encoding="utf-8")
        git(repo, "init", "-q")
        git(repo, "add", ".")
        git(repo, "commit", "-q", "--no-verify", "-m", "base")
        change(repo)
        out = io.StringIO()
        with mock.patch.object(C, "ROOT", repo), redirect_stdout(out), redirect_stderr(io.StringIO()):
            code = C.verify("HEAD")
        return code, out.getvalue()


class Rules(unittest.TestCase):
    def test_a_short_timeless_comment_passes(self):
        self.assertEqual(rules_of("a.py", "# The scope pair leaves the other workspace's row out.\nx = 1\n"), [])

    def test_two_lines_pass(self):
        self.assertEqual(rules_of("a.ts", "// a\n// b\nconst x = 1\n"), [])
        self.assertEqual(rules_of("a.ts", "/**\n * a\n * b\n */\nconst x = 1\n"), [])

    def test_three_lines_fail(self):
        self.assertEqual(rules_of("a.ts", "// a\n// b\n// c\nconst x = 1\n"), ["max-lines"])
        self.assertEqual(rules_of("a.ts", "/**\n * a\n * b\n * c\n */\nconst x = 1\n"), ["max-lines"])
        self.assertEqual(rules_of("a.py", "# a\n# b\n# c\nx = 1\n"), ["max-lines"])

    def test_160_chars_pass_and_161_fail(self):
        self.assertEqual(rules_of("a.sh", "# " + "a" * 160 + "\ntrue\n"), [])
        self.assertEqual(rules_of("a.sh", "# " + "a" * 161 + "\ntrue\n"), ["max-chars"])

    def test_a_date_is_history(self):
        self.assertIn("no-history", rules_of("a.py", "# It moved here on 04/11/2026.\nx = 1\n"))

    def test_history_words(self):
        self.assertIn("no-history", rules_of("a.sql", "-- This column is no longer read.\nselect 1;\n"))
        self.assertIn("no-history", rules_of("a.sql", "-- It used to be a single table.\nselect 1;\n"))
        self.assertIn("no-history", rules_of("a.ts", "// A cache was tried here.\nf()\n"))

    def test_removed_in_is_history_only_with_a_month_or_a_date(self):
        self.assertEqual(rules_of("a.ts", "// A row removed in another tab ends the session.\nf()\n"), [])
        self.assertIn("no-history", rules_of("a.ts", "// The field was dropped in March.\nf()\n"))
        self.assertIn("no-history", rules_of("a.sh", "# The folder was renamed in October.\ntrue\n"))
        self.assertIn("no-history", rules_of("a.ts", "// The routes were moved in 04/11.\nf()\n"))
        self.assertIn("no-history", rules_of("a.ts", "// The limit was added in 2026.\nf()\n"))

    def test_rounds_are_history(self):
        self.assertIn("no-history", rules_of("a.ts", "// The limit came with Round 2.\nf()\n"))
        self.assertIn("no-history", rules_of("a.ts", "// The API's NODE_ENV (Round 2) would break the build.\nf()\n"))

    def test_before_as_order_is_fine(self):
        self.assertEqual(rules_of("a.py", "# Lock before the update: two writers compete for the row.\nx = 1\n"), [])

    def test_separator(self):
        self.assertIn("no-separator", rules_of("a.py", "# ---------------------------\nx = 1\n"))
        self.assertIn("no-separator", rules_of("justfile", "# --- run --------------------\nx:\n    true\n"))

    def test_caps_headline(self):
        self.assertIn("no-caps-headline", rules_of("a.py", "# THE KEY NAMES THE ROW: one per signature.\nx = 1\n"))
        self.assertEqual(rules_of("a.py", "# JSON API URL is built here.\nx = 1\n"), [])

    def test_caps_headline_that_starts_with_a_one_letter_word(self):
        self.assertIn("no-caps-headline", rules_of("a.ts", "// I ANSWER WITHOUT A SESSION, in two lists.\nf()\n"))
        self.assertIn("no-caps-headline", rules_of("a.ts", "// A FAKE API: the whole catalog.\nf()\n"))
        self.assertIn("no-caps-headline", rules_of("a.ts", "// A SINGLE PLACE reads the env.\nf()\n"))

    def test_acronyms_and_codes_are_not_a_headline(self):
        self.assertEqual(rules_of("a.ts", "// HTTP API URL: it answers 404.\nf()\n"), [])
        self.assertEqual(rules_of("a.ts", "// UI AND API show the same.\nf()\n"), [])
        self.assertEqual(rules_of("a.ts", "// E2E CSRF OK only with the origin.\nf()\n"), [])
        self.assertEqual(rules_of("a.ts", "// TS6189 TS1308 CI: they appear without the flag.\nf()\n"), [])

    def test_todo_needs_a_ref(self):
        self.assertIn("todo-ref", rules_of("a.py", "# TODO: remove this\nx = 1\n"))
        self.assertEqual(rules_of("a.py", "# TODO(#123): remove this\nx = 1\n"), [])

    def test_dead_code(self):
        self.assertIn("no-dead-code", rules_of("a.ts", "// const x = 1;\nf()\n"))

    def test_comments_inside_a_dollar_body_are_checked(self):
        sql = "do $$\ndeclare\n  -- a\n  -- b\n  -- c\n  x int;\nbegin\n  perform 1;\nend\n$$;\n"
        self.assertEqual(rules_of("a.sql", sql), ["max-lines"])
        sql = "create function f() returns int as $fn$\n  select 1; /* Round 2 */\n$fn$ language sql;\n"
        self.assertEqual(rules_of("a.sql", sql), ["no-history"])

    def test_a_string_inside_a_dollar_body_is_not_a_comment(self):
        sql = "do $$\nbegin\n  raise exception 'a -- b';\nend\n$$;\n"
        self.assertEqual(C.sql_comments(sql), [])


class Stacks(unittest.TestCase):
    def test_stacked_single_line_block_comments_join(self):
        self.assertEqual(rules_of("a.ts", "/* a */\n/* b */\n/* c */\nf()\n"), ["max-lines"])
        self.assertEqual(rules_of("a.ts", "  /** a */\n  /* b */\n  /* c */\n  f()\n"), ["max-lines"])
        self.assertEqual(rules_of("a.ts", "/* a */\n/* b */\nf()\n"), [])

    def test_stacked_jsx_comments_join(self):
        tsx = "<div>\n  {/* a */}\n  { /* b */ }\n  {/* c */}\n</div>\n"
        self.assertEqual(rules_of("a.tsx", tsx), ["max-lines"])
        self.assertEqual(rules_of("a.tsx", "<div>\n  {/* a */}\n  {/* b */}\n</div>\n"), [])

    def test_only_neighbours_join(self):
        self.assertEqual(rules_of("a.ts", "/* a */\nf()\n/* b */\n/* c */\nf()\n"), [])
        self.assertEqual(rules_of("a.ts", "f() /* a */\n/* b */\n/* c */\nf()\n"), [])
        self.assertEqual(rules_of("a.ts", "/* a\n */\n/* b */\n/* c */\nf()\n"), [])
        self.assertEqual(rules_of("a.tsx", "<div>\n  <b />{/* a */}\n  {/* b */}\n  {/* c */}\n</div>\n"), [])

    def test_a_block_directive_stays_alone(self):
        self.assertEqual(rules_of("a.ts", "/* biome-ignore lint/x: the reason. */\n/* a */\n/* b */\nf()\n"), [])
        tsx = "<div>\n  {/* biome-ignore lint/x: the reason. */}\n  {/* a */}\n  {/* b */}\n</div>\n"
        self.assertEqual(rules_of("a.tsx", tsx), [])


class HashComments(unittest.TestCase):
    def test_a_trailing_comment_is_checked(self):
        self.assertEqual(rules_of("a.yml", "a: 1 # " + "x" * 161 + "\n"), ["max-chars"])
        self.assertEqual(rules_of("a.sh", "true # it came with Round 2\n"), ["no-history"])
        self.assertEqual(rules_of(".env.example", "PORT= # The API port.\nX=1  # The other one.\n"), [])

    def test_a_hash_inside_code_is_not_a_comment(self):
        for line in (
            'echo "a # b"',
            "echo 'a # b'",
            "echo ${#name}",
            "echo $#",
            'echo "${x:-a # b}"',
            "echo a\\ #b",
            "url: http://a.b/#c",
            "  #!/usr/bin/env bash",
        ):
            with self.subTest(line=line):
                self.assertEqual(C.hash_comments("justfile", f"x:\n{line}\n"), [])

    def test_a_hash_in_the_middle_of_an_ignore_pattern_is_not_a_comment(self):
        self.assertEqual(C.hash_comments(".gitignore", "# a\nfoo #bar\n"), [(0, 3)])
        self.assertEqual(C.hash_comments(".dockerignore", "foo #bar\n"), [])

    def test_a_block_scalar_on_a_list_item_ends_at_the_key_column(self):
        yml = "steps:\n  - name: |\n      text\n    # a\n    # b\n    # c\n    run: true\n"
        self.assertEqual(rules_of("a.yml", yml), ["max-lines"])
        yml = "steps:\n  - name: |\n      # a\n      # b\n      # c\n    run: true\n"
        self.assertEqual(rules_of("a.yml", yml), [])

    def test_a_trailing_comment_on_a_block_scalar_header(self):
        yml = "a:\n  b: | # " + "x" * 161 + "\n    # inside the text\n"
        self.assertEqual(rules_of("a.yml", yml), ["max-chars"])


class Directives(unittest.TestCase):
    def test_each_directive_is_exempt(self):
        long = "x" * 200
        cases = [
            ("a.ts", f"// biome-ignore lint/style/noNonNullAssertion: {long}\nf()\n"),
            ("a.ts", f"// oxlint-disable-next-line max-lines-per-function -- {long}\nf()\n"),
            ("a.ts", f"/* oxlint-disable max-lines -- {long} */\nf()\n"),
            ("a.ts", f"// @ts-expect-error: the SDK type is wrong {long}\nf()\n"),
            ("a.ts", f"// ast-grep-ignore: no-raw-fetch {long}\nf()\n"),
            ("a.ts", f"// jscpd:ignore-start {long}\nf()\n// jscpd:ignore-end\n"),
            ("a.sh", f"# shellcheck disable=SC2086 {long}\ntrue\n"),
            ("a.py", f"import x  # noqa: E402 {long}\n"),
            ("a.py", f"x = f()  # type: ignore[attr] {long}\n"),
            ("a.py", f"if x:  # pragma: no cover {long}\n    pass\n"),
            ("a.ts", f"/* istanbul ignore next {long} */\nf()\n"),
            ("a.ts", f"/* v8 ignore next {long} */\nf()\n"),
            ("a.ts", f"// @ts-ignore {long}\nf()\n"),
            ("a.ts", f'import(/* webpackChunkName: "x" {long} */ "./x")\n'),
            ("a.ts", f"// #region {long}\nf()\n// #endregion\n"),
            ("a.ts", f"/* global foo, bar: writable */\n/* eslint no-console: off {long} */\nf()\n"),
            ("a.ts", f"/// <reference types=\"vite/client\" /> {long}\n"),
            ("a.ts", f"/**\n * @type {{import('x').Y}} {long}\n */\nconst y = 1\n"),
        ]
        for path, text in cases:
            with self.subTest(text=text[:40]):
                self.assertEqual(rules_of(path, text), [])

    def test_prose_is_not_a_directive(self):
        for first in (
            "Global state lives in the store.",
            "Webpack joins the modules.",
            "Pragma is what counts here.",
            "Region of the cluster.",
            "V8 ignores the hint.",
            "Istanbul is the city.",
            "ESLint complains about this.",
            "Shellcheck complains about this.",
            "Type: ignores the rest.",
        ):
            with self.subTest(first=first):
                self.assertEqual(rules_of("a.ts", f"// {first}\n// a\n// b\nf()\n"), ["max-lines"])
        self.assertFalse(C.is_directive("line", "global foo"))
        self.assertTrue(C.is_directive("block", "global foo, bar"))
        self.assertFalse(C.is_directive("block", "global state lives here"))

    def test_a_directive_counts_only_as_the_first_line(self):
        self.assertEqual(rules_of("a.ts", "/**\n * a\n * @type b\n * c\n */\nconst x = 1\n"), ["max-lines"])
        self.assertEqual(rules_of("a.ts", "/*\n a\n global foo\n b\n*/\nf()\n"), ["max-lines"])
        self.assertEqual(rules_of("a.py", 'def f():\n    """a\n    noqa\n    b\n    """\n'), ["max-lines"])

    def test_a_directive_does_not_join_its_neighbours(self):
        ts = "// Both requests share the session.\n// biome-ignore lint/x: the reason.\n// a\n// b\nf()\n"
        self.assertEqual(rules_of("a.ts", ts), [])
        ts = "// biome-ignore lint/x: the reason.\n// a\n// b\n// c\nf()\n"
        self.assertEqual(rules_of("a.ts", ts), ["max-lines"])

    def test_drizzle_statement_breakpoint_is_exempt(self):
        sql = "create table t (id int);--> statement-breakpoint\n--> statement-breakpoint\n-- Read only.\n-- One grant.\ngrant select on t to app_api;\n"
        self.assertEqual(rules_of("a.sql", sql), [])
        sql = "select 1;\n--> statement-breakpoint\n-- a\n-- b\n-- c\nselect 2;\n"
        self.assertEqual(rules_of("a.sql", sql), ["max-lines"])


class Files(unittest.TestCase):
    def test_a_justfile_recipe_shebang_is_not_a_comment(self):
        just = "x:\n    #!/usr/bin/env bash\n    # a\n    # b\n    true\n"
        self.assertEqual(rules_of("justfile", just), [])
        self.assertEqual(rules_of("a.sh", just), ["max-lines"])

    def test_a_shell_shebang_is_not_a_comment(self):
        self.assertEqual(rules_of("a.sh", "#!/usr/bin/env bash\n# a\n# b\ntrue\n"), [])

    def test_excluded_paths(self):
        for path in (
            "pnpm-lock.yaml",
            "components/node_modules/x/index.js",
            "dist/index.js",
            "docs/dist/index.js",
        ):
            with self.subTest(path=path):
                self.assertTrue(C.excluded(path))
        for path in ("scripts/quality/config/biome.gate.jsonc", "scripts/quality/config/jscpd.json", "docs/a.md"):
            with self.subTest(path=path):
                self.assertIsNone(C.language(path))
        self.assertFalse(C.excluded("src/index.ts"))

    def test_env_examples_and_ignore_files_are_hash_files(self):
        for path in (".gitignore", "docs/.dockerignore", "docs/.env.example", ".env.test.example"):
            with self.subTest(path=path):
                self.assertEqual(C.language(path), "hash")
        for path in (".env", "docs/.env.local", "a.example"):
            with self.subTest(path=path):
                self.assertIsNone(C.language(path))

    def test_the_repository_list_leaves_the_excluded_out(self):
        files = C.tracked_files()
        self.assertIn("justfile", files)
        self.assertIn("scripts/quality/comments/comments.py", files)
        self.assertIn("src/index.ts", files)
        self.assertIn(".gitignore", files)
        self.assertFalse([f for f in files if C.excluded(f) or not C.language(f)])

    def test_a_missing_file_is_an_error(self):
        with redirect_stderr(io.StringIO()):
            self.assertEqual(C.main(["src/missing.ts"]), 2)

    def test_the_hook_ignores_excluded_and_outside_files(self):
        self.assertEqual(hook(C.ROOT / "dist/index.js"), 0)
        self.assertEqual(hook(C.ROOT / "README.md"), 0)
        self.assertEqual(hook("/etc/hosts"), 0)


class Toolchain(unittest.TestCase):
    def test_node_26_from_nvm_wins_over_the_path(self):
        with tempfile.TemporaryDirectory() as home:
            for version in ("v26.9.0", "v26.12.1", "v24.11.0"):
                node = Path(home, ".nvm/versions/node", version, "bin/node")
                node.parent.mkdir(parents=True)
                node.touch()
            with mock.patch.dict(os.environ, {"HOME": home}):
                self.assertEqual(C.node_binary(), str(Path(home, ".nvm/versions/node/v26.12.1/bin/node")))

    def test_without_node_the_lint_fails_loudly(self):
        with tempfile.TemporaryDirectory() as empty:
            with mock.patch.dict(os.environ, {"HOME": empty, "PATH": empty}):
                with self.assertRaises(C.Toolchain):
                    C.node_binary()
                self.assertEqual(hook(C.HERE / "extract.cjs"), 2)
                with redirect_stderr(io.StringIO()):
                    self.assertEqual(C.main(["scripts/quality/comments/extract.cjs"]), 2)

    def test_without_typescript_the_lint_fails_loudly(self):
        with tempfile.TemporaryDirectory() as root:
            here = Path(root, "scripts/quality/comments")
            here.mkdir(parents=True)
            shutil.copy(C.HERE / "extract.cjs", here)
            with mock.patch.object(C, "HERE", here):
                with self.assertRaisesRegex(C.Toolchain, "typescript"):
                    C.ts_comments(["scripts/quality/comments/extract.cjs"])

    def test_the_lint_follows_its_own_rule(self):
        own = ["comments.py", "extract.cjs", "test_comments.py"]
        found = C.check([f"scripts/quality/comments/{f}" for f in own])
        self.assertEqual([(v.file, v.line, v.rule) for v in found], [])
        self.assertTrue(C.ts_comments(["scripts/quality/comments/extract.cjs"])["scripts/quality/comments/extract.cjs"])


class Extract(unittest.TestCase):
    def test_screen_text_is_not_a_comment(self):
        tsx = "const e = (\n  <p>\n    <code>// x</code> and <code>/* y */</code>\n    {/* z */}\n  </p>\n)\n"
        [comments] = ts_files([tsx], ".tsx", strip=False)
        self.assertEqual([tsx[s:e] for s, e in comments], ["/* z */"])

    def test_asi_line_breaks_are_code(self):
        self.assertFalse(same_ts_code("function f(x) {\n  return // c\n  x\n}\n", "function f(x) {\n  return x\n}\n"))
        self.assertFalse(same_ts_code("function* g(x) {\n  yield /*\n */ x\n}\n", "function* g(x) {\n  yield x\n}\n"))
        self.assertFalse(same_ts_code("a\n++b\n", "a++\nb\n"))
        self.assertFalse(same_ts_code("a\n--b\n", "a--\nb\n"))

    def test_a_comment_next_to_return_is_only_a_comment(self):
        self.assertTrue(same_ts_code("function f(x) {\n  return /* c */ x // d\n}\n", "function f(x) {\n  return x\n}\n"))
        self.assertTrue(same_ts_code("function f(x) {\n  // c\n  return (\n    x\n  )\n}\n", "function f(x) {\n  return (\n    x\n  )\n}\n"))

    def test_jsx_text_keeps_the_spaces_react_renders(self):
        self.assertFalse(same_ts_code("const e = <p>a <b>x</b></p>\n", "const e = <p>a<b>x</b></p>\n", ".tsx"))
        self.assertFalse(same_ts_code("const e = <p>\n  a\n  b\n</p>\n", "const e = <p>\n  ab\n</p>\n", ".tsx"))
        self.assertTrue(same_ts_code("const e = <p>\n    a\n  b  \n</p>\n", "const e = <p>\n  a\n  b\n</p>\n", ".tsx"))

    def test_a_removed_jsx_comment_is_only_a_comment(self):
        self.assertTrue(same_ts_code("const e = <p>\n  {/* c */}\n  Text\n</p>\n", "const e = <p>\n  Text\n</p>\n", ".tsx"))
        self.assertTrue(same_ts_code("const e = <p>foo {/* c */} bar</p>\n", "const e = <p>foo  bar</p>\n", ".tsx"))
        a = "const e = <p>\n  Text\n  {/* c */}\n  more\n</p>\n"
        self.assertFalse(same_ts_code(a, "const e = <p>\n  Text\n  more\n</p>\n", ".tsx"))


class Verify(unittest.TestCase):
    def test_docstring_removal_keeps_the_ast(self):
        a = 'def f():\n    """Doc."""\n    return 1\n'
        b = "def f():\n    return 1\n"
        self.assertEqual(C.stripped_code("a.py", a), C.stripped_code("a.py", b))

    def test_a_body_left_with_ellipsis(self):
        a = 'class P:\n    def f(self):\n        """Doc."""\n'
        b = "class P:\n    def f(self):\n        ...\n"
        self.assertEqual(C.stripped_code("a.py", a), C.stripped_code("a.py", b))

    def test_code_change_is_seen(self):
        self.assertNotEqual(C.stripped_code("a.sql", "select 1; -- x\n"), C.stripped_code("a.sql", "select 2;\n"))

    def test_indentation_and_line_breaks_are_code(self):
        pairs = [
            ("a.yml", "a:\n  b: 1\n", "a:\nb: 1\n"),
            ("a.sh", "echo a\nrm -rf b\n", "echo a rm -rf b\n"),
            ("justfile", "x:\n    true\n", "x:\n  true\n"),
            ("a.sql", "select 1\n  from t;\n", "select 1 from t;\n"),
            ("a.css", "a {\n  color: red;\n}\n", "a { color: red; }\n"),
        ]
        for path, a, b in pairs:
            with self.subTest(path=path):
                self.assertNotEqual(C.stripped_code(path, a), C.stripped_code(path, b))

    def test_comments_trailing_spaces_and_blank_lines_are_not_code(self):
        pairs = [
            ("a.yml", "# a\n\nx: 1  # b\n\n\ny: 2   \n", "x: 1\ny: 2\n"),
            ("a.sql", "-- a\nselect 1; /* b\n c */\nselect 2;\n", "select 1;\nselect 2;\n"),
            ("a.css", "/* a */\na {\n  color: red; /* b */\n}\n", "a {\n  color: red;\n}\n"),
            (".env.example", "# a\nX=1 # b\n", "X=1\n"),
        ]
        for path, a, b in pairs:
            with self.subTest(path=path):
                self.assertEqual(C.stripped_code(path, a), C.stripped_code(path, b))

    def test_a_dollar_body_is_code(self):
        a = "do $$\nbegin\n  -- a\n  perform 1;\nend\n$$;\n"
        self.assertNotEqual(C.stripped_code("a.sql", a), C.stripped_code("a.sql", a.replace("-- a", "-- b")))

    def test_a_comment_only_change_verifies(self):
        def change(repo):
            (repo / "a.sh").write_text("# b\ntrue\n", encoding="utf-8")
            (repo / "c.md").write_text("# d\n", encoding="utf-8")

        self.assertEqual(verify_after(change)[0], 0)

    def test_files_a_comment_change_cannot_touch_fail(self):
        def symlink(repo):
            (repo / "d.sh").unlink()
            (repo / "d.sh").symlink_to("a.sh")

        changes = {
            "new file": lambda repo: ((repo / "e.sh").write_text("true\n"), git(repo, "add", "e.sh")),
            "deleted file": lambda repo: (repo / "d.sh").unlink(),
            "renamed file": lambda repo: git(repo, "mv", "d.sh", "f.sh"),
            "the file type changed": symlink,
            "does not know the language": lambda repo: (repo / "b.json").write_text('{"a": 1}\n'),
        }
        for message, change in changes.items():
            with self.subTest(message=message):
                code, out = verify_after(change)
                self.assertEqual(code, 1)
                self.assertIn(message, out)


if __name__ == "__main__":
    unittest.main()
