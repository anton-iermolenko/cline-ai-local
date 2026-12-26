# Klynt builds and deployment

Both clients are built from the clean primary `local-main` checkout using the same committed SDK source. Develop and validate changes in temporary feature worktrees as described in [`LOCAL_DEVELOPMENT.md`](../LOCAL_DEVELOPMENT.md).

## Release identity

[`release.json`](release.json) owns the fork version, display name and description. Use `year.month.release`, with no leading zeroes: `2026.10.1`, `2026.10.2`, then `2026.11.1`. Increment for each new release, whether it includes fork fixes, an upstream merge, or both. Both clients receive the same release number. Core's package version remains its upstream SDK version.

Upstream merges do not automatically create a fork release. Integrate, validate, choose the release number and commit. Push an annotated tag `fork/<version>` on that source commit to let GitHub Actions build, verify and publish both clients. A duplicate workstation package build is optional. Never move an existing release tag or reuse its version for another source commit. Rebuilds of the same tagged source must still retain their own artifact hashes and build time.

Klynt source manifests carry Klynt display names, descriptions and repository metadata. The release helper temporarily stamps the version and release metadata from `release.json` during the build, and restores their exact original bytes on success, compiler failure or a handled interruption. The CLI package name `@cline/cli` remains for compatibility while the executable and command are `klynt`. Klynt VSIX builds use the fixed identity **`aiermolenko.klynt`** (publisher `aiermolenko`, package `klynt`), with separate command, view and VS Code configuration namespaces. Callback URIs and walkthrough links derive from the active manifest identity.

The new VSIX installs separately from upstream `saoudrizwan.claude-dev` and earlier fork builds that reused that ID. VS Code global/workspace extension storage and secrets belong to the new identity; they are not automatically copied. Carry over the settings you need before uninstalling the old extension. The notification setting is now `klynt.pushNotifications.responseCompleted`. CLI/SDK data still uses the existing shared Cline directory, so a separate extension ID does not create an independent SDK history or provider store. Installing, migrating data and uninstalling the old extension remain manual steps.

Do not edit source concurrently with a release build. The helper locks out a second release build in the same checkout. A forced process kill or machine shutdown cannot run cleanup; if that happens, review and restore the two package manifests and extension README before trying again.

## Hosted release packaging

The **Klynt GitHub Release** workflow is the normal release packager. After source validation, push integrated `local-main` and its annotated `fork/<version>` tag to `fork`. Actions waits for successful SDK/CLI Linux/Windows checks, extension unit/integration tests and extension end-to-end tests for that exact commit on `local-main` (or an explicit manual retry on the tag). It reuses those results instead of launching a duplicate test matrix. Missing, failed or cancelled checks block publication. After validation passes, packaging fetches only the release tag, `local-main` ancestry and upstream `main`, runs the release helper tests, builds and type-checks both clients, verifies their identity and hashes, and publishes the CLI archive, VSIX, SearXNG plugin and checksums to GitHub Releases. Publication is automatic after verification. Hand off the run URL while it builds; inspect failures or verify published artifacts when the run has completed.

## Optional workstation packaging

Requirements: Linux, Bun 1.4.2, Node >=22, Python 3 and Git. Inspect and validate the planned identity without building:

```sh
python3 local/release.py check
```

`check` prints the provenance record plus an `identity` block (Klynt display name, version, repository URL, `aiermolenko.klynt` extension ID, CLI command `klynt`, expected `klynt-ai-local-*`/`klynt-searxng-*` artifact names) and a `packaging` block that verifies the kept workflows, absence of retired upstream workflows/paths, bun-only lockfile policy, and the `protobufjs` 7.6.6 pins. `build` runs the same checks before compiling.

Build from a clean, committed primary `local-main`:

```sh
bash local/build-wsl.sh
```

The helper installs locked dependencies before stamping, builds the SDK once, type-checks both clients, compiles and smoke-tests the native CLI with isolated Hub state, builds the CLI bundle and extension, writes provenance, then packages the VSIX. It checks the installed version fields inside the artifacts, preserved extension identity, fork README/banner and shared runtime fingerprint, and records SHA-256 hashes.

Artifacts:

- Native CLI: `apps/cli/dist/cli-linux-<architecture>/`.
- CLI bundle: `apps/cli/dist/index.js`, with its copied plugin runtime; smoke-tested with Bun, matching the repository CLI runner.
- Extension: `apps/vscode/dist/klynt-ai-local-<version>.vsix`.
- Build receipt: `apps/vscode/dist/release-artifacts.json`.
- GitHub assets: `dist/klynt-release/<version>/` contains the native CLI archive, matching VSIX, optional SearXNG plugin archive and `SHA256SUMS`.

For a SearXNG-only release compatible with the current CLI, append a plugin
revision to the fork version and build it from clean `local-main`:

```sh
python3 local/release.py searxng --plugin-version 2026.11.2.1
```

Test the archive with the CLI version recorded in its provenance, then push an
annotated `searxng/<plugin-version>` tag. The fork's release workflow publishes
the plugin archive and its SHA-256 for use in the tap.

Matching `source-provenance.json` files accompany both clients and are included inside the VSIX. They record the fork version and source/tree identity, the latest common ancestor with upstream `origin/main`, original upstream manifest versions, build time and Core runtime fingerprint. Provenance contains no workstation paths or credentials. Build artifacts and dependencies remain untracked.

After source validation, tag the exact integrated commit for hosted packaging, for example:

```sh
git tag -a fork/2026.10.1 -m "Klynt 2026.10.1"
```

For an explicitly requested local testing iteration at the current version, use
`bash local/build-wsl.sh --development`. This permits new committed source after
the version was tagged, records `developmentBuild: true` with the exact source
commit and fresh artifact hashes, and leaves the existing tag untouched. Do not
tag these testing iterations; increment the version for the next release.

Push the integrated `local-main` branch and the annotated release tag to the fork. The fork's GitHub Actions release workflow rebuilds that source on Linux amd64, verifies both clients, and uploads the CLI archive, VSIX and SHA-256 checksums to GitHub Releases. The Linux amd64 CLI uses Bun's baseline x64 target. The archive includes the executable, version metadata, license and source provenance.

Release attempts for the same tag are serialized; pushing newer branch work does not automatically cancel a packaging job. If branch validation was superseded, manually rerun the required workflows on the exact release tag before retrying publication.

If publication fails before a release is created, retry **Klynt GitHub Release** with its manual trigger on `local-main`, supplying the existing annotated tag as `release_tag`. The workflow checks out and verifies that exact tagged source; it does not move the tag. Publication reads the tag annotation into a notes file so the GitHub CLI can use it with an explicit repository.

Install the released CLI on Linux amd64 through the [Homebrew tap](https://github.com/anton-iermolenko/homebrew-repack).

```sh
brew install anton-iermolenko/repack/klynt
brew upgrade anton-iermolenko/repack/klynt
```

The launcher and command are `klynt`. Install or replace the matching extension with **Install from VSIX**.

## Verify and deploy

`verify-binary.py` exercises an isolated local mock API. Its optional `--live` mode reads the configured provider and sends real inference; use it only when a live check is intended.

```sh
python3 local/verify-binary.py apps/cli/dist/cli-linux-x64/bin/klynt
sudo bash local/deploy-wsl.sh
```

Deployment checks the source commit and matching fork release in provenance, copies the CLI package into `/opt/klynt-local/releases/`, selects it atomically through `/opt/klynt-local/current`, and installs a launcher with automatic updates disabled. Previous releases are retained. It does not restart active clients or the shared Hub. Activate a new Hub after active work has finished; select the prior release to roll back.

Install the matching VSIX into the intended editor host, keep marketplace updates disabled for this local build, and reload the editor after active work has finished. Model profiles, provider endpoints, notification settings and saved transcripts belong in user state, not source commits.

## Retired upstream packaging (R12)

The Klynt fork is local-only and no longer publishes to npm, the VS Code
Marketplace, Open VSX, JetBrains or desktop app stores. The following upstream
publish/test build steps were retired in R12 and are checked absent by
`python3 local/release.py check`:

- Workflows: `cli-publish.yml`, `sdk-publish.yml`, `desktop-publish.yml`,
  `ext-jb-test-integration.yml`, `ext-vscode-ab-package.yml`,
  `ext-vscode-publish*.yml` and the upstream repo janitors (`repo-*.yml`). Kept
  workflows are `klynt-github-release.yml`, `sdk-test.yml`,
  `ext-vscode-test.yml`, `ext-vscode-test-e2e.yml` and `desktop-test.yml`; their
  repository guards point at `anton-iermolenko/klynt-ai-local` and the upstream
  `cline/cline` guard conditions were removed.
- Build scripts: VS Code marketplace publish/nightly/report-issue scripts and
  `README.marketplace.md`, the cloud-session repro script and cloud vitest
  config (`test:cloud`), CLI `publish:npm` (`publish-npm.ts`), SDK
  `scripts/release.ts`/`scripts/version.ts` (root `release`/`version` scripts),
  the Windows CLI signing composite action, the upstream PR coverage/qlty
  upload scripts and the obsolete `CLINE_ROLLOUT_VARIANT` esbuild define.
- `apps/vscode-rollout` (upstream A/B extension loader) was removed; no runtime
  or release path referenced it.

**D9 standalone runtime lockfile decision: bun-only, lockfile dropped.**
`apps/vscode/standalone/runtime-files/package-lock.json` was removed in R14 and
is not reintroduced. `apps/vscode/scripts/package-standalone.mjs` resolves the
standalone runtime from `apps/vscode/standalone/runtime-files/package.json` with
`bun install` into `dist-standalone`, and `protobufjs` is pinned to `7.6.6` in
the root overrides and the standalone manifest. Evidence: the standalone build
and core startup were verified with no npm lockfile present, and `release.py
check` fails if any `package-lock.json`/`npm-shrinkwrap.json` is tracked.

## Local improvements

The fork retains native local providers and measured counting, per-model settings, bounded compaction and overflow recovery, resumed sessions and stable compacted prefixes, paged web evidence, a native editor, checkpoint/Undo lineage, reasoning previews, verified waits, shutdown logging guards and response-completion notification preferences. Feature branches remain available for review and upstream preparation; equivalent upstream changes can replace local patches as they arrive.
