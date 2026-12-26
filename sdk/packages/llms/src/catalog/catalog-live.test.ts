import { describe, expect, it, vi } from "vitest";
import {
	fetchLiveProviderModels,
	fetchModelsDevCatalog,
	fetchModelsDevProviderModels,
	type ModelsDevPayload,
	normalizeModelsDevProviderModels,
	normalizeModelsDevProviderSpecs,
	resolveMaxInputTokens,
	sortModelsByReleaseDate,
} from "./catalog-live";

function localPayload(): ModelsDevPayload {
	return {
		ollama: {
			id: "ollama",
			name: "Ollama",
			npm: "@ai-sdk/openai-compatible",
			api: "http://localhost:11434/v1/",
			env: ["OLLAMA_API_KEY"],
			doc: "https://docs.ollama.com",
			models: {
				"qwen-local": {
					provider: { npm: "@ai-sdk/openai-compatible" },
					tool_call: true,
					reasoning: true,
					reasoning_options: [{ type: "effort", values: ["low", "high"] }],
					release_date: "2026-01-15",
					limit: { context: 131_072, input: 98_304, output: 16_384 },
					modalities: { input: ["text", "image", "pdf"], output: ["text"] },
					cost: { input: 0, output: 0, cache_read: 1 },
				},
				"old-local": {
					tool_call: true,
					release_date: "2024-01-01",
					status: "deprecated",
				},
				"no-tools": {
					tool_call: false,
					release_date: "2026-02-01",
				},
			},
		},
		lmstudio: {
			id: "lmstudio",
			name: "LM Studio",
			npm: "@ai-sdk/openai-compatible",
			api: "http://localhost:1234/v1",
			models: {
				"gpt-oss-local": { tool_call: true, release_date: "2025-08-05" },
			},
		},
		"removed-cloud": {
			id: "removed-cloud",
			name: "Removed Cloud",
			npm: "@ai-sdk/openai-compatible",
			api: "https://cloud.example/v1",
			models: {
				"cloud-model": { tool_call: true },
			},
		},
		unsupported: {
			id: "unsupported",
			name: "Unsupported",
			npm: "@ai-sdk/unknown",
			models: {
				"unknown-model": { tool_call: true },
			},
		},
	};
}

describe("models-dev-catalog", () => {
	it("sorts models by release date descending then id", () => {
		const sorted = sortModelsByReleaseDate({
			b: { id: "b", name: "b", releaseDate: "2025-01-01" },
			a: { id: "a", name: "a", releaseDate: "2025-01-01" },
			newest: { id: "newest", name: "newest", releaseDate: "2026-05-01" },
			undated: { id: "undated", name: "undated" },
		});
		expect(Object.keys(sorted)).toEqual(["newest", "a", "b", "undated"]);
	});

	it("resolves the max input tokens from independent context and input limits", () => {
		expect(resolveMaxInputTokens({ context: 131_072, input: 98_304 })).toBe(
			98_304,
		);
		expect(resolveMaxInputTokens({ context: 32_768, input: 131_072 })).toBe(
			32_768,
		);
		expect(resolveMaxInputTokens({ input: 16_384 })).toBe(16_384);
		expect(resolveMaxInputTokens({ context: 65_536 })).toBe(65_536);
		expect(resolveMaxInputTokens(undefined)).toBe(128_000);
	});

	it("normalizes local-hosted models with capabilities and limits", () => {
		const result = normalizeModelsDevProviderModels(localPayload());

		expect(Object.keys(result).sort()).toEqual(["lmstudio", "ollama"]);
		expect(result.ollama?.["qwen-local"]).toMatchObject({
			id: "qwen-local",
			name: "qwen-local",
			contextWindow: 131_072,
			maxInputTokens: 98_304,
			maxTokens: 16_384,
			capabilities: expect.arrayContaining([
				"tools",
				"reasoning",
				"images",
				"files",
				"prompt-cache",
			]),
			reasoningOptions: [{ type: "effort", values: ["low", "high"] }],
			metadata: { apiProtocol: "openai-chat" },
			pricing: { input: 0, output: 0, cacheRead: 1, cacheWrite: 0 },
		});
		expect(result.ollama?.["old-local"]).toBeUndefined();
		expect(result.ollama?.["no-tools"]).toBeUndefined();
		expect(result["removed-cloud"]).toBeUndefined();
		expect(result.unsupported).toBeUndefined();
	});

	it("orders normalized models newest first", () => {
		const payload = localPayload();
		payload.ollama!.models!["newer-local"] = {
			tool_call: true,
			release_date: "2026-06-01",
		};
		const models = normalizeModelsDevProviderModels(payload).ollama!;
		expect(Object.keys(models)[0]).toBe("newer-local");
	});

	it("normalizes provider specs only for local-hosting providers", () => {
		const specs = normalizeModelsDevProviderSpecs(localPayload());
		expect(Object.keys(specs).sort()).toEqual(["lmstudio", "ollama"]);
		expect(specs.ollama).toMatchObject({
			id: "ollama",
			name: "Ollama",
			family: "openai-compatible",
			modelsProviderId: "ollama",
			defaultModelId: "qwen-local",
			apiKeyEnv: ["OLLAMA_API_KEY"],
			docsUrl: "https://docs.ollama.com",
			defaults: { baseUrl: "http://localhost:11434/v1" },
			capabilities: expect.arrayContaining(["tools", "reasoning", "prompt-cache"]),
		});
		expect(specs.lmstudio).toMatchObject({
			id: "lmstudio",
			family: "openai-compatible",
			defaultModelId: "gpt-oss-local",
			defaults: { baseUrl: "http://localhost:1234/v1" },
		});
	});

	it("fetches and normalizes a models.dev payload", async () => {
		const fetcher = vi.fn<typeof fetch>(async () =>
			new Response(JSON.stringify(localPayload()), { status: 200 }),
		);
		const models = await fetchModelsDevProviderModels(
			"https://models.dev/api.json",
			fetcher,
		);
		expect(fetcher).toHaveBeenCalledWith("https://models.dev/api.json");
		expect(models.ollama?.["qwen-local"]).toBeDefined();
		expect(models["removed-cloud"]).toBeUndefined();
	});

	it("fetches catalog models and provider specs together", async () => {
		const fetcher = vi.fn<typeof fetch>(async () =>
			new Response(JSON.stringify(localPayload()), { status: 200 }),
		);
		const catalog = await fetchModelsDevCatalog(
			"https://models.dev/api.json",
			fetcher,
		);
		expect(Object.keys(catalog.providerModels).sort()).toEqual([
			"lmstudio",
			"ollama",
		]);
		expect(Object.keys(catalog.providerSpecs).sort()).toEqual([
			"lmstudio",
			"ollama",
		]);
	});

	it("keeps only local-hosting providers in the live model refresh", async () => {
		const fetcher = vi.fn<typeof fetch>(async () =>
			new Response(JSON.stringify(localPayload()), { status: 200 }),
		);
		const live = await fetchLiveProviderModels(
			"https://models.dev/api.json",
			fetcher,
		);
		expect(Object.keys(live).sort()).toEqual(["lmstudio", "ollama"]);
	});

	it("returns no live models when the models.dev fetch fails", async () => {
		const fetcher = vi.fn<typeof fetch>(
			async () => new Response("down", { status: 503 }),
		);
		await expect(
			fetchLiveProviderModels("https://models.dev/api.json", fetcher),
		).resolves.toEqual({});
	});

	it("throws when the models.dev request fails", async () => {
		const fetcher = vi.fn<typeof fetch>(
			async () => new Response("down", { status: 503 }),
		);
		await expect(
			fetchModelsDevProviderModels("https://models.dev/api.json", fetcher),
		).rejects.toThrow(
			"Failed to load model catalog from https://models.dev/api.json: HTTP 503",
		);
	});
});
