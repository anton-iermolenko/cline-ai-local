import { createSessionCompactionState, projectSessionCompactionState, type SessionCompactionState } from "@cline/core"
const CLOUD_CREATION_UNCONFIRMED_ERROR_CODE = "cloud_creation_unconfirmed"
import type { ClineMessage, TurnState } from "@shared/ExtensionMessage"
import { GetTaskHistoryRequest } from "@shared/proto/cline/task"
import { describe, expect, it, vi } from "vitest"
import { ClineError } from "@shared/ClineError"
import { isClineManagedProvider } from "@/shared/utils/cline"
import { Controller as SdkController } from "./SdkController"
import type { SdkInitialMessages } from "./session-host"
import { createTaskProxy, type TaskProxy } from "./task-proxy"
import type { VscodeSessionHost } from "./vscode-session-host"
import { resolveWorkspaceManagerPaths, resolveWorkspaceRootPath } from "./workspace-root"

describe("isClineManagedProvider", () => {
	it("identifies the legacy Cline provider id", () => {
		expect(isClineManagedProvider("cline")).toBe(true)
		expect(isClineManagedProvider("anthropic")).toBe(false)
		expect(isClineManagedProvider(undefined)).toBe(false)
	})
})

describe("resolveWorkspaceRootPath", () => {
	it("uses the first non-empty workspace path when available", () => {
		expect(resolveWorkspaceRootPath(["", "/workspace"], "/Users/tester/Desktop")).toBe("/workspace")
	})

	it("falls back to Desktop when no workspace folder is open", () => {
		expect(resolveWorkspaceRootPath([], "/Users/tester/Desktop")).toBe("/Users/tester/Desktop")
	})
})

const { buildBaseStateMock } = vi.hoisted(() => ({
	buildBaseStateMock: vi.fn(async () => ({ taskHistory: [] })),
}))
vi.mock("@core/controller/state/getStateToPostToWebview", () => ({
	getStateToPostToWebview: buildBaseStateMock,
}))

describe("SDK state and retry coordination", () => {
	it("rebuilds the snapshot when the epoch moves while the state is being built", async () => {
		buildBaseStateMock.mockClear()
		const minter = { epoch: 1, nextSeq: () => 1 }
		const controller = {
			stateManager: {
				getGlobalSettingsKey: () => undefined,
				getGlobalStateKey: () => undefined,
				getRemoteConfigSettings: () => ({}),
				setGlobalState: vi.fn(),
			},
			backgroundCommandRunning: false,
			backgroundCommandTaskId: undefined,
			foregroundCommands: { isRunning: false },
			isRemoteConfigAvailable: false,
			currentRemoteConfigRevision: undefined,
			ensureWorkspaceManager: async () => undefined,
			taskHistory: {
				listHistory: async () => {
					// A conversation boundary (follow-up on an idle session) bumps the
					// epoch while this snapshot's transcript copy is already taken.
					minter.epoch = 2
					return []
				},
			},
			sessions: { getActiveSession: () => undefined },
			cloud: {
				getCurrentTaskInfo: () => undefined,
				getCloudModelId: () => "cloud-model",
				nextCloudModelId: () => "cloud-model",
				clinePassSubscribed: () => undefined,
			},
			turnStateTracker: { get: () => undefined },
			messageTranslatorState: { getMinter: () => minter },
			getStateToPostToWebview: SdkController.prototype.getStateToPostToWebview,
		}

		const state = await SdkController.prototype.getStateToPostToWebview.call(controller as never)

		expect(buildBaseStateMock).toHaveBeenCalledTimes(2)
		expect(state.epoch).toBe(2)
	})
})

describe("edit/regenerate compaction", () => {
	const source: SdkInitialMessages = [
		{ role: "user", content: "initial task" },
		{ role: "assistant", content: "initial answer" },
		{ role: "user", content: "follow-up" },
		{ role: "assistant", content: "follow-up answer" },
		{ role: "user", content: "superseded newest prompt" },
		{ role: "assistant", content: "superseded answer" },
	]
	const summary: SdkInitialMessages = [{ role: "user", content: "First summary", metadata: { kind: "compaction_summary" } }]
	function fixture(state?: SessionCompactionState, active = true) {
		const sdkHost = {
			readSessionCompactionState: vi.fn().mockResolvedValue(state),
			readLiveMessages: vi.fn().mockResolvedValue(source),
			readMessages: vi.fn().mockResolvedValue(source.slice(0, 4)),
			get: vi.fn().mockResolvedValue({ cwd: "/workspace" }),
			dispose: vi.fn().mockResolvedValue(undefined),
		}
		const startNewSession = vi.fn(async (_input: Parameters<VscodeSessionHost["start"]>[0]) => ({
			startResult: { sessionId: "replacement" },
			sdkHost,
		}))
		const controller = Object.assign(Object.create(SdkController.prototype), {
			task: {
				taskId: "original",
				messageStateHandler: {
					getClineMessages: () => [
						{ ts: 1, type: "say", say: "task", text: "initial task" },
						{ ts: 3, type: "say", say: "user_feedback", text: "follow-up" },
						{ ts: 5, type: "say", say: "user_feedback", text: "superseded newest prompt" },
					],
				},
			},
			sessions: {
				trackSessionStart: (operation: () => Promise<unknown>) => operation(),
				getActiveSession: () => (active ? { sessionId: "original", sdkHost, isRunning: false } : undefined),
				startNewSession,
				fireAndForgetSend: vi.fn(),
			},
			createTempSessionHost: vi.fn().mockResolvedValue(sdkHost),
			taskHistory: { findHistoryItem: async () => undefined, updateTaskHistoryItem: vi.fn() },
			getWorkspaceRoot: async () => "/workspace",
			stateManager: { getGlobalSettingsKey: () => "act" },
			sessionConfigBuilder: { build: async () => ({ providerId: "anthropic", apiKey: "test-key", modelId: "model" }) },
			resolveContextMentions: async (text: string) => text,
			interactions: { clearPending: vi.fn() },
			turnStateTracker: { set: vi.fn() },
			messageTranslatorState: { clearTurnOutcome: vi.fn() },
			resetMessageTranslatorAndFence: vi.fn(),
			postStateToWebview: vi.fn(),
		})
		const edit = (messageTs = 5) =>
			SdkController.prototype.editMessageAndRegenerate.call(controller as never, { messageTs, text: "edited newest" })
		return { controller, sdkHost, startNewSession, edit }
	}

	it.each([true, false])("keeps a validated summary and recent tail for active=%s", async (active) => {
		// An older copied checkpoint may cover an unchanged tail as well as
		// the actual summary. Derivation must peel that tail before the edit.
		const state = createSessionCompactionState({
			sourceMessages: source,
			compactedMessages: [...summary, ...source.slice(2)],
			conversationId: "original",
		})
		const before = JSON.stringify(state)
		const { controller, sdkHost, startNewSession, edit } = fixture(state, active)
		await edit()
		const start = startNewSession.mock.calls[0][0]
		expect(start.initialMessages).toEqual(source.slice(0, 4))
		expect(start.initialCompactionState?.source_message_count).toBe(2)
		expect(start.initialCompactionState?.conversation_id).toBeUndefined()
		expect(start.config.sessionId).toBeUndefined()
		if (!start.initialCompactionState || !start.initialMessages) throw new Error("Missing carried context")
		const projected = projectSessionCompactionState(start.initialCompactionState, [
			...start.initialMessages,
			{ role: "user", content: "edited newest" },
		])
		expect(projected?.map((m) => m.content)).toEqual([
			[{ type: "text", text: expect.stringContaining("\nFirst summary\n</historySection>") }],
			"follow-up",
			"follow-up answer",
			"edited newest",
		])
		expect(JSON.stringify(start.initialCompactionState)).not.toContain("superseded")
		expect(JSON.stringify(state)).toBe(before)
		expect(sdkHost.readSessionCompactionState).toHaveBeenCalledWith("original")
		expect(sdkHost.readSessionCompactionState.mock.invocationCallOrder[0]).toBeLessThan(
			sdkHost.readLiveMessages.mock.invocationCallOrder[0],
		)
		expect(sdkHost.readMessages).not.toHaveBeenCalled()
		expect(controller.sessions.fireAndForgetSend).toHaveBeenCalledWith(
			sdkHost,
			"replacement",
			"edited newest",
			undefined,
			undefined,
		)
		if (!active) expect(sdkHost.dispose).toHaveBeenCalledWith("editMessageAndRegenerate")
	})

	it.each([1, 3])("invalidates a summary when editing covered message %s", async (messageTs) => {
		const state = createSessionCompactionState({ sourceMessages: source.slice(0, 4), compactedMessages: summary })
		const { startNewSession, edit } = fixture(state)
		await edit(messageTs)
		expect(startNewSession.mock.calls[0][0].initialMessages).toEqual(source.slice(0, messageTs === 1 ? 0 : 2))
		expect(startNewSession.mock.calls[0][0]).not.toHaveProperty("initialCompactionState")
	})

	it("rejects a stale summary whose source prefix no longer matches", async () => {
		const state = createSessionCompactionState({
			sourceMessages: [{ role: "user", content: "different history" }],
			compactedMessages: summary,
		})
		const { startNewSession, edit } = fixture(state)
		await edit()
		expect(startNewSession.mock.calls[0][0]).not.toHaveProperty("initialCompactionState")
	})

	it("edits normally when there is no compaction checkpoint", async () => {
		const { startNewSession, edit } = fixture()
		await edit()
		expect(startNewSession.mock.calls[0][0].initialMessages).toEqual(source.slice(0, 4))
		expect(startNewSession.mock.calls[0][0]).not.toHaveProperty("initialCompactionState")
	})

	it("supports a host without a compaction reader", async () => {
		const { sdkHost, startNewSession, edit } = fixture()
		Reflect.deleteProperty(sdkHost, "readSessionCompactionState")
		await edit()
		expect(startNewSession.mock.calls[0][0]).not.toHaveProperty("initialCompactionState")
	})

	it("leaves the old session intact when reading its checkpoint fails", async () => {
		const { controller, sdkHost, startNewSession, edit } = fixture()
		sdkHost.readSessionCompactionState.mockRejectedValue(new Error("checkpoint read failed"))
		await expect(edit()).rejects.toThrow("checkpoint read failed")
		expect(startNewSession).not.toHaveBeenCalled()
		expect(controller.interactions.clearPending).not.toHaveBeenCalled()
	})
})

describe("hasWorkspaceCheckpointForMessage", () => {
	const messages = [
		{ ts: 1, type: "say", say: "task", text: "start" },
		{ ts: 2, type: "say", say: "text", text: "done" },
		{ ts: 3, type: "say", say: "user_feedback", text: "continue" },
	]
	const sdkMessages = [
		{ role: "user", content: "start" },
		{ role: "assistant", content: "done" },
		{ role: "user", content: "continue" },
	]

	it("reads the live conversation of the active session", async () => {
		const readLiveMessages = vi.fn().mockResolvedValue(sdkMessages)
		const readMessages = vi.fn().mockResolvedValue([])
		const controller = {
			task: { taskId: "task-a", messageStateHandler: { getClineMessages: () => messages } },
			sessions: {
				getActiveSession: () => ({
					sessionId: "task-a",
					sdkHost: {
						get: async () => ({
							metadata: { checkpoint: { history: [{ ref: "checkpoint-b", createdAt: 1, runCount: 2 }] } },
						}),
						readLiveMessages,
						readMessages,
					},
				}),
			},
		}

		await expect(SdkController.prototype.hasWorkspaceCheckpointForMessage.call(controller as never, 3)).resolves.toBe(true)
		await expect(SdkController.prototype.hasWorkspaceCheckpointForMessage.call(controller as never, 1)).resolves.toBe(false)
		expect(readLiveMessages).toHaveBeenCalledWith("task-a")
		expect(readMessages).not.toHaveBeenCalled()
	})

	it("agrees with editMessageAndRegenerate on which messages exist while the transcript lags", async () => {
		// The persisted transcript is written after Core reports the turn done,
		// so it can still lack the newest user message while its checkpoint exists.
		const readLiveMessages = vi.fn().mockResolvedValue(sdkMessages)
		const readMessages = vi.fn().mockResolvedValue(sdkMessages.slice(0, 2))
		const restore = vi.fn().mockRejectedValue(new Error("stop at restore"))
		// The prototype supplies the private implementation the public method delegates to.
		const controller = Object.assign(Object.create(SdkController.prototype), {
			task: { taskId: "task-a", messageStateHandler: { getClineMessages: () => messages } },
			sessions: {
				trackSessionStart: (operation: () => Promise<unknown>) => operation(),
				getActiveSession: () => ({
					sessionId: "task-a",
					isRunning: false,
					sdkHost: {
						get: async () => ({
							cwd: "C:/work",
							metadata: { checkpoint: { history: [{ ref: "checkpoint-b", createdAt: 1, runCount: 2 }] } },
						}),
						readLiveMessages,
						readMessages,
						restore,
					},
				}),
			},
			taskHistory: { findHistoryItem: async () => undefined },
			getWorkspaceRoot: async () => "C:/work",
			stateManager: { getGlobalSettingsKey: () => "act" },
			sessionConfigBuilder: { build: async () => ({ providerId: "anthropic", apiKey: "key", modelId: "model" }) },
			resolveContextMentions: async (text: string) => text,
		})

		await expect(SdkController.prototype.hasWorkspaceCheckpointForMessage.call(controller as never, 3)).resolves.toBe(true)
		await expect(
			SdkController.prototype.editMessageAndRegenerate.call(controller as never, {
				messageTs: 3,
				text: "continue, edited",
				restoreWorkspace: true,
			}),
		).rejects.toThrow("stop at restore")
		expect(restore).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "task-a", checkpointRunCount: 2 }))
		expect(readMessages).not.toHaveBeenCalled()
	})

	it("runs message edits and checkpoint restores inside a tracked session start", async () => {
		// Both read the mode setting and swap the session outside the rebuild
		// lock, so a mode toggle must be able to wait for them to finish.
		let tracking = false
		const trackedRestores: boolean[] = []
		const restore = vi.fn(async () => {
			trackedRestores.push(tracking)
			throw new Error("stop at restore")
		})
		const restoreActiveSession = vi.fn(async () => {
			trackedRestores.push(tracking)
			return {}
		})
		const controller = Object.assign(Object.create(SdkController.prototype), {
			task: { taskId: "task-a", messageStateHandler: { getClineMessages: () => messages } },
			sessions: {
				trackSessionStart: async (operation: () => Promise<unknown>) => {
					tracking = true
					try {
						return await operation()
					} finally {
						tracking = false
					}
				},
				restoreActiveSession,
				getActiveSession: () => ({
					sessionId: "task-a",
					isRunning: false,
					sdkHost: {
						get: async () => ({
							cwd: "C:/work",
							metadata: { checkpoint: { history: [{ ref: "checkpoint-b", createdAt: 1, runCount: 2 }] } },
						}),
						readLiveMessages: vi.fn().mockResolvedValue(sdkMessages),
						readMessages: vi.fn().mockResolvedValue(sdkMessages),
						restore,
					},
				}),
			},
			taskHistory: { findHistoryItem: async () => undefined },
			getWorkspaceRoot: async () => "C:/work",
			stateManager: { getGlobalSettingsKey: () => "act" },
			sessionConfigBuilder: { build: async () => ({ providerId: "anthropic", apiKey: "key", modelId: "model" }) },
			resolveContextMentions: async (text: string) => text,
			postStateToWebview: async () => undefined,
		})

		await expect(
			SdkController.prototype.editMessageAndRegenerate.call(controller as never, {
				messageTs: 3,
				text: "continue, edited",
				restoreWorkspace: true,
			}),
		).rejects.toThrow("stop at restore")
		await SdkController.prototype.restoreCheckpoint.call(controller as never, {
			checkpointRunCount: 2,
			restoreType: "workspace",
		})

		expect(trackedRestores).toEqual([true, true])
	})

	it("uses and disposes a temporary host for a history task", async () => {
		const tempHost = {
			get: vi.fn().mockResolvedValue({
				metadata: { checkpoint: { history: [{ ref: "checkpoint-a", createdAt: 1, runCount: 1 }] } },
			}),
			readMessages: vi.fn().mockResolvedValue(sdkMessages),
			dispose: vi.fn().mockRejectedValue(new Error("cleanup failed")),
		}
		const controller = {
			task: { taskId: "task-a", messageStateHandler: { getClineMessages: () => messages } },
			sessions: { getActiveSession: () => undefined },
			createTempSessionHost: vi.fn().mockResolvedValue(tempHost),
		}

		await expect(SdkController.prototype.hasWorkspaceCheckpointForMessage.call(controller as never, 1)).resolves.toBe(true)
		expect(tempHost.get).toHaveBeenCalledWith("task-a")
		expect(tempHost.dispose).toHaveBeenCalledWith("workspaceCheckpointForMessage")
	})

	it("reports no checkpoint when the host cannot be read", async () => {
		const controller = {
			task: { taskId: "task-a", messageStateHandler: { getClineMessages: () => messages } },
			sessions: { getActiveSession: () => undefined },
			createTempSessionHost: vi.fn().mockRejectedValue(new Error("host unavailable")),
		}

		await expect(SdkController.prototype.hasWorkspaceCheckpointForMessage.call(controller as never, 1)).resolves.toBe(false)
	})

	it("reports no checkpoint for messages that did not start a run", async () => {
		const answerMessages = [
			{ ts: 1, type: "say", say: "task", text: "start" },
			{ ts: 2, type: "ask", ask: "followup", text: "which file?" },
			{ ts: 3, type: "say", say: "user_feedback", text: "src/index.ts" },
		]
		const createTempSessionHost = vi.fn()
		const controller = {
			task: { taskId: "task-a", messageStateHandler: { getClineMessages: () => answerMessages } },
			sessions: { getActiveSession: () => undefined },
			createTempSessionHost,
		}

		await expect(SdkController.prototype.hasWorkspaceCheckpointForMessage.call(controller as never, 3)).resolves.toBe(false)
		expect(createTempSessionHost).not.toHaveBeenCalled()
	})
})

describe("resolveWorkspaceManagerPaths", () => {
	it("returns the host's workspace folder paths, dropping blank entries", () => {
		expect(resolveWorkspaceManagerPaths(["/workspace", "  ", "/other"], "/Users/tester/Desktop")).toEqual([
			"/workspace",
			"/other",
		])
	})

	it("falls back to a single root when no workspace folder is open", () => {
		// Legacy-parity: an empty VS Code window must still yield a usable root
		// so @-mention file search doesn't fail with workspace_unavailable.
		expect(resolveWorkspaceManagerPaths([], "/Users/tester/Desktop")).toEqual(["/Users/tester/Desktop"])
		expect(resolveWorkspaceManagerPaths(undefined, "/Users/tester/Desktop")).toEqual(["/Users/tester/Desktop"])
		expect(resolveWorkspaceManagerPaths(["", "   "], "/Users/tester/Desktop")).toEqual(["/Users/tester/Desktop"])
	})

	it("prefers real workspace folders over the fallback", () => {
		expect(resolveWorkspaceManagerPaths(["/workspace"], "/Users/tester/Desktop")).toEqual(["/workspace"])
	})

	it("returns no roots when the fallback is also unavailable", () => {
		expect(resolveWorkspaceManagerPaths([], undefined)).toEqual([])
		expect(resolveWorkspaceManagerPaths([], "  ")).toEqual([])
	})
})

