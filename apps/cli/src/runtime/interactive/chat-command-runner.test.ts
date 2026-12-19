import { describe, expect, it, vi } from "vitest";
import {
	type ChatCommandState,
	chatCommandHost,
	createChatCommandHost,
} from "../../utils/chat-commands";
import type { Config } from "../../utils/types";
import {
	type InteractiveChatCommandRuntime,
	runInteractiveChatCommand,
} from "./chat-command-runner";

function makeConfig(): Config {
	return {
		apiKey: "",
		providerId: "cline",
		modelId: "openai/gpt-5.3-codex",
		verbose: false,
		sandbox: false,
		thinking: false,
		outputMode: "text",
		mode: "act",
		systemPrompt: "",
		enableTools: true,
		enableSpawnAgent: true,
		enableAgentTeams: false,
		defaultToolAutoApprove: false,
		toolPolicies: {},
		cwd: process.cwd(),
	};
}

function makeState(config: Config): ChatCommandState {
	return {
		enableTools: config.enableTools,
		autoApproveTools: config.defaultToolAutoApprove,
		cwd: config.cwd,
		workspaceRoot: config.workspaceRoot?.trim() || config.cwd,
	};
}

function makeRuntime(): InteractiveChatCommandRuntime {
	return {
		forkCurrentSession: vi.fn(async () => undefined),
		getActiveSessionId: vi.fn(() => "session-1"),
		openGoal: vi.fn(async () => ({
			prompt: "Start from the goal",
			messages: [],
		})),
		resetForNewSession: vi.fn(async () => {}),
		restartEmpty: vi.fn(async () => {}),
	};
}

describe("runInteractiveChatCommand", () => {
	it.each([
		{
			prompt: '/goal "project plans/goal.md"',
			mode: "act" as const,
			delivery: undefined,
			file: "project plans/goal.md",
		},
		{
			prompt: "/goal",
			mode: "act" as const,
			delivery: undefined,
			notice: "Usage: /goal <goal.md>",
		},
		{
			prompt: "/goal goal.md",
			mode: "plan" as const,
			delivery: undefined,
			notice: "Switch to Act mode",
		},
		{
			prompt: "/goal goal.md",
			mode: "act" as const,
			delivery: "queue" as const,
			notice: "after the current turn ends",
		},
	])("routes only an idle Act-mode goal invocation: $prompt ($mode, $delivery)", async ({
		prompt,
		mode,
		delivery,
		file,
		notice,
	}) => {
		const config = { ...makeConfig(), mode };
		const runtime = makeRuntime();
		const result = await runInteractiveChatCommand({
			prompt,
			enabled: true,
			delivery,
			config,
			host: chatCommandHost,
			chatCommandState: makeState(config),
			autoApproveAllRef: { current: false },
			setInteractiveAutoApprove: () => {},
			sessionRuntime: runtime,
			stop: () => {},
		});
		if (file) {
			expect(runtime.openGoal).toHaveBeenCalledExactlyOnceWith(file);
			expect(result).toMatchObject({
				handled: false,
				input: "Start from the goal",
				openedMessages: [],
			});
		} else {
			expect(runtime.openGoal).not.toHaveBeenCalled();
			expect(result).toMatchObject({
				handled: true,
				turnResult: { commandOutput: expect.stringContaining(notice ?? "") },
			});
		}
	});

	it("handles missing team prompt body as command usage", async () => {
		const config = makeConfig();
		const runtime = makeRuntime();

		const result = await runInteractiveChatCommand({
			prompt: "/team",
			enabled: true,
			config,
			host: chatCommandHost,
			chatCommandState: makeState(config),
			autoApproveAllRef: { current: false },
			setInteractiveAutoApprove: () => {},
			sessionRuntime: runtime,
			stop: () => {},
		});

		expect(result).toEqual({
			handled: true,
			turnResult: {
				usage: { inputTokens: 0, outputTokens: 0 },
				iterations: 0,
				commandOutput:
					"Usage: /team <task description>\nStarts a team of agents for the given task.",
			},
		});
		expect(runtime.restartEmpty).not.toHaveBeenCalled();
	});

	it("rewrites team prompts and enables teams before model submission", async () => {
		const config = makeConfig();
		const runtime = makeRuntime();

		const result = await runInteractiveChatCommand({
			prompt: "/team inspect the TUI",
			enabled: true,
			config,
			host: chatCommandHost,
			chatCommandState: makeState(config),
			autoApproveAllRef: { current: false },
			setInteractiveAutoApprove: () => {},
			sessionRuntime: runtime,
			stop: () => {},
		});

		expect(result.handled).toBe(false);
		if (!result.handled) {
			expect(result.input).toContain("spawn a team of agents");
			expect(result.input).toContain("inspect the TUI");
		}
		expect(config.enableAgentTeams).toBe(true);
		expect(config.teamName).toBeTruthy();
		expect(runtime.restartEmpty).toHaveBeenCalledOnce();
	});

	it("resets slash new without eagerly restarting the runtime", async () => {
		const config = makeConfig();
		const runtime = makeRuntime();

		const result = await runInteractiveChatCommand({
			prompt: "/new",
			enabled: true,
			config,
			host: chatCommandHost,
			chatCommandState: makeState(config),
			autoApproveAllRef: { current: false },
			setInteractiveAutoApprove: () => {},
			sessionRuntime: runtime,
			stop: () => {},
		});

		expect(result).toEqual({
			handled: true,
			turnResult: {
				usage: { inputTokens: 0, outputTokens: 0 },
				iterations: 0,
				commandOutput: "Started a fresh session.",
			},
		});
		expect(runtime.resetForNewSession).toHaveBeenCalledOnce();
		expect(runtime.restartEmpty).not.toHaveBeenCalled();
	});

	it("applies chat command state updates and returns command output", async () => {
		const config = makeConfig();
		const runtime = makeRuntime();
		const state = makeState(config);
		const autoApproveAllRef = { current: false };
		const setInteractiveAutoApprove = vi.fn((enabled: boolean) => {
			autoApproveAllRef.current = enabled;
		});

		const result = await runInteractiveChatCommand({
			prompt: "/yolo on",
			enabled: true,
			config,
			host: chatCommandHost,
			chatCommandState: state,
			autoApproveAllRef,
			setInteractiveAutoApprove,
			sessionRuntime: runtime,
			stop: () => {},
		});

		expect(result).toEqual({
			handled: true,
			turnResult: {
				usage: { inputTokens: 0, outputTokens: 0 },
				iterations: 0,
				commandOutput: "yolo=on",
			},
		});
		expect(state.autoApproveTools).toBe(true);
		expect(setInteractiveAutoApprove).toHaveBeenCalledWith(true);
	});

	it("returns plugin command submit prompts as model input", async () => {
		const config = makeConfig();
		const runtime = makeRuntime();
		const onCommandOutput = vi.fn();
		const host = createChatCommandHost().register("command", {
			names: ["/focus"],
			run: async ({ args }, context) => {
				await context.reply(`Goal guard set: ${args.join(" ")}`);
				await context.submitPrompt?.(args.join(" "));
			},
		});

		const result = await runInteractiveChatCommand({
			prompt: "/focus fix tests",
			enabled: true,
			config,
			host,
			chatCommandState: makeState(config),
			autoApproveAllRef: { current: false },
			setInteractiveAutoApprove: () => {},
			sessionRuntime: runtime,
			stop: () => {},
			onCommandOutput,
		});

		expect(result).toEqual({
			handled: false,
			input: "fix tests",
			commandOutput: "Goal guard set: fix tests",
		});
		expect(onCommandOutput).toHaveBeenCalledWith("Goal guard set: fix tests");
	});
});
