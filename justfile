# orbitpack. `just` lists the commands.

# A non-interactive shell does not load nvm: use the highest v26 installed.
# On Windows the sh of Git would change the form of PATH, so it stays as it is.
export PATH := if os() == "windows" { env("PATH") } else { `if command -v node >/dev/null 2>&1 && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ]; then printf %s "$PATH"; else d=$(ls -d "$HOME"/.nvm/versions/node/v26.* 2>/dev/null | sort -V | tail -1); printf %s "${d:+$d/bin:}$PATH"; fi` }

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

# The unit and e2e tests without coverage: what the CI runs on each system and version of Node.
test-all: build
    pnpm exec vitest run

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

# The actionlint image, which already has shellcheck, by version and digest.
actionlint_image := "rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667"

# Files go by name, new ones included: in an empty folder, actionlint would
# pass without checking anything.
[doc("The workflows with actionlint and the .sh files with shellcheck, in Docker")]
ci-lint:
    docker run --rm -v "$PWD:/repo:ro" -w /repo {{ actionlint_image }} $(git ls-files --cached --others --exclude-standard '.github/workflows/*.yml')
    docker run --rm -v "$PWD:/repo:ro" -w /repo --entrypoint shellcheck {{ actionlint_image }} -S warning $(git ls-files --cached --others --exclude-standard '*.sh')

# The gitleaks image, by version and digest: a tag can be moved.
gitleaks_image := "zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f"

[doc("Secrets in the commits, with gitleaks in Docker: `just secrets-scan [<base> <head>]`")]
secrets-scan base="" head="":
    #!/usr/bin/env bash
    set -euo pipefail
    base={{ quote(base) }}
    head={{ quote(head) }}
    here=$(git rev-parse --show-toplevel)
    # In a worktree, .git is a file that points to the main repository.
    common=$(git rev-parse --path-format=absolute --git-common-dir)
    if [[ -n "$base" ]]; then
      range=("--log-opts=$base..$head")
      expected=$(git rev-list --count "$base..$head")
    else
      range=()
      expected=$(git rev-list --count --all)
    fi
    if [[ "$expected" == 0 ]]; then
      echo "[secrets] no commits to scan"
      exit 0
    fi
    log=$(mktemp)
    trap 'rm -f "$log"' EXIT
    set +e
    docker run --rm \
      -v "${here}:${here}:ro" -v "${common}:${common}:ro" -w "${here}" \
      -e GIT_CONFIG_COUNT=1 -e GIT_CONFIG_KEY_0=safe.directory -e GIT_CONFIG_VALUE_0='*' \
      {{ gitleaks_image }} git --redact --verbose --no-banner --config "${here}/.gitleaks.toml" \
      ${range[@]+"${range[@]}"} "${here}" 2>&1 | tee "$log"
    status=${PIPESTATUS[0]}
    set -e
    # If git fails in the container, gitleaks scans zero commits and exits with 0.
    plain=$(tr -d '\033' <"$log" | sed -E 's/\[[0-9;]*m//g')
    scanned=$(sed -nE 's/.* ([0-9]+) commits scanned.*/\1/p' <<<"$plain" | tail -n 1)
    if grep -q ' ERR ' <<<"$plain" || [[ "${scanned:-0}" == 0 ]]; then
      echo "[secrets] gitleaks did not scan the commits (expected: $expected)" >&2
      exit 1
    fi
    exit "$status"

# Makes orbitpack-<version>.tgz, the file that npm receives, and checks that it installs and runs.
pack version: build
    bash scripts/release/pack.sh {{ quote(version) }}

# Installs and tests the Homebrew formula with a tarball of `just pack`. Needs brew, and installs or upgrades its node.
test-formula tarball:
    bash scripts/release/test-formula.sh {{ quote(tarball) }}

# The next version and its notes if this branch, already pushed, were main. Needs GITHUB_TOKEN and Node 26.13.
release-dry-run: _deps
    pnpm exec semantic-release --dry-run --no-ci --branches "$(git branch --show-current)"

# The released version on HEAD, as `version=X.Y.Z`. Creates its GitHub Release if it is missing.
release-state:
    bash scripts/release/release-state.sh

# Starts the update of the Homebrew tap to a version that is on npm, and waits for it. Uses your gh login.
update-tap version:
    bash scripts/release/update-tap.sh {{ quote(version) }}

# Once, by a maintainer: publishes 0.0.0 on npm and lets ci.yml publish the next ones. `--dry-run` only shows it.
[positional-arguments]
first-publish *flags: build
    bash scripts/release/first-publish.sh "$@"

# Applies the settings of the GitHub repository: merges, rulesets, actions, environments and security.
github-settings:
    bash scripts/release/github-settings.sh

# Installs only if node_modules is missing or older than the lockfile.
[private]
_deps:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ ! -d node_modules ] || [ pnpm-lock.yaml -nt node_modules/.modules.yaml ]; then
      pnpm install --frozen-lockfile
    fi
