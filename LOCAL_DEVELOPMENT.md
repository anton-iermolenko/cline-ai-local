# Shared local integration

The primary checkout on `local-main` is the source of truth for the CLI, VS Code extension and shared SDK. Individual fixes stay on branches in the same repository. Installed packages and build caches are outputs of this source.

## Develop and integrate

Start from a clean primary checkout and create a temporary worktree:

```sh
git switch local-main
git worktree add -b fix/topic ../cline-topic local-main
cd ../cline-topic/sdk
bun install --frozen-lockfile
```

Build the SDK before tests that consume its exports. Run focused tests and type checks for the changed surfaces, with isolated data and hub discovery for executable smoke tests. Review every staged change and commit message for credentials, personal paths, private hosts and saved transcripts. Run `gitleaks git --pre-commit --staged --redact`. New commits use the repository-local identity documented in `AGENTS.md`.

On a workstation, run suites with `CLINE_DIR` pointing to a fresh temporary directory, and use bounded worker counts appropriate to the host. Keep the temporary state until all test processes have stopped. In-memory Hub discovery alone does not isolate session, SQLite, provider, or plugin state; fixtures that start real runtime services must isolate those stores too.

Once the feature is committed and verified, integrate it from the primary checkout:

```sh
git switch local-main
git merge --no-ff fix/topic
git worktree remove ../cline-topic
```

Retain active work branches for review. Prune obsolete branches after integration into `local-main`. Do not force-remove a worktree containing uncommitted or needed ignored files. Preserve that material before cleanup. Avoid committing per-machine release metadata, helper configuration, credentials, binaries or generated dependencies.

## Fork GitHub Actions

Keep `sdk-test`, `ext-vscode-test`, `ext-vscode-test-e2e`, and `desktop-test`
enabled. SDK/CLI and extension suites run for their source, shared build scripts,
dependency, release-helper and workflow changes; documentation-only pushes skip
these builds. PR change detection and manual test runs remain available.

Active actions use verified, immutable Node 24-based action commits. Bun stays
pinned to 1.4.2. SDK tests run on Linux and Windows with Node 24; release packaging
retains Node 22 as the supported build baseline. Update action pins from official
releases and check their `action.yml` runtimes rather than changing `node-version`
to suppress action-runtime warnings.

For this CLI/VSIX fork, full desktop UI/sidecar and npm package publishing-contract
checks are optional via `sdk-test`'s `full_upstream_checks` manual input. The Windows
standalone CLI plugin-resource test, SDK/CLI/Hub tests, SQLite smoke test and terminal
end-to-end tests remain required. `desktop-test` stays available manually in the
fork; upstream retains automatic desktop installer checks. Qlty uploads remain
upstream-only; fork coverage artifacts remain available on GitHub.

The test workflows share the `ci-quiet-period` GitHub environment. Configure its
**Wait timer** in repository **Settings > Environments** to choose the quiet
period in whole minutes; zero removes the delay. GitHub holds each workflow's
initial job before assigning a runner, and downstream build/test jobs wait on
that initial job. Both independent desktop test jobs use the same wait timer.
No deployment record is created. New runs cancel older runs of the same workflow
on the same branch or PR, restarting the wait for the new run. Manual and reusable
test runs also respect this environment. Configure the environment in each fork;
its timer is a repository setting, not stored in Git.

Disable all upstream publishing workflows (including `ext-vscode-ab-package` and any
older `ui-publish` entry) and `ext-jb-test-integration` in the fork's GitHub
Actions settings. Retain the upstream workflow files for future merges; disabling
a workflow is a repository setting, not a source-code deletion. Recheck this
policy when upstream adds or renames a workflow. Accessible issue/PR maintenance
workflows remain enabled independently of CI.

Keep the fork-specific **AI Local GitHub Release** workflow enabled on
`anton-iermolenko/klynt-ai-local`. It publishes CLI and VSIX assets to GitHub
Releases when an annotated fork release tag is pushed. Release validation reuses
successful SDK, extension unit/integration and extension end-to-end runs for the
exact tagged commit instead of starting another matrix. Failed, cancelled or
missing checks block publication. Release retries are serialized per tag.

Keep only `local-main` and active work branches in the fork. Upstream development
branches belong to the `origin` remote, not copied fork heads. Push `local-main`
explicitly and prune integrated work branches. Release checkout fetches only the
release tag, `local-main` ancestry and upstream `main`; it never fetches all heads.

## Native local model settings

All Local-Only providers keep Default, Profile 1 and Compaction (Non-Thinking) independently for each
server/model. Configure profiles in VS Code. In CLI `/model`, each native model
row shows `D P1 C` with the selected profile in brackets. Tab cycles the
highlighted model's profile, Enter applies it and Escape discards the draft.
Use Shift+Tab to select the provider row. Providers outside the Local-Only list retain Tab for provider
selection. A profile's first use copies that model's Default settings; a model
needs a known maximum context size before a profile can be activated.

CLI footers, model selectors and settings show model IDs. Native CLI and VS Code footers append the selected local slot as `(D)`, `(P1)` or `(C)`. C is the Compaction (Non-Thinking) profile, stored under the existing `p2` identifier. It is applied automatically for compaction without changing chat selection. Its thinking controls are locked off even when selected for chat. The profile belongs to the selected server/model; it is not inferred from the model name.

Token cost estimates are editable in native provider settings, in USD per million
tokens. Prices belong to the provider/model and apply across its three profiles.
Explicit prices use normal text; inherited values use grey italics. A missing
price is unset; an explicit zero is a zero-cost estimate. Clearing a field removes
only that price override, preserving the other model metadata. These estimates
use the shared model registry for both clients.

The focused terminal keyboard test runs without starting a CLI session or Hub:

```sh
cd apps/cli
bun test src/tests/model-selector-profiles.test.tsx
```

## Build the clients from one source

For a release, push validated `local-main` and its annotated `fork/<version>` tag. The **AI Local GitHub Release** workflow builds, verifies and publishes both clients from that exact commit. Workstation packaging is optional; use the shared fork release helper when local artifacts are needed:

```sh
python3 local/release.py check
bash local/build-wsl.sh
```

`local/release.json` owns the shared CLI/extension fork version and branding.
Upstream package versions remain unchanged in committed source; the helper stamps
both clients during the build and restores the original manifests afterwards.
It records source/upstream commits, original upstream versions, runtime identity
and artifact hashes, and includes the fork introduction in the VSIX. See
[`local/README.md`](local/README.md) for release numbering, tagging and deployment.

Do not edit source concurrently with a workstation release build. Validate source
before tagging `fork/<version>`; hosted packaging verifies artifacts before publication. Keep runtime configuration and per-machine state outside
source commits. Deploy verified packages without interrupting active sessions,
and retain the prior installed release for rollback.

## Remotes

`origin` points to the upstream Cline repository. `fork` points to the personal GitHub fork and is the default push destination. Local consolidation does not publish any branch automatically. Review the entire branch diff and its history before publishing, including older retained commits.
