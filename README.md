<!-- Klynt introduction. Preserve the upstream README below its marker. -->
<p align="center">
  <img src="assets/branding/klynt-banner.png" width="100%" alt="Klynt — Local-first coding agent" />
</p>

<p align="center">
  <strong>Local-first coding agent.</strong>
</p>

**Klynt** is a local-first coding agent for your terminal and VS Code. Connect the model provider you already run — local or remote — and Klynt plans, edits, runs commands and tracks changes without an account or sign-in step.

### What Klynt provides

- **See your context budget.** All Local-Only provider settings distinguish server-reported defaults from your overrides. See how instructions, compaction, preserved recent history, output, safety margin, and new work share the total context.
- **Choose your own model endpoint.** Connect a local server (Ollama, LM Studio, llama.cpp, vLLM, LiteLLM or another local endpoint) or an OpenAI/Anthropic-compatible provider. Keys stay on your machine and no account is required.
- **Count requests before sending.** On ninfer-all, QEngine, Seppia, oMLX, vLLM and llama.cpp, native preflight counting measures prepared requests, keeping safety margins small and leaving more context available for useful work. oMLX serves MLX models on Apple Silicon Macs.
- **Switch saved model profiles.** Default, Profile 1 and Compaction (Non-Thinking) are saved per provider, server and model. Compaction automatically uses its saved profile without switching chat settings. You can also select it for normal conversation, with thinking locked off.
- **Compaction across local and compatible endpoints.** OpenAI Compatible and Anthropic Compatible use the same hierarchical history summaries with local estimates and an editable 2,048-token safety margin; native counters supply measurements where available. Recent exchanges and the latest human instruction are preserved. Balanced merges spread compression across history; targeted source checks can refresh missing or outdated details. The full recorded transcript remains available. [Technical approach](docs/compaction.md).
- **Run a goal team from the CLI.** Open `/goal goal.md` in the terminal UI to coordinate persistent specialists from a Markdown goal, with separate conversations, linked Git worktrees, worker-owned merges, and a shared task and defect board. See [Goal teams](docs/cli/goal-team.md).
- **Explore files and pages.** Search saved pages and read files in focused chunks. Compatible MCP file results stream directly to verified local files without sending their bytes through the model. Revisit relevant passages without filling context with entire documents, keeping long investigations manageable for local models.
- **Run commands through completion.** Native/headless commands outlasting the foreground wait continue under the same PID. Command/wait pairs follow captured logs and results, reducing repeated work and abrupt stops. Registered Selkie browser execution waits use the same verified waiting contract.
- **Edit with guarded drafts.** Chunked drafts, exact-range edits, file hashes and conflict checks help prevent failed edits and repeated work. Previews and applied changes use the same editing engine.
- **Bootstrap your working setup.** The optional [bootstrap kit](bootstrap/README.md) supplies portable rules, explicitly requested Codex expert consultation and [notification templates](bootstrap/notifications/README.md). Add [SearXNG search](docs/sdk/web-research.mdx#searxng-plugin) for self-hosted research. Each integration is opt-in.
- **Restore sessions more reliably.** Resume, Undo, checkpoints and edited messages preserve compaction state. Code-server logging and transport fixes improve stability across long sessions and recovery.

The [Klynt change inventory](docs/fork-differences.md) links these features and supporting fixes to their implementation and integration history.

### Run a goal with a persistent team

Start with the [example goal file](docs/cli/goal-team.example.md). Define the result, acceptance criteria, coordinator instructions and roles such as research, product, design, architecture, development, testing and deployment. In the CLI's Act mode, enter `/goal goal.md`, or launch from the project folder:

```sh
cline --goal goal.md --tui
```

The coordinator assigns work and routes questions and reviews. Each worker has its own conversation with normal compaction, a linked Git worktree and a tool directory. Workers commit and integrate their own changes. Shared cards track owners, prerequisites, fixes and retest evidence; unresolved dependencies block dispatch, and the coordinator closes defects after verification or explicit disposition.

Reopen the same goal file from the same project folder to resume the team. Add `--restart-role frontend` to start a fresh conversation for that role while retaining its worktree and tools. `/clear` returns to a regular chat. Goal integration stays local until you choose to push. The [goal teams guide](docs/cli/goal-team.md) covers setup, recovery and the task workflow.

### Why Klynt exists

It started with a [code-server logging recursion fix](https://github.com/cline/cline/pull/15066) and grew through everyday coding and research on local hardware. The focus is making context, memory and tools work together across sustained tasks.

### How compaction carries a long task forward

Start with the context budget. Normal output and a counting margin are reserved before allocating input. A preferred compacted checkpoint combines instruction/tool overhead, historical notes and recent original exchanges, leaving the remaining input capacity for new work. The hard compaction cap preserves a minimum growth reserve even when an automatic semantic checkpoint exceeds the preferred target.

![Example context budget: a 100,000-token context reserves 10,000 output tokens and 129 margin/boundary tokens. A preferred 45,000-token checkpoint leaves 44,871 tokens of input growth, including a 13,334-token iteration reserve.](assets/docs/context-budget.png)

The layout starts from capacity-based defaults and an instruction estimate. Native counters then measure the prepared request, including system instructions, tools, messages and serialization overhead; this actual count governs admission. Thinking is included in normal output, not reserved twice. [Budget formulas and limits](docs/compaction.md#how-the-context-budget-is-calculated).

The shared agentic path uses **lossy hierarchical compaction**: summarize newly aged history into chronological notes, then merge adjacent notes only when their combined token budget becomes too large. The reducer prefers shallow groups of three before repeatedly compressing an already condensed record. This keeps a bounded working history alongside recent original messages and the latest human instruction.

```mermaid
flowchart LR
  A[Window A] & B[Window B] & C[Window C] --> ABC[Notes A–C]
  D[Window D] & E[Window E] & F[Window F] --> DEF[Notes D–F]
  ABC & DEF & G[Window G] --> AG[Notes A–G]
```

Each merge happens only when the current checkpoint exceeds its quota.

The tradeoff favors a simple continuation context and fresh evidence over routinely searching and expanding an archive of old observations. Some details will be lost from the summaries. When one matters again, the agent can inspect the relevant code, file, command result or page and bring a new observation into recent context. This **rediscovery** can also reveal that an earlier fact has changed; it requires an actual source check and is not automatic recall.

![Rediscovery: detail decreases through summarization and merging, then can rise when the agent checks the source again. Without rediscovery, omitted detail remains outside the working context.](assets/docs/rediscovery.png)

The working summaries are lossy; the saved transcript is retained separately. Designs described as lossless commonly preserve source records and retrieve selected detail into a smaller prompt. Archived evidence can still be stale, and either approach can miss relevant information. Klynt includes bounded provenance and source references, but its ordinary continuation path does not depend on a general archive-search and summary-expansion system.

See [the technical compaction guide](docs/compaction.md) for the map/merge algorithm, token limits, protected context, recovery behavior and tradeoffs. The [settings screenshot](assets/screenshots/local-model-settings.png) remains available as a UI reference.

### Builds and upstream

On Linux amd64, install the Klynt CLI with `brew install anton-iermolenko/repack/klynt`. Download the matching VSIX and install it using **Install from VSIX** in VS Code or code-server. [Klynt releases](https://github.com/anton-iermolenko/klynt-ai-local/releases)

Klynt VSIX builds use the extension ID **`aiermolenko.klynt`**. They install independently of upstream Cline; migrate the settings you want before uninstalling the old extension. VS Code extension storage has its own identity, while the legacy CLI/SDK data directory (`~/.cline`) and `CLINE_*` environment variables remain shared. [Identity and migration details](local/README.md#release-identity).

CLI and extension builds share one committed SDK source and a **`year.month.release`** version, with source provenance, runtime fingerprints and artifact hashes. See [builds and releases](local/README.md), the [development workflow](LOCAL_DEVELOPMENT.md), and [branding assets](assets/branding/README.md).

Klynt is based on Cline, originally created by Cline Bot Inc. and contributors. Cline remains available under its original license. Klynt continues to preserve upstream authorship and license while reworking the CLI and VS Code extension for local models. The original README follows; its installation commands and product links describe **upstream Cline**, not Klynt.

---

<!-- BEGIN UPSTREAM CLINE README -->

<h1 align="center">Cline</h1>

<p align="center">
The open source coding agent in your IDE, terminal, & desktop!
</p>

<div align="center">

<div align="center">
<table>
<tbody>
<td align="center">
<a href="https://docs.cline.bot" target="_blank"><strong>Docs</strong></a>
</td>
<td align="center">
<a href="https://discord.gg/cline" target="_blank"><strong>Discord</strong></a>
</td>
<td align="center">
<a href="https://www.reddit.com/r/cline/" target="_blank"><strong>r/cline</strong></a>
</td>
<td align="center">
<a href="https://github.com/cline/cline/discussions/categories/feature-requests?discussions_q=is%3Aopen+category%3A%22Feature+Requests%22+sort%3Atop" target="_blank"><strong>Feature Requests</strong></a>
</td>
<td align="center">
<a href="https://cline.bot/join-us" target="_blank"><strong>Join us!</strong></a>
</td>
</tbody>
</table>
</div>

</div>

<br>

<div align="center">
<table>
<tr>
<td align="center" width="50%">

### CLI

Run Cline in your terminal.
Interactive chat or fully headless 
for CI/CD and scripting.

```
npm i -g cline
```

<a href="./apps/cli/README.md">Learn more</a>
<br><br>

</td>
<td align="center" width="50%">

### Desktop App

Cline as a native app for macOS and Windows.
Run agent sessions in any folder, schedule
routines, and manage models, plugins, and MCP servers.

<a href="https://cline.bot/desktop">Download for macOS and Windows</a>
<br><br>

</td>
</tr>
<tr>
<td align="center" width="50%">

### VS Code Extension

AI coding assistant in your editor.
Create files, run commands, browse the web,
and use tools with human-in-the-loop approval.

<a href="https://marketplace.visualstudio.com/items?itemName=saoudrizwan.claude-dev">Install from VS Marketplace</a>
<br><br>

</td>
<td align="center" width="50%">

### JetBrains Plugin

The same Cline experience in IntelliJ IDEA,
PyCharm, WebStorm, GoLand, and the rest of
the JetBrains family.

<a href="https://plugins.jetbrains.com/plugin/28247-cline">Install from JetBrains Marketplace</a>
<br><br>

</td>
</tr>
</table>
</div>

<div align="center">
<table>
<tr>
<td align="center">

### SDK

Build your own AI agents and integrations powered by the same engine that runs the CLI, desktop app, VS Code extension, and JetBrains plugin. Custom tools, multi-agent teams, connectors, scheduled automations, and more.

```
npm install @cline/sdk
```

<a href="https://docs.cline.bot/cline-sdk/overview">Documentation</a>
<br><br>

</td>
</tr>
</table>
</div>

---

## Index

| Product | Description | Location | CHANGELOG |
|---------|------------|--------------|--------------|
| **SDK** | Node.js programmatic agent API and extension exports. | [`sdk/`](https://github.com/cline/cline/tree/main/sdk) | [CHANGELOG.md](https://github.com/cline/cline/blob/main/sdk/CHANGELOG.md) |
| **CLI** | Terminal UI, headless mode, shell commands, and CLI-specific flows. | [`apps/cli/`](https://github.com/cline/cline/tree/main/apps/cli) | [CHANGELOG.md](https://github.com/cline/cline/blob/main/apps/cli/CHANGELOG.md) |
| **VS Code Extension** | The Marketplace extension and extension host integration. | [`apps/vscode/`](https://github.com/cline/cline/tree/main/apps/vscode) | [CHANGELOG.md](https://github.com/cline/cline/blob/main/CHANGELOG.md) |
| **Desktop App** | Native macOS and Windows app (Tauri shell, Bun sidecar, Next.js UI). | [`apps/examples/desktop-app/`](https://github.com/cline/cline/tree/main/apps/examples/desktop-app) | [CHANGELOG.md](https://github.com/cline/cline/blob/main/apps/examples/desktop-app/CHANGELOG.md) |
| **JetBrains Plugin** | JetBrains-hosted client that talks to the shared agent core. | Currently we are not open-sourcing JetBrains plugins | - |
| **Docs site** | Public documentation pages. | [`docs/`](https://docs.cline.bot/) | - |

## Edits Code Across Your Project

Cline reads your project structure, understands the relationships between files, and makes coordinated changes across your codebase. It monitors linter and compiler errors as it works, fixing issues like missing imports, type mismatches, and syntax errors before you even see them. In VS Code and JetBrains, every edit shows up as a diff you can review, modify, or revert. All changes are tracked with checkpoints, so you can easily undo the agent's work.

## Runs Bash Commands

Cline executes commands directly in your terminal and watches the output in real time. Install packages, run build scripts, execute tests, deploy applications, manage databases. For long-running processes like dev servers, Cline continues working in the background and reacts to new output as it appears, catching compile errors, test failures, and server crashes as they happen.

## Plan and Act

Toggle between Plan mode and Act mode. In Plan mode, Cline explores your codebase, asks clarifying questions, and lays out a strategy. Once you're aligned, switch to Act mode and Cline executes the plan. Every file edit and terminal command requires your approval, so you stay in control of what actually changes. Or toggle auto-approve and let Cline run autonomously.

## Rules and Skills

Define project-specific rules in `.clinerules` files that guide how Cline works in your codebase: coding standards, architecture conventions, deployment procedures, testing requirements. Rules are picked up automatically by the CLI, VS Code extension, and JetBrains plugin. Use skills to let the model load specific rules when needed.

## Works With Every Model

Cline is not locked to a single AI provider. Use whichever model fits your workflow:

| Provider | Models |
|----------|--------|
| Anthropic | Claude Opus, Sonnet, Haiku |
| OpenAI | GPT series models |
| Google | Gemini series models |
| OpenRouter | 200+ models from any provider |
| Vercel AI Gateway | Route to many providers through one gateway |
| AWS Bedrock | Claude, Llama, and more |
| Azure / GCP Vertex | All hosted models |
| Cerebras / Groq | Fast inference models |
| Ollama / LM Studio | Run local models on your machine |
| Any OpenAI-compatible API | Self-hosted or third-party endpoints |

## Extend With Plugins or MCP Servers

Extend Cline's capabilities with plugins. Using the SDK, register tools and lifecycle hooks programmatically through the plugin system for logging, auditing, policy enforcement, or adding domain-specific capabilities. Simple plugin example below.

```typescript
import { Agent, createTool } from "@cline/sdk"

const deployTool = createTool({
  name: "deploy",
  description: "Deploy the current branch to staging.",
  inputSchema: { type: "object", properties: { env: { type: "string" } }, required: ["env"] },
  execute: async (input) => {
    // your deployment logic
  },
})

const agent = new Agent({ tools: [deployTool], /* ... */ })
```
...or use [MCPs](https://github.com/modelcontextprotocol) to connect to databases, query APIs, manage cloud infrastructure, and interact with external systems. Use [community-built servers](https://github.com/modelcontextprotocol/servers) or ask Cline to create custom tools on the fly. In the CLI, manage servers with `cline mcp`.

## Multi-Agent Teams

Coordinate multiple agents working together on complex tasks. A coordinator agent breaks the work into subtasks and delegates to specialist agents, each with their own tools and context. Team state persists across sessions so you can pick up where you left off.

```bash
cline --team-name auth-sprint "Plan and implement user authentication with tests"
```

## Scheduled Agents

Run agents on cron schedules for recurring automations. Daily PR summaries, weekly dependency checks, codebase health reports. Schedules persist across restarts and run independently of any terminal session.

```bash
cline schedule create "PR summary" \
  --cron "0 9 * * MON-FRI" \
  --prompt "List all open PRs and their review status" \
  --workspace /path/to/repo
```

## Connect to Slack, Telegram, Discord, and More

Chat with your agent from any messaging platform: Telegram, Slack, Discord, Google Chat, WhatsApp, and Linear. Each conversation thread maps to an agent session with full context. Set up access control to restrict who can interact with your agent.

```bash
# Connect to Telegram
cline connect telegram -k $BOT_TOKEN
# Connect to Slack through webhook
cline connect slack --bot-token $SLACK_TOKEN --signing-secret $SECRET --base-url $URL
# Connect to Slack using socket mode
cline connect slack --bot-token $SLACK_TOKEN --app-token $SLACK_APP_TOKEN
```

## Headless CLI for CI/CD

Run Cline with zero interaction for scripting and automation. Pipe input, get JSON output, chain commands, integrate into CI/CD pipelines.

```bash
cline "Run tests and fix any failures"
git diff origin/main | cline "Review these changes for issues"
cline --json "List all TODO comments" | jq -r 'select(.type == "agent_event" and .event.text) | .event.text'
```

## Contributing

Start with the [Contributing Guide](CONTRIBUTING.md). Join our [Discord](https://discord.gg/cline) and head to the `#contributors` channel to connect with other contributors. Check our [careers page](https://cline.bot/join-us) for full-time roles.

## License

[Apache 2.0 © 2026 Cline Bot Inc.](./LICENSE)
