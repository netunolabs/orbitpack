# Security policy

## Reporting a vulnerability

Please don't open a public issue. Use GitHub's private form: [report a vulnerability](https://github.com/netunolabs/orbitpack/security/advisories/new). Only the maintainers see the report, and we reply there.

Tell us the version, how to reproduce the problem and what an attacker gains. Attach the pack, or a script that makes it.

## What is in scope

orbitpack opens files from people you may not know, so a hostile `.pack` file or folder must never make it:

- write anything other than the output of `build`;
- read a file outside the pack;
- hang, or use much more memory than the [limits](README.md#limits) suggest;
- run something;
- lie about the result: accept a pack that breaks [SPEC.md](SPEC.md), show different content from what the file has, or send commands to your terminal or CI log.

A problem in how we publish the npm package or the Homebrew formula is also in scope.

## What is not

- What a prompt says. A valid pack can have a harmful prompt: read [what valid does not mean](README.md#what-valid-does-not-mean).
- Who made a pack. The format has no signatures.
- What another tool does with a pack after orbitpack reads it. Report it to that tool.
- A folder that another process changes while orbitpack reads it. Whoever can do that can also change the pack.

## Supported versions

Only the latest release gets security fixes.
