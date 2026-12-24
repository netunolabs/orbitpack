# Releasing

Nobody makes a release by hand. Merging a pull request with a title that releases ([which ones](CONTRIBUTING.md#title-and-description)) is enough.

## How a release happens

Every push to `main` runs [`ci.yml`](.github/workflows/ci.yml), and so does every push to `next`, which releases [prereleases](#prereleases). When all the checks pass:

1. **`release`**: semantic-release reads the commits since the last tag and creates the tag `vX.Y.Z` and its GitHub Release. The job then makes `orbitpack-X.Y.Z.tgz`. Without a commit that releases, it ends here.
2. **`npm`** publishes that file. npm trusts this workflow, so the repository has no npm token. The package gets a provenance statement.
3. **`homebrew`** starts the update of [netunolabs/homebrew-tap](https://github.com/netunolabs/homebrew-tap) and waits for it. The tap takes the version from npm, checks its provenance, tests the formula on macOS and Linux, and commits it.

`package.json` stays at `0.0.0` in the repository. Only the tarball has the real version.

A breaking change is a minor version while orbitpack is in 0.x. For 1.0.0, change `"release": "minor"` to `"major"` in the `breaking` rule of [`.releaserc.json`](.releaserc.json), and merge a breaking change.

`just release-dry-run` shows the version and the notes that the commits of the current branch would give. Push the branch first. It needs a `GITHUB_TOKEN` and Node 26.13 or newer.

## Prereleases

A new format can ship as a prerelease first, so that a tool tries it before the format is final. Pull requests that target the `next` branch release `X.Y.Z-next.N`:

1. Create `next` from `main` once: `git push origin main:next`. It has the same rules as `main`.
2. Merge pull requests into `next`. Each one that releases publishes `X.Y.Z-next.N` on npm with the `next` tag, so `npm install orbitpack` still gets the last stable version, and `npm install orbitpack@next` the prerelease. Homebrew gets only stable versions.
3. To release the stable version, open a pull request from `next` to `main`. Its title decides the version, as for any other pull request.

A prerelease is final like any other version. While the format is a prerelease, its rules can still change in the next `-next.N`; once it reaches `main`, they cannot.

## Checking a release

```sh
npm view orbitpack version
npx --yes orbitpack@0.1.0 --version
npm view orbitpack@0.1.0 dist.attestations.url
just update-tap 0.1.0
```

In order: the version on npm, a real install, the provenance (nothing is printed when it is missing), and the version in the tap. The last command also starts the update when the tap does not have it.

## When a job fails

Re-run the failed jobs from the page of the run, or with `gh run rerun <run-id> --failed`. Every job can run again: it finds what the last attempt did and continues from there.

| What failed | What to do |
| --- | --- |
| A check, before `release` | Nothing was released. Fix it in a new pull request: the next push releases both changes |
| `release` | Re-run it. When the tag is already there, the job creates the GitHub Release if it is missing and makes the tarball again. When `main` has a newer commit and there is no tag, the run of that commit releases both |
| `npm`: "orbitpack is not on npm yet" | Do the [first publish](#first-publish), then re-run |
| `npm`: npm refuses the login or the permission | The [permission](#first-publish) is missing or has expired. Create it again, then re-run |
| `npm`: the tarball is not found | Re-run all the jobs. `release` finds the tag and uploads the file again |
| `npm`: a newer version is already there | Leave it. The newer version has the same changes |
| `homebrew` | Check that `npm view orbitpack version` shows the version, because npm can hold it for review. Then run `just update-tap X.Y.Z`, which uses your own login, and see the [runs of the tap](https://github.com/netunolabs/homebrew-tap/actions). If the job had a warning about the token, [create it again](#the-token-for-the-tap) |

A released version is final: its tag, its GitHub Release and its npm package cannot be replaced. When one is broken, merge a fix and warn the people who use it:

```sh
npm deprecate orbitpack@0.1.0 "Use 0.1.1: build fails on Windows"
```

## Setting up, once

In this order. The commands need the rights of an owner of the repositories and of the npm package.

1. **The repository.** Create the public repository `netunolabs/orbitpack`. The first commit of `main` has the tag `v0.0.0`, which is where the versions start: `git push --atomic origin main v0.0.0`.
2. **The repository settings.** `just github-settings` sets the merges, the rulesets, the Actions permissions, the `npm` and `homebrew` environments and the security features. Run it again after a change in [`.github/rulesets/`](.github/rulesets) or in the script. Its last step, CodeQL, needs the code on `main`: until the first merge it fails there, with the rest already applied. Run it once more after that merge.
3. **The tap.** Create the public repository `netunolabs/homebrew-tap`, push its content, and protect `main` from a clone of it: `gh api -X POST repos/netunolabs/homebrew-tap/rulesets --input .github/rulesets/main.json`.
4. **The token.** Create [the token for the tap](#the-token-for-the-tap).
5. **npm.** Do the [first publish](#first-publish), from the branch that has the code.
6. **The first release, within 2 days of step 5.** Merge a pull request with a `feat:` title. It releases 0.1.0.

### The token for the tap

The `homebrew` job needs a token that can start a workflow in another repository. It cannot write to the tap: if it leaks, the worst that someone can do is start, stop or disable workflows there.

1. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) with `netunolabs` as the resource owner, only the repository `homebrew-tap`, and the permission **Actions: read and write**.
2. Save it in the `homebrew` environment. The command asks for the value:

```sh
gh secret set HOMEBREW_TAP_TOKEN --env homebrew --repo netunolabs/orbitpack
```

The token expires, and GitHub sends an email before that. Without it, the release still reaches npm, and the job warns and waits: run `just update-tap X.Y.Z`. The tap also looks at npm on a schedule, but GitHub can run that many hours late.

### First publish

npm only accepts a trusted workflow for a package that exists, so a person publishes `0.0.0`. It needs an npm account with two-factor authentication, and a clean working tree.

```sh
npm login
just first-publish --dry-run
just first-publish
```

The command asks before it publishes, waits until npm shows the version, and then lets `ci.yml` publish the next ones.

That permission expires when `ci.yml` does not publish a version within 2 days. npm keeps the expired one, so remove it before you create another. `just first-publish` skips the version that is already there:

```sh
npm trust list orbitpack
npm trust revoke orbitpack --id=<trust-id>
just first-publish
```
