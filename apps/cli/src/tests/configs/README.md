# Test Fixture Configs

Each subdirectory here is a **CLI config directory** used by one or more test suites.
Tests point to a config via `clineEnv("<name>")` in `helpers/env.ts`.

## Available fixtures

| Directory | Purpose |
|-----------|---------|
| `default/` | Local OpenAI-compatible fixture used for CLI TUI/headless cassette tests. |
| `local-openai-compatible/` | Separate local OpenAI-compatible fixture for `--config`/history coverage. |
| `unauthenticated/` | Explicitly empty config (no provider or API keys) for onboarding/auth screens. |
| `removed-provider/` | Legacy saved `cline` provider state with no credentials; verifies removed-provider guidance. |

## Adding a new fixture

1. Create `configs/<name>/data/globalState.json` with the desired state.
2. Create `configs/<name>/data/settings/cline_mcp_settings.json` (can be `{ "mcpServers": {} }`).
3. For a configured local provider, add `data/settings/providers.json` with `lastUsedProvider` and `openai-compatible` settings including `baseUrl`, `model`, and `localInference.contextWindow`.
4. Reference it in tests with `clineEnv("<name>")`.

## Secrets

API keys and secrets should never be committed.
If you create authenticated fixtures locally, keep `data/secrets.json` untracked or fill it with mock data
