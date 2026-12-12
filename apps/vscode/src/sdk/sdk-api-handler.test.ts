import { CORE_BUILD_VERSION } from "@cline/core"
import { createHandler } from "@cline/llms"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { version as extensionVersion } from "../../package.json"
import { buildSdkProviderConfig } from "./sdk-api-handler"

const mocks = vi.hoisted(() => {
	const providerSettingsManager = {
		getProviderSettings: vi.fn(),
		getProviderConfig: vi.fn(),
		getLocalModelSettings: vi.fn(),
	}
	return {
		getProviderSettingsManager: vi.fn(() => providerSettingsManager),
		providerSettingsManager,
	}
})

vi.mock("./provider-migration", () => ({
	getProviderSettingsManager: mocks.getProviderSettingsManager,
}))

vi.mock("@shared/services/Logger", () => ({
	Logger: {
		warn: vi.fn(),
	},
}))

describe("buildSdkProviderConfig", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		mocks.providerSettingsManager.getProviderConfig.mockReset()
		mocks.providerSettingsManager.getLocalModelSettings.mockReset()
	})

	it.each([
		"vllm",
		"llamacpp",
	] as const)("sends commit completions with the selected %s profile and no thinking", async (provider) => {
		const localInference = {
			contextWindow: 150_000,
			maxOutputTokens: 6_000,
			topP: 0.85,
			thinking: true,
			reasoningEffort: "high",
			thinkingBudgetTokens: 2_000,
			inputTokenCounting: false,
		}
		mocks.providerSettingsManager.getProviderSettings.mockReturnValue({ provider, baseUrl: "http://fixture/v1" })
		mocks.providerSettingsManager.getProviderConfig.mockReturnValue({
			providerId: provider,
			modelId: "other-model",
			timeoutMs: 45_000,
			localInference: { contextWindow: 64_000, maxOutputTokens: 4_000 },
		})
		mocks.providerSettingsManager.getLocalModelSettings.mockReturnValue(localInference)
		const config = buildSdkProviderConfig(
			{ actModeApiProvider: provider, actModeApiModelId: "fixture", actModeReasoningEffort: "high" },
			"act",
			{ disableReasoning: true },
		)
		expect(mocks.providerSettingsManager.getLocalModelSettings).toHaveBeenCalledWith(provider, "fixture")
		expect(config.localInference).toMatchObject({ contextWindow: 150_000, thinking: false, topP: 0.85 })
		expect(config.timeoutMs).toBe(45_000)
		expect(config.maxOutputTokens).toBe(6_000)
		expect(config.thinkingBudgetTokens).toBeUndefined()
		expect(config.reasoningEffort).toBeUndefined()
		expect(localInference.thinking).toBe(true)
		expect(localInference.thinkingBudgetTokens).toBe(2_000)

		const fetch = vi.fn<typeof globalThis.fetch>()
		fetch.mockResolvedValue(
			new Response(
				'data: {"id":"fixture","object":"chat.completion.chunk","created":0,"model":"fixture","choices":[{"index":0,"delta":{"role":"assistant","content":"fix: preserve native settings"},"finish_reason":null}]}\n\n' +
					'data: {"id":"fixture","object":"chat.completion.chunk","created":0,"model":"fixture","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
				{ headers: { "Content-Type": "text/event-stream" } },
			),
		)
		let text = ""
		for await (const chunk of createHandler({ ...config, fetch }).createMessage("Generate a commit message", [
			{ role: "user", content: "diff" },
		])) {
			if (chunk.type === "text") text += chunk.text
			if (chunk.type === "done") expect(chunk.success).toBe(true)
		}
		expect(text).toBe("fix: preserve native settings")
		const [input, init] = fetch.mock.calls[0]
		const request = await new Request(input, init).json()
		expect(request).toMatchObject({
			model: "fixture",
			max_tokens: 6_000,
			top_p: 0.85,
			chat_template_kwargs: { enable_thinking: false },
		})
	})

	it.each(["vllm", "llamacpp"] as const)("uses discovered context defaults for standalone %s handlers", (provider) => {
		mocks.providerSettingsManager.getProviderSettings.mockReturnValue({ provider })
		mocks.providerSettingsManager.getProviderConfig.mockReturnValue({
			providerId: provider,
			modelId: "fixture",
			localInference: { serverDefaults: { contextWindow: 131_072 } },
		})
		const config = buildSdkProviderConfig({ planModeApiProvider: provider, planModeApiModelId: "fixture" }, "plan", {
			disableReasoning: true,
		})
		expect(config.localInference?.contextWindow).toBe(131_072)
		expect(config.modelInfo?.contextWindow).toBe(131_072)
		expect(mocks.providerSettingsManager.getLocalModelSettings).toHaveBeenCalledWith(provider, "fixture")
	})

	it("uses shared Cline OAuth credentials for ClinePass direct handlers", () => {
		mocks.providerSettingsManager.getProviderSettings.mockImplementation((providerId: string) => {
			if (providerId !== "cline") {
				return undefined
			}
			return {
				provider: "cline",
				auth: {
					accessToken: "workos:shared-cline-token",
					refreshToken: "refresh-token",
				},
			}
		})

		const providerConfig = buildSdkProviderConfig(
			{
				actModeApiProvider: "cline-pass",
				actModeClinePassModelId: "cline-pass/glm-5.2",
			},
			"act",
		)

		expect(providerConfig).toMatchObject({
			providerId: "cline-pass",
			modelId: "cline-pass/glm-5.2",
			apiKey: "workos:shared-cline-token",
		})
		expect(mocks.providerSettingsManager.getProviderSettings).toHaveBeenCalledWith("cline")
	})

	it("uses provider-specific settings for SDK-backed direct handlers", () => {
		mocks.providerSettingsManager.getProviderSettings.mockImplementation((providerId: string) => {
			if (providerId !== "v0") {
				return undefined
			}
			return {
				provider: "v0",
				apiKey: "v0-key",
			}
		})

		const providerConfig = buildSdkProviderConfig(
			{
				actModeApiProvider: "v0",
				actModeApiModelId: "v0-1.5-md",
			},
			"act",
		)

		expect(providerConfig).toMatchObject({
			providerId: "v0",
			modelId: "v0-1.5-md",
			apiKey: "v0-key",
		})
		expect(mocks.providerSettingsManager.getProviderSettings).toHaveBeenCalledWith("v0")
	})

	it("forwards the Ollama request timeout and context window to standalone handlers", () => {
		mocks.providerSettingsManager.getProviderSettings.mockReturnValue(undefined)

		const providerConfig = buildSdkProviderConfig(
			{
				actModeApiProvider: "ollama",
				actModeOllamaModelId: "qwen2.5:7b",
				requestTimeoutMs: 45_000,
				ollamaApiOptionsCtxNum: "16384",
			},
			"act",
		)

		expect(providerConfig).toMatchObject({
			providerId: "ollama",
			modelId: "qwen2.5:7b",
			timeoutMs: 45_000,
			modelInfo: { id: "qwen2.5:7b", contextWindow: 16384 },
		})
		expect(providerConfig.localInference).toBeUndefined()
	})

	it("migrates the legacy Ollama context into a saved profile without a discovered limit", () => {
		mocks.providerSettingsManager.getProviderConfig.mockReturnValue({
			providerId: "ollama",
			modelId: "qwen2.5:7b",
			localInference: { inputTokenCounting: false },
		})
		const config = buildSdkProviderConfig(
			{
				actModeApiProvider: "ollama",
				actModeOllamaModelId: "qwen2.5:7b",
				ollamaApiOptionsCtxNum: "16384",
			},
			"act",
		)
		expect(config.modelInfo?.contextWindow).toBe(16384)
		expect(config.localInference?.contextWindow).toBe(16384)
	})

	it("does not fill an undiscovered profile context from the Ollama fallback", () => {
		mocks.providerSettingsManager.getProviderConfig.mockReturnValue({
			providerId: "ollama",
			modelId: "qwen2.5:7b",
			localInference: { inputTokenCounting: false },
		})
		const config = buildSdkProviderConfig({ actModeApiProvider: "ollama", actModeOllamaModelId: "qwen2.5:7b" }, "act")
		expect(config.localInference?.contextWindow).toBeUndefined()
		expect(config.modelInfo?.contextWindow).toBeUndefined()
	})

	it("does not borrow another model's controls when the selected Ollama model has no profile", () => {
		mocks.providerSettingsManager.getProviderConfig.mockReturnValue({
			providerId: "ollama",
			modelId: "different-model",
			timeoutMs: 45000,
			maxOutputTokens: 4000,
			temperature: 0.9,
			localInference: { contextWindow: 64000, thinking: true },
		})
		const config = buildSdkProviderConfig(
			{
				actModeApiProvider: "ollama",
				actModeOllamaModelId: "qwen2.5:7b",
				ollamaApiOptionsCtxNum: "16384",
			},
			"act",
		)
		expect(config.localInference).toBeUndefined()
		expect(config.modelInfo?.contextWindow).toBe(16384)
		expect(config.maxOutputTokens).toBeUndefined()
		expect(config.temperature).toBeUndefined()
		expect(config.timeoutMs).toBe(45000)
	})

	it("attaches the Cline surface headers for Cline billing providers", () => {
		mocks.providerSettingsManager.getProviderSettings.mockReturnValue({
			provider: "cline",
			apiKey: "cline-token",
		})

		const providerConfig = buildSdkProviderConfig(
			{
				actModeApiProvider: "cline",
				actModeApiModelId: "deepseek/deepseek-v4-flash",
			},
			"act",
			{
				client: {
					name: "VSCode Extension",
					version: "4.1.16",
					platform: "Visual Studio Code",
					platformVersion: "1.109.0",
					isMultiRoot: false,
				},
			},
		)

		expect(providerConfig.headers).toMatchObject({
			"HTTP-Referer": "https://cline.bot",
			"X-Title": "Cline",
			"User-Agent": "Cline/4.1.16",
			"X-IS-MULTIROOT": "false",
			"X-CLIENT-TYPE": "VSCode Extension",
			"X-CLIENT-VERSION": "4.1.16",
			"X-PLATFORM": "Visual Studio Code",
			"X-PLATFORM-VERSION": "1.109.0",
		})
		// A standalone handler is not a task, so no task id is claimed.
		expect(providerConfig.headers && "X-Task-ID" in providerConfig.headers).toBe(false)
	})

	it("attaches the Cline surface headers for ClinePass", () => {
		mocks.providerSettingsManager.getProviderSettings.mockReturnValue({
			provider: "cline",
			auth: { accessToken: "workos:shared-cline-token" },
		})

		const providerConfig = buildSdkProviderConfig(
			{
				actModeApiProvider: "cline-pass",
				actModeClinePassModelId: "cline-pass/glm-5.2",
			},
			"act",
		)

		// Without a resolved host context the extension's own identity is used.
		expect(providerConfig.headers).toMatchObject({
			"X-CLIENT-TYPE": "VSCode Extension",
			"X-CLIENT-VERSION": extensionVersion,
			"X-CORE-VERSION": CORE_BUILD_VERSION,
			"User-Agent": `Cline/${extensionVersion}`,
		})
	})

	it("does not attach Cline surface headers to other providers, but keeps their stored headers", () => {
		mocks.providerSettingsManager.getProviderSettings.mockReturnValue({
			provider: "anthropic",
			apiKey: "sk-ant",
			headers: { "x-custom": "kept" },
		})

		const providerConfig = buildSdkProviderConfig(
			{
				actModeApiProvider: "anthropic",
				actModeApiModelId: "claude-sonnet-5",
			},
			"act",
		)

		expect(providerConfig.headers).toEqual({ "x-custom": "kept" })
	})

	it("omits timeoutMs for Ollama when no explicit timeout is configured", () => {
		mocks.providerSettingsManager.getProviderSettings.mockReturnValue(undefined)

		const providerConfig = buildSdkProviderConfig(
			{
				actModeApiProvider: "ollama",
				actModeOllamaModelId: "qwen2.5:7b",
			},
			"act",
		)

		expect(providerConfig.providerId).toBe("ollama")
		expect("timeoutMs" in providerConfig).toBe(false)
	})
})
