# CLI Distribution

Klynt ships a compiled `klynt` CLI for Linux (amd64/arm64) through the release
helper in [`local/release.py`](../../local/release.py) and GitHub Releases. The
upstream npm publishing flow (`publish-npm.ts`, `.github/workflows/cli-publish.yml`)
was retired in R12; do not publish `@cline/cli` or its generated platform
packages to npm.

## Build outputs

- Node bundle: `apps/cli/dist/index.js` (built by `bun -F @cline/cli build`).
- Native binary: `apps/cli/dist/cli-linux-<arch>/bin/klynt` (built by
  `apps/cli/script/build.ts --single --skip-install --skip-sdk-build`).
- Release archive: `dist/klynt-release/<version>/klynt-ai-local-<version>-linux-amd64.tar.gz`
  plus the matching VSIX, optional SearXNG plugin archive and `SHA256SUMS`.

## Why compiled binaries?

The CLI depends on OpenTUI (`@opentui/core`), which uses `bun:ffi` to call a
native Zig binary for terminal rendering. Node.js does not support `bun:ffi`, and
a plain JS bundle would require Bun at runtime. `bun build --compile` embeds the
Bun runtime, so the Linux release binary needs nothing pre-installed.

## Build and release

From a clean, committed `local-main` checkout:

```sh
python3 local/release.py check
bash local/build-wsl.sh
```

`local/release.py` stamps the release identity from `local/release.json`, builds
both clients from the same SDK source, verifies the `klynt` executable, VSIX
identity, third-party notices and provenance, and writes the GitHub release
assets. See [`local/README.md`](../../local/README.md) for the full workflow.

## Native platform binaries

`apps/cli/script/build.ts` can still cross-compile native platform bundles for
local testing (`bun run build:platforms`), but those generated packages are not
published.

## Windows code signing

The upstream Authenticode signing action and publish workflow were removed in
R12; local builds are unsigned.
