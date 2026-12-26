# Klynt configuration

Klynt stores configuration and state as JSON files under the config directory. The default config directory is `~/.cline`; the default data directory is `~/.cline/data`. These locations are shared by the CLI, TUI, VS Code extension and local hub.

This reference is derived from the schemas at these source locations:

- `sdk/packages/core/src/services/global-settings.ts` — `global-settings.json`
- `sdk/packages/core/src/services/llms/provider-settings.ts` and `sdk/packages/core/src/types/provider-settings.ts` — `providers.json`
- `apps/vscode/src/shared/storage/state-keys.ts` — `globalState.json` and `secrets.json` storage keys
- `sdk/packages/core/src/extensions/mcp/config-loader.ts` — `cline_mcp_settings.json`

## Locations and precedence

Klynt resolves paths as follows:

1. Explicit per-file environment variables always win for their file: `CLINE_GLOBAL_SETTINGS_PATH` overrides `global-settings.json`; `CLINE_PROVIDER_SETTINGS_PATH` overrides `providers.json`; `CLINE_MCP_SETTINGS_PATH` overrides `cline_mcp_settings.json`.
2. CLI flags: `--config <path>` selects the config directory and takes precedence over `CLINE_DIR`; `--data-dir <path>` selects the data directory (overriding `CLINE_DATA_DIR` for that process) and enables sandbox mode, isolating local state at that path; `--hooks-dir <path>` sets `CLINE_HOOKS_DIR`.
3. Directory environment variables when no corresponding flag is given: `CLINE_DIR` sets the config directory (default `~/.cline`). `CLINE_DATA_DIR` sets the data directory (default `<config>/data`) unless `--data-dir` was passed.
4. Otherwise Klynt uses `~/.cline` and `~/.cline/data`.

Default file layout:

| File | Default path | Owner |
| --- | --- | --- |
| Global settings | `~/.cline/data/settings/global-settings.json` | CLI/TUI and shared SDK settings |
| Provider settings | `~/.cline/data/settings/providers.json` | CLI/TUI and SDK provider configuration |
| MCP settings | `~/.cline/data/settings/cline_mcp_settings.json` | CLI/TUI and VS Code extension |
| Extension/general state | `~/.cline/data/globalState.json` | VS Code extension/shared state layer |
| Secrets | `~/.cline/data/secrets.json` (mode `0600`) | VS Code extension/shared state layer |

`providers.json` and the MCP settings file are written atomically (temporary file plus rename) and are shared by concurrent Klynt processes; `providers.json` is written with mode `0600` where the filesystem supports POSIX permissions. An unreadable or schema-invalid `providers.json` is treated as an empty provider store, so keep a valid JSON object when editing by hand.

## Global settings (`global-settings.json`)

Schema: `GlobalSettingsSchema` in `sdk/packages/core/src/services/global-settings.ts`.

| Key | Type | Default | Validation and behavior |
| --- | --- | --- | --- |
| `autoUpdateEnabled` | boolean | `true` | Missing or invalid values fall back to `true`; always emitted when Klynt writes the file. |
| `localOnlyProviders` | boolean | omitted | Deprecated compatibility key from older installations. It is accepted and preserved on load, but it no longer gates or filters providers; the provider set is fixed to local providers. |
| `compactionStrategy` | `"basic"` or `"agentic"` | `"agentic"` when unset | Invalid values normalize to `"agentic"`. |
| `compactionEnabled` | boolean | omitted | `false` disables compaction while preserving the chosen `compactionStrategy`; `true` re-enables it. Invalid values are ignored. |
| `compaction` | object | omitted | Optional keys: `maxTargetTokens` (positive integer), `targetTokens` (positive integer, must be `<= maxTargetTokens` when both are present), `summaryTokens` (positive integer). An invalid block is discarded. |
| `planActMode` | `"plan"` or `"act"` | omitted | Invalid values are ignored. |
| `toolAutoApprove` | boolean | omitted | Global tool auto-approval preference; invalid values are ignored. |
| `tuiTheme` | string | omitted | Trimmed; empty or whitespace-only values are ignored. |
| `disabledTools` | string array | omitted | Values are trimmed, de-duplicated and sorted. `web_pages` disables `load_web_page`, `search_web_page`, `read_web_page_content`; `editor` disables `read_file`, `apply_draft`, `create_from_draft`, `draft_create`, `draft_append`, `draft_finalize`, `draft_discard`. |
| `webSearchProvider` | string | omitted | Must match `^[a-z][a-z0-9-]*$`. |
| `webPageProvider` | string | omitted | Must match `^[a-z][a-z0-9-]*$`. |
| `fileEditor` | object | omitted | Optional keys: `maxChars` (positive integer, maximum `16777216`), `draftChunkChars` (positive integer, maximum `16777216`), `advertiseLengthBounds` (boolean), `lockTimeoutMs` (positive integer, maximum `30000`). |
| `tools` | object | omitted | Per-model-tool settings. Only `web_search` is configurable: `{"tools":{"web_search":{"enabled":true}}}`; any other tool key fails schema validation. |
| `disabledPlugins` | string array | omitted | Plugin paths are trimmed, de-duplicated and sorted. |
| `disabledAgentPlugins` | string array | omitted | Agent plugin names are trimmed, de-duplicated and sorted. |

The top-level object strips unknown keys. If the file cannot be parsed, Klynt uses the defaults (`{"autoUpdateEnabled":true}`). Writes validate against the schema and throw when invalid values are supplied. The `webSearchProvider`/`webPageProvider` patterns and numeric bounds are enforced by the schema; a malformed value makes the file fail schema validation on load and fall back to defaults.

Example:

```json
{
  "autoUpdateEnabled": true,
  "compactionEnabled": true,
  "compactionStrategy": "agentic",
  "compaction": {
    "maxTargetTokens": 60000,
    "targetTokens": 30000
  },
  "planActMode": "act",
  "toolAutoApprove": true,
  "tuiTheme": "dark",
  "disabledTools": ["web_pages"],
  "tools": {
    "web_search": {
      "enabled": true
    }
  },
  "fileEditor": {
    "maxChars": 500000,
    "advertiseLengthBounds": true
  }
}
```

## Provider settings (`providers.json`)

Schema: `StoredProviderSettingsSchema` in `sdk/packages/core/src/types/provider-settings.ts`, using `ProviderSettingsSchema` and `LocalInferenceSettingsSchema`.

Top-level object:

| Key | Type | Required | Validation and behavior |
| --- | --- | --- | --- |
| `version` | number | yes | Must be the literal `1`. |
| `providers` | object | yes | Map of provider id to provider entry; may be `{}`. |
| `lastUsedProvider` | string | no | Non-empty provider id. |
| `modes` | object | no | Defaults to `{}`. Current key: `voiceInput` (`{"providerId": string, "modelId": string}`, both non-empty). |
| `repairs` | object | no | One-shot migration marker; optional boolean `bedrockProfile`. |

Each entry in `providers`:

| Key | Type | Required | Validation and behavior |
| --- | --- | --- | --- |
| `settings` | object | yes | Provider settings object (table below). |
| `updatedAt` | string | yes | ISO 8601 datetime string (for example `2026-01-15T12:00:00.000Z`). |
| `tokenSource` | `"manual"`, `"oauth"` or `"migration"` | no | Defaults to `"manual"` when omitted; written on save. |
| `localModelProfileSlots` | object | no | Map of profile key to `{"selected": "default" \| "p1" \| "p2", "p1"?: LocalInferenceSettings, "p2"?: LocalInferenceSettings}`. `selected` defaults to `"default"`; `p2` is the compaction profile. |
| `localModelProfiles` | object | no | Map of profile key to a `LocalInferenceSettings` object. |

### `settings` fields

| Field | Type | Validation |
| --- | --- | --- |
| `provider` | string | Required; matches `^[a-z0-9][a-z0-9-]*$` (case-insensitive). Canonical ids and aliases are listed in the provider table below. |
| `apiKey` | string | Optional credential. Leading/trailing whitespace and invisible control/format characters are stripped on save. |
| `auth` | object | Optional keys: `apiKey`, `accessToken`, `refreshToken`, `accountId`, `organizationId`, `organizationName`, `memberId` (strings) and `expiresAt` (positive integer); `metadata` is an object. |
| `model` | string | Optional model id. |
| `protocol` | enum | Optional: `"anthropic"`, `"gemini"`, `"openai-chat"`, `"openai-responses"`, `"openai-r1"`, `"ai-sdk"`. |
| `client` | enum | Optional: `"anthropic"`, `"ai-sdk"`, `"ai-sdk-community"`, `"openai"`, `"openai-compatible"`, `"openai-r1"`, `"gemini"`, `"bedrock"`, `"custom"`, `"fetch"`, `"vertex"`. |
| `routingProviderId` | string | Optional; same id pattern as `provider`. |
| `maxTokens` | integer | Optional; positive output-token limit. |
| `contextWindow` | integer | Optional; positive context-window limit. |
| `baseUrl` | string URL | Optional; must be a valid URL. Overrides the provider's default base URL. |
| `headers` | object | Optional map of header name to string value; values are stripped of invisible characters on save. |
| `timeout` | integer | Optional; positive request timeout in milliseconds. |
| `reasoning` | object | Optional keys: `enabled` (boolean), `effort` (`"none"`, `"minimal"`, `"low"`, `"medium"`, `"high"`, `"xhigh"`, `"max"`), `budgetTokens` (positive integer). |
| `region` | string | Optional region. |
| `apiLine` | enum | Optional: `"china"` or `"international"`. |
| `capabilities` | array | Optional subset of `"reasoning"`, `"prompt-cache"`, `"streaming"`, `"tools"`, `"vision"`, `"computer-use"`, `"oauth"`, `"popular"`. |
| `localInference` | object | Optional strict per-model local inference controls (details below). |
| `aws` | object | Optional compatibility block: `accessKey`, `secretKey`, `sessionToken`, `region`, `profile`, `authentication` (`"iam"`, `"api-key"`, `"apikey"`, `"profile"`), `usePromptCache`, `useCrossRegionInference`, `useGlobalInference`, `endpoint` (URL), `customModelBaseId`. |
| `gcp` | object | Optional compatibility block: `projectId`, `region`. |
| `azure` | object | Optional compatibility block: `apiVersion`, `useIdentity`. |
| `sap` | object | Optional compatibility block: `clientId`, `clientSecret`, `tokenUrl` (URL), `resourceGroup`, `deploymentId`, `useOrchestrationMode`, `api` (`"orchestration"`, `"foundation-models"`), `defaultSettings` (object). |
| `oca` | object | Optional compatibility block: `mode` (`"internal"`, `"external"`), `usePromptCache`. |
| `modelCatalog` | object | Optional keys: `loadLatestOnInit` (boolean), `loadPrivateOnAuth` (boolean), `url` (URL), `cacheTtlMs` (positive integer), `failOnError` (boolean). |

`localInference` is a strict object: unknown keys are rejected. Its optional fields are:

- `profileId`: `"default"`, `"p1"` or `"p2"`.
- `userOverrides`, `disabledOverrides`: arrays (maximum 32 entries) of override names: `"supportsVision"`, `"supportsTools"`, `"supportsReasoning"`, `"contextWindow"`, `"maxInputTokens"`, `"maxOutputTokens"`, `"temperature"`, `"topP"`, `"topK"`, `"minP"`, `"presencePenalty"`, `"frequencyPenalty"`, `"repeatPenalty"`, `"thinking"`, `"reasoningEffort"`, `"thinkingBudgetTokens"`, `"preserveThinking"`, `"useServerTokenCounter"`, `"reasoningFormat"`, `"thinkingBudgetField"`, `"compaction.bufferTokens"`, `"compaction.targetTokens"`, `"compaction.summaryTokens"`, `"compaction.maxTargetTokens"`, `"compaction.preserveRecentTokens"`.
- `serverDefaults`: `{"contextWindow"?: positive integer, "maxOutputTokens"?: positive integer}`.
- Capability booleans: `supportsVision`, `supportsTools`, `supportsReasoning`, `thinking`, `preserveThinking`, `useServerTokenCounter`, `inputTokenCounting`.
- Limits and sampling: `contextWindow`, `maxInputTokens`, `maxOutputTokens` (positive integers); `temperature` (`0`–`2`); `topP` and `minP` (`0`–`1`); `topK` (integer `>= 0`); `presencePenalty` and `frequencyPenalty` (`-2`–`2`); `repeatPenalty` (`> 0`).
- Reasoning: `reasoningFormat` (`"chat-template"`, `"thinking"`, `"reasoning-effort"`, `"reasoning-max-tokens"`, `"none"`); `thinkingBudgetField` (`"thinking_budget"`, `"thinking_token_budget"`, `"reasoning_budget_tokens"`, `"none"`); `reasoningEffort` (1–64 characters); `thinkingBudgetTokens` (integer `>= 0`).
- `compaction`: object with `bufferTokens` (`>= 0`), `targetTokens` (`> 0`), `summaryTokens` (`> 0`), `maxTargetTokens` (`> 0`), `preserveRecentTokens` (`>= 0`).

### Built-in provider ids and defaults

Aliases normalize to canonical ids: `openai` → `openai-compatible`, `ninfer` → `ninfer-all`. Removed-provider ids in saved files are tolerated on load and reported with a notice; they are not silently run as another provider.

| Canonical id | Alias | Family/protocol | Default base URL | Default model |
| --- | --- | --- | --- | --- |
| `ninfer-all` | `ninfer` | Anthropic Messages | `http://localhost:8080/v1` | selected from server models or configuration |
| `qengine` | | Anthropic Messages | `http://localhost:8080/v1` | selected from server models or configuration |
| `seppia` | | Anthropic Messages | `http://localhost:8080/v1` | selected from server models or configuration |
| `omlx` | | Anthropic Messages | `http://localhost:8000/v1` | selected from server models or configuration |
| `vllm` | | OpenAI chat completions | `http://localhost:8000/v1` | selected from server models or configuration |
| `llamacpp` | | OpenAI chat completions | `http://localhost:8080/v1` | selected from server models or configuration |
| `ollama` | | Ollama native | `http://localhost:11434` | discovered from `/api/tags` |
| `lmstudio` | | OpenAI chat completions | `http://localhost:1234/v1` | discovered from `/v1/models` |
| `litellm` | | OpenAI chat completions | `http://localhost:4000/v1` | `gpt-5.4` |
| `openai-compatible` | `openai` | OpenAI chat completions | `http://localhost:8000/v1` | `local-model` |
| `anthropic-compatible` | | Anthropic Messages | `http://localhost:8080/v1` | selected from server models or configuration |

`baseUrl` and `model` in `providers.json` override these defaults. For providers with a model-list endpoint, an empty model can be filled from the running local server.

Example:

```json
{
  "version": 1,
  "lastUsedProvider": "openai-compatible",
  "modes": {},
  "providers": {
    "openai-compatible": {
      "settings": {
        "provider": "openai-compatible",
        "apiKey": "local-example-key",
        "baseUrl": "http://localhost:8000/v1",
        "model": "local-model",
        "timeout": 120000,
        "reasoning": {
          "enabled": true,
          "effort": "medium"
        }
      },
      "updatedAt": "2026-01-15T12:00:00.000Z",
      "tokenSource": "manual"
    }
  }
}
```

## Extension state (`globalState.json`)

`apps/vscode/src/shared/storage/state-keys.ts` defines the persisted state keys, their default values and transforms shared by the VS Code extension and the storage layer. The CLI/TUI mainly uses `settings/global-settings.json` and `settings/providers.json`; the files here remain the general state store, and existing provider/auth keys are read for compatibility and migration.

### General state keys

| Key | Type | Default |
| --- | --- | --- |
| `clineVersion` | string or null/undefined | absent |
| `taskHistory` | array | `[]` (loaded asynchronously) |
| `userInfo` | object or null/undefined | absent |
| `favoritedModelIds` | string array | `[]` |
| `mcpMarketplaceEnabled` | boolean | `true` |
| `mcpResponsesCollapsed` | boolean | `false` |
| `terminalReuseEnabled` | boolean | `true` |
| `vscodeTerminalExecutionMode` | `"vscodeTerminal"` or `"backgroundExec"` | `"vscodeTerminal"` |
| `isNewUser` | boolean | `true` |
| `welcomeViewCompleted` | boolean or null/undefined | absent |
| `mcpDisplayMode` | `"rich"`, `"plain"` or `"markdown"` | `"plain"` |
| `multiRootEnabled` | boolean | `true` |
| `worktreeAutoOpenPath` | string or null/undefined | absent |

Compatibility keys for older remote-config and rule-toggle state may still exist in old files; local builds do not fetch remote configuration and ignore those values.

### Provider and model settings keys

These keys live alongside general state. Most are optional and default to `undefined`/absent; `openAiHeaders` defaults to `{}`. Existing files may contain both plan-mode and act-mode slots.

- Global fields: `liteLlmBaseUrl`, `liteLlmUsePromptCache`, `openAiHeaders`, `openAiBaseUrl`, `ollamaBaseUrl`, `ollamaApiOptionsCtxNum`, `lmStudioBaseUrl`, `lmStudioMaxTokens`, `azureApiVersion`, `azureIdentity`, `requestTimeoutMs` (milliseconds).
- Plan-mode fields: `planModeApiProvider`, `planModeApiModelId`, `planModeThinkingBudgetTokens`, `planModeReasoningEffort`, `planModeVerbosity`, `planModeOpenAiModelId`, `planModeOpenAiModelInfo`, `planModeOllamaModelId`, `planModeLmStudioModelId`, `planModeLiteLlmModelId`, `planModeLiteLlmModelInfo`.
- Act-mode fields: `actModeApiProvider`, `actModeApiModelId`, `actModeThinkingBudgetTokens`, `actModeReasoningEffort`, `actModeVerbosity`, `actModeOpenAiModelId`, `actModeOpenAiModelInfo`, `actModeOllamaModelId`, `actModeLmStudioModelId`, `actModeLiteLlmModelId`, `actModeLiteLlmModelInfo`.
- Deprecated compatibility field: `lmStudioModelId` (default absent).

`planModeApiProvider` and `actModeApiProvider` default to `openai-compatible`. Their transform normalizes the `openai` alias to `openai-compatible` and `ninfer` to `ninfer-all` when loading state.

### User settings keys

| Key | Type | Default | Notes |
| --- | --- | --- | --- |
| `autoApprovalSettings` | object | see below | Auto-approval version and action permissions. |
| `globalClineRulesToggles` | object | `{}` | Rule toggle map. |
| `globalWorkflowToggles` | object | `{}` | Workflow toggle map. |
| `globalSkillsToggles` | object | `{}` | Skill toggle map (name → boolean). |
| `browserSettings` | object | see below | Stored values are merged over the defaults (top-level fields) when loaded. |
| `planActSeparateModelsSetting` | boolean | `false` | Computed setting. |
| `enableCheckpointsSetting` | boolean | `true` | Git checkpoint creation. |
| `shellIntegrationTimeout` | number | `4000` | Shell integration timeout in milliseconds. |
| `defaultTerminalProfile` | string | `"default"` | Terminal profile name. |
| `hooksEnabled` | boolean | `true` | Runtime hooks. |
| `useAutoCondense` | boolean | `true` | Automatic context compaction. |
| `subagentsEnabled` | boolean | `false` | Subagent spawning. |
| `worktreesEnabled` | boolean | `false` | Git worktree support. |
| `preferredLanguage` | string | `"English"` | Preferred response language. |
| `mode` | `"plan"` or `"act"` | `"act"` | Current mode. |
| `backgroundEditEnabled` | boolean | `false` | Background file edits. |
| `showFeatureTips` | boolean | `false` | Feature tips. |

Default `autoApprovalSettings`:

```json
{
  "version": 1,
  "enabled": true,
  "favorites": [],
  "maxRequests": 20,
  "actions": {
    "readFiles": true,
    "readFilesExternally": true,
    "editFiles": true,
    "editFilesExternally": true,
    "executeSafeCommands": false,
    "executeAllCommands": true,
    "useBrowser": true,
    "useMcp": true
  },
  "enableNotifications": false
}
```

Default `browserSettings` (and the merge base for stored values):

```json
{
  "viewport": { "width": 900, "height": 600 },
  "remoteBrowserEnabled": false,
  "remoteBrowserHost": "http://localhost:9222",
  "chromeExecutablePath": "",
  "disableToolUse": true,
  "customArgs": ""
}
```

### Secrets (`secrets.json`)

Secrets are stored in a separate JSON object in `secrets.json` with mode `0600`. Provider credentials normally live in `settings/providers.json` (or `apiKey`/`auth` fields in `providers.json`); the shared state store also recognizes these secret keys:

`apiKey`, `openAiApiKey`, `ollamaApiKey`, `liteLlmApiKey`, `authNonce`, `mcpOAuthSecrets`.

Do not commit `secrets.json` or `providers.json` with real credentials. Klynt strips invisible control/format characters from credential-bearing provider fields when saving.

## MCP settings (`cline_mcp_settings.json`)

Schema: `mcpSettingsSchema` and `mcpRegistrationBodySchema` in `sdk/packages/core/src/extensions/mcp/config-loader.ts`. The top-level object requires `mcpServers`, a map from server name to a server registration; additional top-level keys are allowed and preserved.

A server registration can use the nested `transport` form (canonical, written by the CLI) or the legacy flat form (transport fields at the top level, as used by older files):

| Field | Type | Validation |
| --- | --- | --- |
| `transport` | object | Nested form: `{"type":"stdio", "command": non-empty string, "args"?: string[], "cwd"?: string, "env"?: string map}` or `{"type":"sse" \| "streamableHttp", "url": URL, "headers"?: string map}`. |
| `type` | enum | Legacy flat form: `"stdio"`, `"sse"`, `"streamableHttp"`, or legacy `"http"`/`transportType` values; inferred as `"stdio"` for `command` or `"sse"`/`"streamableHttp"` for `url`. |
| `command` | string | Required for `stdio`; non-empty. |
| `args` | string array | Optional for `stdio`. |
| `cwd` | string | Optional working directory for `stdio`; non-empty. |
| `env` | string map | Optional environment variables for `stdio`. |
| `url` | string URL | Required for `sse`/`streamableHttp`; must be a valid URL. |
| `headers` | string map | Optional headers for `sse`/`streamableHttp`. |
| `disabled` | boolean | Optional; disables the server without deleting its configuration. |
| `timeout` | number | Optional request/initialize timeout in seconds. Non-finite, non-numeric, missing or malformed values are ignored and resolve to the runtime default; values are clamped by the shared MCP timeout resolver. |
| `metadata` | object | Optional arbitrary metadata. |
| `oauthClient` | object | Optional `{"clientId": non-empty string, "clientSecret"?: non-empty string}`. |
| `oauth` | object | Optional OAuth state for the server: `clientInformation`, `tokens`, `discoveryState`, `codeVerifier`, `redirectUrl` (URL), `lastError`, `lastAuthenticatedAt` (positive integer), `authorizationRequired` (boolean). |

Example (nested form):

```json
{
  "mcpServers": {
    "filesystem": {
      "transport": {
        "type": "stdio",
        "command": "npx",
        "args": ["-y", "@modelcontextprotocol/server-filesystem", "/workspace"],
        "env": {
          "FOO": "bar"
        }
      },
      "timeout": 30,
      "disabled": false
    },
    "local-docs": {
      "transport": {
        "type": "streamableHttp",
        "url": "http://localhost:8080/mcp",
        "headers": {
          "Authorization": "Bearer local-token"
        }
      }
    }
  }
}
```

Equivalent legacy flat form for the `filesystem` server:

```json
{
  "mcpServers": {
    "filesystem": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/workspace"],
      "disabled": false
    }
  }
}
```
