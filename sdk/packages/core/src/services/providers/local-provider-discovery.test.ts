import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ProviderSettingsManager } from "../storage/provider-settings-manager";
import {
	discoverLocalInferenceModels,
	getLocalModelDefaults,
	parseLocalModelDefaults,
	refreshLocalModelDefaults,
} from "./local-inference-discovery";

describe("Local-Only provider discovery", () => {
	it("reads ninfer props without treating unlimited output as a positive limit", () => {
		expect(
			parseLocalModelDefaults({
				modalities: { vision: false },
				default_generation_settings: {
					n_ctx: 64000,
					params: { max_tokens: -1, temperature: 0.6, top_k: 20 },
				},
			}),
		).toMatchObject({
			contextWindow: 64000,
			temperature: 0.6,
			topK: 20,
			supportsVision: false,
		});
		expect(
			parseLocalModelDefaults({
				default_generation_settings: { params: { max_tokens: -1 } },
			}),
		).not.toHaveProperty("maxOutputTokens");
	});
	it("discovers Ollama's per-model capabilities and defaults through show", async () => {
		const fetcher = vi.fn(
			async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
				if (String(url).endsWith("/tags"))
					return Response.json({ models: [{ name: "fixture" }] });
				expect(String(url)).toBe("http://fixture/mount/api/show");
				expect(JSON.parse(String(init?.body))).toEqual({ model: "fixture" });
				return Response.json({
					capabilities: ["completion", "tools", "thinking"],
					model_info: { "qwen.context_length": 128000 },
					parameters: "num_ctx 32000\nnum_predict 4000\ntemperature 0.7",
					thinking: { values: [false, true], default: false },
				});
			},
		);
		const config = {
			providerId: "ollama",
			modelId: "fixture",
			baseUrl: "http://fixture/mount/api",
			fetch: fetcher as typeof fetch,
		};
		expect(await discoverLocalInferenceModels(config)).toHaveProperty(
			"fixture",
		);
		await refreshLocalModelDefaults(config, "fixture");
		expect(
			getLocalModelDefaults(config.baseUrl, "fixture", "ollama"),
		).toMatchObject({
			contextWindow: 32000,
			maxOutputTokens: 4000,
			inputTokenCounting: false,
			supportsTools: true,
			supportsReasoning: true,
			thinking: false,
			supportsVision: false,
		});
	});
	it.each([
		"ninfer",
		"ollama",
		"lmstudio",
		"litellm",
		"openai-compatible",
	])("persists independent model slots for %s", (provider) => {
		const dir = mkdtempSync(join(tmpdir(), "cline-provider-profile-"));
		try {
			const manager = new ProviderSettingsManager({
				filePath: join(dir, "providers.json"),
			});
			manager.saveProviderSettings({
				provider,
				model: "A",
				baseUrl: "http://fixture/v1",
				localInference: {
					contextWindow: 64000,
					maxOutputTokens: 8000,
					thinking: true,
				},
			});
			manager.saveProviderSettings(
				{
					...manager.getProviderSettings(provider),
					localInference: {
						contextWindow: 64000,
						maxOutputTokens: 4000,
						thinking: false,
					},
				},
				{ localModelProfile: "p1" },
			);
			manager.saveProviderSettings({
				...manager.getProviderSettings(provider),
				model: "B",
			});
			manager.saveProviderSettings({
				...manager.getProviderSettings(provider),
				model: "A",
			});
			expect(manager.getLocalModelProfileId(provider)).toBe("p1");
			const c = manager.getLocalModelProfileConfig(
				manager.getProviderConfig(provider)!,
				"p2",
			);
			expect(c.localInference).toMatchObject({
				thinking: false,
				thinkingBudgetTokens: 0,
				profileId: "p2",
			});
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("metadata compatibility", () => {
	it("reads modern LM Studio instance context, tools and reasoning defaults", async () => {
		const fetcher = vi.fn(async () =>
			Response.json({
				models: [
					{
						key: "fixture",
						max_context_length: 128000,
						loaded_instances: [
							{ id: "fixture-live", config: { context_length: 32000 } },
						],
						capabilities: {
							vision: true,
							trained_for_tool_use: true,
							reasoning: {
								allowed_options: ["off", "low", "high"],
								default: "low",
							},
						},
					},
				],
			}),
		);
		await refreshLocalModelDefaults(
			{
				providerId: "lmstudio",
				modelId: "fixture-live",
				baseUrl: "http://lmfixture/v1",
				fetch: fetcher as typeof fetch,
			},
			"fixture-live",
		);
		expect(
			getLocalModelDefaults("http://lmfixture/v1", "fixture-live", "lmstudio"),
		).toMatchObject({
			contextWindow: 32000,
			supportsVision: true,
			supportsTools: true,
			supportsReasoning: true,
			thinking: true,
			reasoningEffort: "low",
			inputTokenCounting: false,
		});
	});
	it("does not invent capabilities for an id-only catalog", () => {
		expect(
			parseLocalModelDefaults({ id: "unknown-reasoning-vision-model" }),
		).toEqual({});
	});
	it("keeps legacy context and output when a compatible profile is first initialized", () => {
		const dir = mkdtempSync(join(tmpdir(), "cline-migrate-profile-"));
		try {
			const manager = new ProviderSettingsManager({
				filePath: join(dir, "providers.json"),
			});
			manager.saveProviderSettings({
				provider: "openai-compatible",
				model: "legacy",
				baseUrl: "http://fixture/v1",
				contextWindow: 64000,
				maxTokens: 4096,
				reasoning: { enabled: false },
			});
			expect(
				manager.getProviderConfig("openai-compatible")?.localInference,
			).toMatchObject({
				contextWindow: 64000,
				maxOutputTokens: 4096,
				thinking: false,
				inputTokenCounting: false,
			});
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
