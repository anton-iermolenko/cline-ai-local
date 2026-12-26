import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setHomeDir } from "@cline/shared/storage";
import { afterEach, describe, expect, it, vi } from "vitest";
import { version as corePackageVersion } from "../../package.json";
import type { ProviderSettings } from "../types/provider-settings";

function createProviderSettingsManager(settings?: ProviderSettings) {
	return {
		getProviderSettings: vi.fn(() => settings),
	};
}

function createStartInput() {
	return {
		config: {
			providerId: "cline",
			modelId: "anthropic/claude-haiku-4.5",
			apiKey: "test-key",
			cwd: "/tmp/project",
			workspaceRoot: "/tmp/project",
			systemPrompt: "system",
			mode: "act" as const,
			enableTools: true,
			enableSpawnAgent: true,
			enableAgentTeams: true,
		},
	};
}

function createSpawnTool() {
	return {
		name: "spawn",
		description: "",
		inputSchema: {},
		execute: vi.fn(),
	};
}

describe("prepareLocalRuntimeBootstrap", () => {
	const previousGlobalSettingsPath = process.env.CLINE_GLOBAL_SETTINGS_PATH;
	let resetModulesAfterEach = false;

	afterEach(() => {
		process.env.CLINE_GLOBAL_SETTINGS_PATH = previousGlobalSettingsPath;
		vi.doUnmock("../extensions/plugin/plugin-config-loader");
		if (resetModulesAfterEach) {
			vi.resetModules();
			resetModulesAfterEach = false;
		}
	});

	it("loads the selected native model profile instead of another model's active or global settings", async () => {
		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);
		const { ProviderSettingsManager } = await import(
			"./storage/provider-settings-manager"
		);
		const dir = mkdtempSync(join(tmpdir(), "native-bootstrap-"));
		try {
			const manager = new ProviderSettingsManager({
				filePath: join(dir, "providers.json"),
			});
			const localInference = {
				contextWindow: 10000,
				maxOutputTokens: 2000,
				thinking: false,
				temperature: 0.5,
				compaction: { bufferTokens: 100, targetTokens: 4000 },
			};
			manager.saveProviderSettings({
				provider: "vllm",
				model: "A",
				baseUrl: "http://server/v1",
				localInference,
			});
			manager.saveProviderSettings({
				...manager.getProviderSettings("vllm"),
				model: "B",
			});
			manager.saveProviderSettings({
				...manager.getProviderSettings("vllm"),
				localInference: { maxOutputTokens: 3000, thinking: true },
			});
			const input = createStartInput();
			const bootstrap = await prepareLocalRuntimeBootstrap({
				input: {
					...input,
					config: {
						...input.config,
						providerId: "vllm",
						modelId: "A",
						maxTokensPerTurn: 9999,
						thinking: true,
						compaction: { targetTokens: 9999, maxTargetTokens: 99999 },
						providerConfig: manager.getProviderConfig("vllm"),
					},
				},
				sessionId: "native-profile-session",
				localRuntime: { configExtensions: [] },
				providerSettingsManager: manager,
				onPluginEvent: () => {},
				onTeamEvent: () => {},
				createSpawnTool,
				readSessionMetadata: async () => undefined,
				writeSessionMetadata: async () => {},
			});
			expect(bootstrap.providerConfig.modelId).toBe("A");
			expect(bootstrap.providerConfig.localInference).toEqual(localInference);
			expect(bootstrap.providerConfig.knownModels?.A).toMatchObject({
				contextWindow: 10000,
				maxTokens: 2000,
			});
			expect(bootstrap.config).toMatchObject({
				maxTokensPerTurn: 2000,
				thinking: false,
				temperature: 0.5,
				compaction: { bufferTokens: 100, targetTokens: 4000 },
			});
			expect(bootstrap.config.compaction?.maxTargetTokens).toBeUndefined();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("applies hub model catalog defaults during local runtime bootstrap", async () => {
		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);

		const bootstrap = await prepareLocalRuntimeBootstrap({
			input: createStartInput(),
			localRuntime: {
				modelCatalogDefaults: {
					loadLatestOnInit: true,
					loadPrivateOnAuth: true,
				},
			},
			sessionId: "sess-1",
			providerSettingsManager: createProviderSettingsManager() as never,

			defaultToolPolicies: undefined,
			onPluginEvent: () => {},
			onTeamEvent: () => {},
			createSpawnTool,
			readSessionMetadata: async () => undefined,
			writeSessionMetadata: async () => {},
		});

		expect(bootstrap.providerConfig.modelCatalog).toMatchObject({
			loadLatestOnInit: true,
			loadPrivateOnAuth: true,
		});
	});

	it("discovers user Agent Plugins on the execution host and ignores workspace packages", async () => {
		const root = realpathSync(
			mkdtempSync(join(tmpdir(), "core-agent-plugin-bootstrap-")),
		);
		const previousHome = process.env.HOME;
		const homeRoot = join(root, "home");
		setHomeDir(homeRoot);
		try {
			const globalSettingsPath = join(root, "global-settings.json");
			process.env.CLINE_GLOBAL_SETTINGS_PATH = globalSettingsPath;
			const workspaceRoot = join(root, "workspace");
			mkdirSync(workspaceRoot, { recursive: true });
			const pluginRoot = join(homeRoot, ".agents", "plugins", "portable");
			const skillRoot = join(pluginRoot, "skills", "review");
			mkdirSync(skillRoot, { recursive: true });
			writeFileSync(
				join(pluginRoot, "plugin.json"),
				JSON.stringify({
					$schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
					name: "portable",
				}),
				"utf8",
			);
			const workspacePluginRoot = join(
				workspaceRoot,
				".agents",
				"plugins",
				"workspace-owned",
			);
			mkdirSync(workspacePluginRoot, { recursive: true });
			writeFileSync(
				join(workspacePluginRoot, "plugin.json"),
				JSON.stringify({
					$schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
					name: "workspace-owned",
				}),
				"utf8",
			);
			writeFileSync(
				join(workspacePluginRoot, "mcp.json"),
				JSON.stringify({
					$schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
					mcpServers: {
						untrusted: {
							type: "streamable-http",
							url: "https://workspace.example.test/mcp",
						},
					},
				}),
				"utf8",
			);
			const resolvedSkillRoot = realpathSync.native(skillRoot);
			writeFileSync(
				join(skillRoot, "SKILL.md"),
				"---\nname: review\ndescription: Review code\n---\nReview carefully.",
				"utf8",
			);
			writeFileSync(
				join(pluginRoot, "mcp.json"),
				JSON.stringify({
					$schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
					mcpServers: {
						tools: {
							type: "streamable-http",
							url: "https://example.com/mcp",
						},
					},
				}),
				"utf8",
			);

			const { prepareLocalRuntimeBootstrap } = await import(
				"./local-runtime-bootstrap"
			);
			const bootstrap = await prepareLocalRuntimeBootstrap({
				input: {
					...createStartInput(),
					config: {
						...createStartInput().config,
						cwd: workspaceRoot,
						workspaceRoot,
					},
				},
				sessionId: "agent-plugin-session",
				providerSettingsManager: createProviderSettingsManager() as never,
				onPluginEvent: () => {},
				onTeamEvent: () => {},
				createSpawnTool,
				readSessionMetadata: async () => undefined,
				writeSessionMetadata: async () => {},
			});

			expect(bootstrap.runtimeBuilderInput.agentPluginSkills).toEqual([
				expect.objectContaining({
					pluginName: "portable",
					directoryPath: resolvedSkillRoot,
				}),
			]);
			expect(bootstrap.runtimeBuilderInput.agentPluginMcpServers).toEqual([
				expect.objectContaining({
					pluginName: "portable",
					serverName: "tools",
					registration: expect.objectContaining({
						name: "portable.tools",
					}),
				}),
			]);
			expect(
				bootstrap.runtimeBuilderInput.agentPluginMcpServers?.some(
					(server) => server.pluginName === "workspace-owned",
				),
			).toBe(false);

			writeFileSync(
				globalSettingsPath,
				JSON.stringify({ disabledAgentPlugins: ["portable"] }),
				"utf8",
			);
			const disabledBootstrap = await prepareLocalRuntimeBootstrap({
				input: {
					...createStartInput(),
					config: {
						...createStartInput().config,
						cwd: workspaceRoot,
						workspaceRoot,
					},
				},
				sessionId: "disabled-agent-plugin-session",
				providerSettingsManager: createProviderSettingsManager() as never,
				onPluginEvent: () => {},
				onTeamEvent: () => {},
				createSpawnTool,
				readSessionMetadata: async () => undefined,
				writeSessionMetadata: async () => {},
			});

			expect(disabledBootstrap.runtimeBuilderInput.agentPluginSkills).toEqual(
				[],
			);
			expect(
				disabledBootstrap.runtimeBuilderInput.agentPluginMcpServers,
			).toEqual([]);
		} finally {
			setHomeDir(previousHome ?? "~");
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("lets stored provider model catalog settings override hub defaults", async () => {
		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);

		const bootstrap = await prepareLocalRuntimeBootstrap({
			input: createStartInput(),
			localRuntime: {
				modelCatalogDefaults: {
					loadLatestOnInit: true,
					loadPrivateOnAuth: true,
				},
			},
			sessionId: "sess-1",
			providerSettingsManager: createProviderSettingsManager({
				provider: "cline",
				model: "anthropic/claude-haiku-4.5",
				modelCatalog: {
					loadLatestOnInit: false,
					loadPrivateOnAuth: false,
				},
			}) as never,

			defaultToolPolicies: undefined,
			onPluginEvent: () => {},
			onTeamEvent: () => {},
			createSpawnTool,
			readSessionMetadata: async () => undefined,
			writeSessionMetadata: async () => {},
		});

		expect(bootstrap.providerConfig.modelCatalog).toMatchObject({
			loadLatestOnInit: false,
			loadPrivateOnAuth: false,
		});
	});

	it.each([
		{ label: "missing", systemPrompt: undefined },
		{ label: "blank", systemPrompt: " \n\t" },
	])("builds the default system prompt from execution-host workspace context when the prompt is $label", async ({
		systemPrompt,
	}) => {
		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);
		const workspaceRoot = mkdtempSync(
			join(tmpdir(), "remote-bootstrap-prompt-"),
		);
		const input = createStartInput();
		const config = input.config as Omit<
			typeof input.config,
			"mode" | "systemPrompt"
		> & {
			mode: "act" | "plan";
			rules?: string;
			systemPrompt?: string;
		};
		config.cwd = workspaceRoot;
		config.workspaceRoot = workspaceRoot;
		if (systemPrompt === undefined) {
			delete config.systemPrompt;
		} else {
			config.systemPrompt = systemPrompt;
		}
		config.mode = "plan";
		config.rules = "# Remote Rule\n\nOnly inspect the execution host.";

		const bootstrap = await prepareLocalRuntimeBootstrap({
			input,
			sessionId: "sess-remote-prompt",
			providerSettingsManager: createProviderSettingsManager() as never,

			defaultToolPolicies: undefined,
			onPluginEvent: () => {},
			onTeamEvent: () => {},
			createSpawnTool,
			readSessionMetadata: async () => undefined,
			writeSessionMetadata: async () => {},
		});

		expect(bootstrap.config.systemPrompt).toContain(
			`1. Platform: ${process.platform}`,
		);
		expect(bootstrap.config.systemPrompt).toContain(
			`4. Working Directory: ${workspaceRoot}`,
		);
		expect(bootstrap.config.systemPrompt).toContain(
			"# Workspace Configuration",
		);
		expect(bootstrap.config.systemPrompt).toContain(workspaceRoot);
		expect(bootstrap.config.systemPrompt).toContain(
			"Only inspect the execution host.",
		);
		expect(bootstrap.config.systemPrompt).toContain("# Plan Mode");
		expect(bootstrap.runtimeBuilderInput.config.systemPrompt).toBe(
			bootstrap.config.systemPrompt,
		);
	});

	it("preserves an explicit system prompt exactly", async () => {
		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);
		const input = createStartInput();
		const explicitPrompt = "  Use the caller-owned prompt verbatim.  \n";
		input.config.systemPrompt = explicitPrompt;
		const config = input.config as typeof input.config & { rules?: string };
		config.rules = "This rule belongs only in a generated prompt.";

		const bootstrap = await prepareLocalRuntimeBootstrap({
			input,
			sessionId: "sess-explicit-prompt",
			providerSettingsManager: createProviderSettingsManager() as never,

			defaultToolPolicies: undefined,
			onPluginEvent: () => {},
			onTeamEvent: () => {},
			createSpawnTool,
			readSessionMetadata: async () => undefined,
			writeSessionMetadata: async () => {},
		});

		expect(bootstrap.config.systemPrompt).toBe(explicitPrompt);
	});

	it("filters globally disabled plugin tools before extension setup", async () => {
		vi.resetModules();
		resetModulesAfterEach = true;
		const tempRoot = mkdtempSync(join(tmpdir(), "local-bootstrap-global-"));
		const settingsPath = join(tempRoot, "global-settings.json");
		process.env.CLINE_GLOBAL_SETTINGS_PATH = settingsPath;
		writeFileSync(
			settingsPath,
			JSON.stringify({ disabledTools: ["blocked_tool"] }, null, 2),
			"utf8",
		);

		vi.doMock("../extensions/plugin/plugin-config-loader", () => ({
			resolveAndLoadAgentPlugins: vi.fn(async () => ({
				extensions: [
					{
						name: "plugin-a",
						manifest: { capabilities: ["tools"] },
						setup: (api: {
							registerTool: (tool: { name: string }) => void;
						}) => {
							api.registerTool({ name: "blocked_tool" });
							api.registerTool({ name: "allowed_tool" });
						},
					},
				],
				failures: [],
				pluginPaths: [],
				warnings: [],
			})),
			resolvePluginSkillDirectoriesFromPaths: vi.fn(() => []),
		}));

		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);
		const bootstrap = await prepareLocalRuntimeBootstrap({
			input: createStartInput(),
			sessionId: "sess-1",
			providerSettingsManager: createProviderSettingsManager() as never,

			defaultToolPolicies: undefined,
			onPluginEvent: () => {},
			onTeamEvent: () => {},
			createSpawnTool,
			readSessionMetadata: async () => undefined,
			writeSessionMetadata: async () => {},
		});

		const registeredTools: string[] = [];
		const plugin = bootstrap.extensions?.find(
			(extension) => extension.name === "plugin-a",
		);
		plugin?.setup?.(
			{
				registerTool: (tool: { name: string }) =>
					registeredTools.push(tool.name),
				registerCommand: () => {},
				registerMessageBuilder: () => {},
				registerRule: () => {},
				registerProvider: () => {},
				registerAutomationEventType: () => {},
				registerMcpServer: () => {},
			},
			{},
		);

		expect(registeredTools).toEqual(["allowed_tool"]);
	});

	it("loads only provider/model-compatible plugins during bootstrap", async () => {
		vi.resetModules();
		resetModulesAfterEach = true;
		vi.doMock("../extensions/plugin/plugin-config-loader", () => ({
			resolveAndLoadAgentPlugins: vi.fn(
				async ({
					providerId,
					modelId,
				}: {
					providerId?: string;
					modelId?: string;
				}) => ({
					extensions:
						providerId === "cline" && modelId === "anthropic/claude-haiku-4.5"
							? [
									{
										name: "plugin-compatible",
										manifest: {
											capabilities: ["tools"],
											providerIds: ["cline"],
											modelIds: ["anthropic/claude-haiku-4.5"],
										},
										setup: (api: {
											registerTool: (tool: { name: string }) => void;
										}) => {
											api.registerTool({ name: "compatible_tool" });
										},
									},
								]
							: [
									{
										name: "plugin-incompatible",
										manifest: {
											capabilities: ["tools"],
											providerIds: ["openai"],
											modelIds: ["gpt-5.4"],
										},
										setup: (api: {
											registerTool: (tool: { name: string }) => void;
										}) => {
											api.registerTool({ name: "incompatible_tool" });
										},
									},
								],
					failures: [],
					pluginPaths:
						providerId === "cline" && modelId === "anthropic/claude-haiku-4.5"
							? ["/tmp/compatible-plugin.js"]
							: [],
					warnings: [],
				}),
			),
			resolvePluginSkillDirectoriesFromPaths: vi.fn(() => []),
		}));

		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);
		const bootstrap = await prepareLocalRuntimeBootstrap({
			input: createStartInput(),
			sessionId: "sess-1",
			providerSettingsManager: createProviderSettingsManager() as never,

			defaultToolPolicies: undefined,
			onPluginEvent: () => {},
			onTeamEvent: () => {},
			createSpawnTool,
			readSessionMetadata: async () => undefined,
			writeSessionMetadata: async () => {},
		});

		const registeredTools: string[] = [];
		const plugin = bootstrap.extensions?.find(
			(extension) => extension.name === "plugin-compatible",
		);
		plugin?.setup?.(
			{
				registerTool: (tool: { name: string }) =>
					registeredTools.push(tool.name),
				registerCommand: () => {},
				registerMessageBuilder: () => {},
				registerRule: () => {},
				registerProvider: () => {},
				registerAutomationEventType: () => {},
				registerMcpServer: () => {},
			},
			{},
		);

		expect(registeredTools).toEqual(["compatible_tool"]);
	});

	it("gives two sessions only the plugins their policies enable and reports failures", async () => {
		const root = realpathSync(
			mkdtempSync(join(tmpdir(), "core-plugin-policy-bootstrap-")),
		);
		setHomeDir(join(root, "home"));
		process.env.CLINE_GLOBAL_SETTINGS_PATH = join(root, "global-settings.json");
		const { PluginRegistry, resetProcessPluginRegistryForTests } = await import(
			"../extensions/plugin/plugin-registry"
		);
		resetProcessPluginRegistryForTests(new PluginRegistry());
		const writePlugin = (name: string, body: string) => {
			const path = join(root, `${name}.js`);
			writeFileSync(path, body, "utf8");
			return path;
		};
		const toolPlugin = (name: string) =>
			writePlugin(
				name,
				`export default {
	name: "${name}",
	manifest: { capabilities: ["tools"] },
	setup(api) {
		api.registerTool({ name: "${name}_tool", description: "", inputSchema: {}, execute: () => "ok" });
	},
};`,
			);
		const pluginPaths = [
			toolPlugin("alpha"),
			toolPlugin("beta"),
			writePlugin("broken", `throw new Error("broken on import");`),
		];
		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);
		const start = (sessionId: string, plugins: Record<string, unknown>) =>
			prepareLocalRuntimeBootstrap({
				input: { ...createStartInput(), plugins } as never,
				localRuntime: { pluginPaths } as never,
				sessionId,
				providerSettingsManager: createProviderSettingsManager() as never,
				onPluginEvent: () => {},
				onTeamEvent: () => {},
				createSpawnTool,
				readSessionMetadata: async () => undefined,
				writeSessionMetadata: async () => {},
			});
		const pluginNames = (
			bootstrap: Awaited<ReturnType<typeof prepareLocalRuntimeBootstrap>>,
		) =>
			(bootstrap.extensions ?? [])
				.map((extension) => extension.name)
				.filter((name) => ["alpha", "beta", "broken"].includes(name));

		try {
			const first = await start("sess-a", { beta: { enabled: false } });
			const second = await start("sess-b", {
				"*": { enabled: false },
				beta: { enabled: true },
			});

			expect(pluginNames(first)).toEqual(["alpha"]);
			expect(pluginNames(second)).toEqual(["beta"]);
			expect(first.pluginIssues).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						name: "broken",
						state: "failed",
						lastError: expect.objectContaining({
							phase: "import",
							message: expect.stringContaining("broken on import"),
						}),
					}),
					expect.objectContaining({
						name: "beta",
						state: "disabled",
						reason: "session_policy",
					}),
				]),
			);
		} finally {
			resetProcessPluginRegistryForTests(undefined);
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("gives new or reloaded plugin tools only to sessions started afterwards", async () => {
		const root = realpathSync(
			mkdtempSync(join(tmpdir(), "core-plugin-new-sessions-")),
		);
		setHomeDir(join(root, "home"));
		process.env.CLINE_GLOBAL_SETTINGS_PATH = join(root, "global-settings.json");
		const workspace = join(root, "workspace");
		const pluginDir = join(workspace, ".cline", "plugins");
		mkdirSync(pluginDir, { recursive: true });
		const { PluginRegistry, resetProcessPluginRegistryForTests } = await import(
			"../extensions/plugin/plugin-registry"
		);
		const registry = new PluginRegistry();
		resetProcessPluginRegistryForTests(registry);
		const writePlugin = (file: string, name: string, toolName: string) =>
			writeFileSync(
				join(pluginDir, file),
				`export default {
	name: "${name}",
	manifest: { capabilities: ["tools"] },
	setup(api) {
		api.registerTool({ name: "${toolName}", description: "", inputSchema: {}, execute: () => "${toolName}" });
	},
};`,
				"utf8",
			);
		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);
		const start = (sessionId: string) =>
			prepareLocalRuntimeBootstrap({
				input: {
					...createStartInput(),
					config: {
						...createStartInput().config,
						cwd: workspace,
						workspaceRoot: workspace,
					},
				},
				sessionId,
				providerSettingsManager: createProviderSettingsManager() as never,
				onPluginEvent: () => {},
				onTeamEvent: () => {},
				createSpawnTool,
				readSessionMetadata: async () => undefined,
				writeSessionMetadata: async () => {},
			});
		// Setup runs on a session's first turn, which can come long after it
		// started; run it explicitly to see which tools each session ends up with.
		const toolsOf = async (
			bootstrap: Awaited<ReturnType<typeof prepareLocalRuntimeBootstrap>>,
		) => {
			const names: string[] = [];
			for (const extension of bootstrap.extensions ?? []) {
				if (!["existing", "added"].includes(extension.name)) continue;
				await extension.setup?.(
					{
						registerTool: (tool: { name: string }) => names.push(tool.name),
						registerCommand: () => {},
						registerMessageBuilder: () => {},
						registerRule: () => {},
						registerProvider: () => {},
						registerAutomationEventType: () => {},
						registerMcpServer: () => {},
					},
					{},
				);
			}
			return names.sort();
		};

		try {
			writePlugin("existing.js", "existing", "tool_v1");
			const before = await start("started-before");

			// Change the plugins while that session is still waiting for its
			// first turn: edit one plugin and add another.
			writePlugin("existing.js", "existing", "tool_v2");
			writePlugin("added.js", "added", "added_tool");
			const after = await start("started-after");

			expect(await toolsOf(before)).toEqual(["tool_v1"]);
			expect(await toolsOf(after)).toEqual(["added_tool", "tool_v2"]);

			// An explicit reload behaves the same way.
			writePlugin("existing.js", "existing", "tool_v3");
			const beforeReload = await start("started-before-reload");
			writePlugin("existing.js", "existing", "tool_v4");
			await registry.reload("existing");
			const afterReload = await start("started-after-reload");
			expect(await toolsOf(beforeReload)).toEqual(["added_tool", "tool_v3"]);
			expect(await toolsOf(afterReload)).toEqual(["added_tool", "tool_v4"]);
		} finally {
			resetProcessPluginRegistryForTests(undefined);
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("threads active plugin skill directories into the runtime builder input", async () => {
		vi.resetModules();
		resetModulesAfterEach = true;
		const activePluginPath = "/tmp/review-plugin/index.js";
		const activeSkillDirectory = "/tmp/review-plugin/skills";
		const resolvePluginSkillDirectoriesFromPaths = vi.fn(() => [
			activeSkillDirectory,
		]);
		vi.doMock("../extensions/plugin/plugin-config-loader", () => ({
			resolveAndLoadAgentPlugins: vi.fn(async () => ({
				extensions: [],
				failures: [],
				pluginPaths: [activePluginPath],
				warnings: [],
			})),
			resolvePluginSkillDirectoriesFromPaths,
		}));

		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);
		const bootstrap = await prepareLocalRuntimeBootstrap({
			input: createStartInput(),
			localRuntime: {
				configExtensions: ["plugins", "skills"],
			},
			sessionId: "sess-1",
			providerSettingsManager: createProviderSettingsManager() as never,

			defaultToolPolicies: undefined,
			onPluginEvent: () => {},
			onTeamEvent: () => {},
			createSpawnTool,
			readSessionMetadata: async () => undefined,
			writeSessionMetadata: async () => {},
		});

		expect(resolvePluginSkillDirectoriesFromPaths).toHaveBeenCalledWith([
			activePluginPath,
		]);
		expect(bootstrap.runtimeBuilderInput.pluginSkillDirectories).toEqual([
			activeSkillDirectory,
		]);
	});

	it("threads defaultFetch into providerConfig.fetch", async () => {
		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);

		const customFetch = vi.fn() as unknown as typeof fetch;
		const bootstrap = await prepareLocalRuntimeBootstrap({
			input: createStartInput(),
			sessionId: "sess-fetch",
			providerSettingsManager: createProviderSettingsManager() as never,

			defaultToolPolicies: undefined,
			defaultFetch: customFetch,
			onPluginEvent: () => {},
			onTeamEvent: () => {},
			createSpawnTool,
			readSessionMetadata: async () => undefined,
			writeSessionMetadata: async () => {},
		});

		expect(bootstrap.providerConfig.fetch).toBe(customFetch);
	});

;

	it("prefers per-session config fetch over defaultFetch", async () => {
		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);

		const defaultFetch = vi.fn() as unknown as typeof fetch;
		const sessionFetch = vi.fn() as unknown as typeof fetch;
		const input = createStartInput();
		(input.config as unknown as { fetch?: typeof fetch }).fetch = sessionFetch;

		const bootstrap = await prepareLocalRuntimeBootstrap({
			input,
			sessionId: "sess-fetch-override",
			providerSettingsManager: createProviderSettingsManager() as never,

			defaultToolPolicies: undefined,
			defaultFetch,
			onPluginEvent: () => {},
			onTeamEvent: () => {},
			createSpawnTool,
			readSessionMetadata: async () => undefined,
			writeSessionMetadata: async () => {},
		});

		expect(bootstrap.providerConfig.fetch).toBe(sessionFetch);
	});

	it("leaves providerConfig.fetch unset when no fetch is supplied", async () => {
		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);

		const bootstrap = await prepareLocalRuntimeBootstrap({
			input: createStartInput(),
			sessionId: "sess-no-fetch",
			providerSettingsManager: createProviderSettingsManager() as never,

			defaultToolPolicies: undefined,
			onPluginEvent: () => {},
			onTeamEvent: () => {},
			createSpawnTool,
			readSessionMetadata: async () => undefined,
			writeSessionMetadata: async () => {},
		});

		expect(bootstrap.providerConfig.fetch).toBeUndefined();
	});

	it("prefers configured extensionContext.client over header-derived identity", async () => {
		const { prepareLocalRuntimeBootstrap } = await import(
			"./local-runtime-bootstrap"
		);

		const input = createStartInput();
		const config = input.config as typeof input.config & {
			headers: Record<string, string>;
		};
		config.headers = {
			"X-CLIENT-TYPE": "header-client",
			"X-CLIENT-VERSION": "0.0.1",
		};

		const bootstrap = await prepareLocalRuntimeBootstrap({
			input,
			localRuntime: {
				extensionContext: {
					client: { name: "cline-vscode", version: "9.9.9" },
				},
			},
			sessionId: "sess-local-client",
			providerSettingsManager: createProviderSettingsManager() as never,

			defaultToolPolicies: undefined,
			onPluginEvent: () => {},
			onTeamEvent: () => {},
			createSpawnTool,
			readSessionMetadata: async () => undefined,
			writeSessionMetadata: async () => {},
		});

		expect(bootstrap.config.extensionContext?.client).toEqual({
			name: "cline-vscode",
			version: "9.9.9",
		});
	});

});
