# orbitpack. `just` lists the commands.

# A non-interactive shell does not load nvm: use the highest v26 installed.
export PATH := `if command -v node >/dev/null 2>&1 && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ]; then printf %s "$PATH"; else d=$(ls -d "$HOME"/.nvm/versions/node/v26.* 2>/dev/null | sort -V | tail -1); printf %s "${d:+$d/bin:}$PATH"; fi`

_default:
    @just --justfile {{ source_file() }} --list --unsorted

# Installs the dependencies from the lockfile.
install:
    pnpm install --frozen-lockfile

# Runs the CLI from the source: `just run validate examples/valid/marketing`.
[positional-arguments]
run *args: build
    node dist/cli/main.js "$@"

# The correctness gate: what must pass before a merge.
check: lint typecheck test test-e2e check-package
    @echo "[check] ok"

# Lint and formatting (Biome), without changing anything. This is what the CI runs.
lint: _deps
    pnpm exec biome ci .

# Fixes what Biome can fix: formatting, imports, safe fixes.
format: _deps
    pnpm exec biome check --write .

typecheck: _deps
    pnpm exec tsc --noEmit

# Compiles src/ into dist/.
build: _deps
    rm -rf dist
    pnpm exec tsc -p tsconfig.build.json

# The unit tests, with coverage. `just test tar` filters.
[positional-arguments]
test *filters: _deps
    pnpm exec vitest run --project unit --coverage "$@"

# The built CLI in a child process, on the packs in examples/ and on hostile files.
[positional-arguments]
test-e2e *filters: build
    pnpm exec vitest run --project e2e "$@"

# What npm would receive: exports, types and files.
check-package: build
    pnpm exec publint --strict

# The quality gate: size, complexity, dead code, layers and the house rules.
quality: _deps
    bash scripts/quality/check.sh

[doc("The comment rule from CLAUDE.md, with the tests of the lint: `just comments [files]`")]
[positional-arguments]
comments *files: _deps
    python3 -B -m unittest -q scripts/quality/comments/test_comments.py
    python3 -B scripts/quality/comments/comments.py "$@"

# Moderate or worse vulnerabilities in what the package installs.
audit: _deps
    pnpm audit --prod --audit-level moderate

# Installs only if node_modules is missing or older than the lockfile.
[private]
_deps:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ ! -d node_modules ] || [ pnpm-lock.yaml -nt node_modules/.modules.yaml ]; then
      pnpm install --frozen-lockfile
    fi
