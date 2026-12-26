# Klynt CLI

Klynt is a local-first coding agent for the terminal. Connect the local model server you already run — Ollama, LM Studio, llama.cpp, vLLM, LiteLLM, or any OpenAI/Anthropic-compatible endpoint — and Klynt plans, edits, runs commands, and tracks changes without a sign-in step.

## Install

Install the `klynt` formula from the owner's Homebrew tap:

```sh
brew install anton-iermolenko/repack/klynt
```

## Quick start

Run interactively:

```sh
klynt
```

Run a single prompt:

```sh
klynt "Audit this package and propose fixes"
```

Run against a specific local endpoint:

```sh
klynt --provider openai-compatible --model local-model --key local-example-key "Summarize this repository"
```

See `klynt --help` for all root flags and subcommands. The full references are maintained in the repository:

- [CLI flags](../../docs/klynt/cli-flags.md)
- [Configuration](../../docs/klynt/configuration.md)

## Local providers

Klynt supports these provider ids: `ninfer-all` (alias `ninfer`), `qengine`, `seppia`, `omlx`, `vllm`, `llamacpp`, `ollama`, `lmstudio`, `litellm`, `openai-compatible` (alias `openai`), and `anthropic-compatible`. Configure a provider with `klynt auth` or edit `~/.cline/data/settings/providers.json`; settings and credentials stay on your machine.

## Development

Run from source with `bun run cli` from the repository root. See `LOCAL_DEVELOPMENT.md` and `local/README.md` for workstation build and test instructions.

## Credits and license

Klynt is based on Cline, originally created by Cline Bot Inc. and contributors. Cline remains available under its original license.

Klynt is licensed under the Apache License 2.0; see `LICENSE` and `NOTICE` at the repository root. Third-party notices are included with built artifacts as `THIRD_PARTY_NOTICES.txt`.
