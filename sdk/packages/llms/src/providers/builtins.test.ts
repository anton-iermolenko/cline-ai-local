import { describe, expect, it } from "vitest";
import {
	BUILTIN_PROVIDER_MANIFESTS_BY_ID,
	BUILTIN_SPECS,
	getGeneratedModelsForRuntimeProvider,
	isProviderApiLine,
	resolveProviderApiLineBaseUrl,
} from "./builtins";
import { getModelsForProvider, getProvider } from "./model-registry";
import { GENERATED_PROVIDER_SPECS } from "./providers.generated";

const KEPT_PROVIDER_IDS = [
	"anthropic-compatible",
	"litellm",
	"llamacpp",
	"lmstudio",
	"ninfer-all",
	"ollama",
	"omlx",
	"openai-compatible",
	"qengine",
	"seppia",
	"vllm",
];

describe("kept builtin provider set", () => {
	it("registers exactly the frozen local-first providers", () => {
		expect(BUILTIN_SPECS.map((spec) => spec.id).sort()).toEqual(
			KEPT_PROVIDER_IDS,
		);
		expect(Object.keys(BUILTIN_PROVIDER_MANIFESTS_BY_ID).sort()).toEqual(
			KEPT_PROVIDER_IDS,
		);
	});

	it("does not register removed cloud providers", () => {
		for (const removedId of [
			"cline",
			"cline-pass",
			"openrouter",
			"anthropic",
			"openai-native",
			"openai-codex",
			"vertex",
			"gemini",
			"cerebras",
			"opencode-go",
		]) {
			expect(BUILTIN_PROVIDER_MANIFESTS_BY_ID[removedId]).toBeUndefined();
		}
	});

	it("merges the generated lmstudio spec with the local runtime override", () => {
		expect(GENERATED_PROVIDER_SPECS.map((spec) => spec.id)).toEqual([
			"lmstudio",
		]);
		const generated = GENERATED_PROVIDER_SPECS.find(
			(spec) => spec.id === "lmstudio",
		);
		const builtin = BUILTIN_SPECS.find((spec) => spec.id === "lmstudio");
		expect(generated).toBeDefined();
		expect(builtin).toMatchObject({
			id: "lmstudio",
			name: "LM Studio",
			defaults: { baseUrl: "http://localhost:1234/v1" },
			metadata: { apiKeyOptional: true, localInferenceEngine: "lmstudio" },
		});
	});
});

describe("kept builtin provider metadata", () => {
	it("defaults openai-compatible to a local endpoint instead of OpenAI", async () => {
		await expect(getProvider("openai-compatible")).resolves.toMatchObject({
			id: "openai-compatible",
			name: "OpenAI Compatible",
			baseUrl: "http://localhost:8000/v1",
			defaultModelId: "local-model",
			client: "openai-compatible",
			protocol: "openai-chat",
		});
		await expect(
			getModelsForProvider("openai-compatible"),
		).resolves.toMatchObject({
			"local-model": {
				id: "local-model",
				contextWindow: 128_000,
				maxInputTokens: 128_000,
			},
		});
	});

	it("describes local inference servers and their default endpoints", async () => {
		const expected: Record<string, { baseUrl: string; engine: string }> = {
			"anthropic-compatible": {
				baseUrl: "http://localhost:8080/v1",
				engine: "anthropic-compatible",
			},
			litellm: { baseUrl: "http://localhost:4000/v1", engine: "litellm" },
			llamacpp: { baseUrl: "http://localhost:8080/v1", engine: "llama.cpp" },
			lmstudio: { baseUrl: "http://localhost:1234/v1", engine: "lmstudio" },
			"ninfer-all": { baseUrl: "http://localhost:8080/v1", engine: "ninfer" },
			ollama: { baseUrl: "http://localhost:11434", engine: "ollama" },
			omlx: { baseUrl: "http://localhost:8000/v1", engine: "omlx" },
			qengine: { baseUrl: "http://localhost:8080/v1", engine: "qengine" },
			seppia: { baseUrl: "http://localhost:8080/v1", engine: "seppia" },
			vllm: { baseUrl: "http://localhost:8000/v1", engine: "vllm" },
		};

		for (const [providerId, { baseUrl, engine }] of Object.entries(expected)) {
			await expect(getProvider(providerId)).resolves.toMatchObject({
				id: providerId,
				baseUrl,
				metadata: { apiKeyOptional: true, localInferenceEngine: engine },
			});
		}
	});

	it("models native Anthropic-compatible local servers through the Anthropic client", async () => {
		for (const providerId of [
			"anthropic-compatible",
			"seppia",
			"omlx",
			"ninfer-all",
			"qengine",
		]) {
			await expect(getProvider(providerId)).resolves.toMatchObject({
				protocol: "anthropic",
				client: "anthropic",
			});
		}
	});

	it("uses local runtime defaults for the openai-compatible servers", async () => {
		await expect(getProvider("litellm")).resolves.toMatchObject({
			id: "litellm",
			defaultModelId: "gpt-5.4",
			client: "openai-compatible",
			protocol: "openai-chat",
		});
		for (const providerId of ["vllm", "llamacpp", "lmstudio"]) {
			await expect(getProvider(providerId)).resolves.toMatchObject({
				id: providerId,
				client: "openai-compatible",
				protocol: "openai-chat",
			});
		}
	});

	it("keeps Ollama's empty local model list and keyless configuration", async () => {
		await expect(getProvider("ollama")).resolves.toMatchObject({
			id: "ollama",
			defaultModelId: "default",
			client: "ai-sdk-community",
			baseUrl: "http://localhost:11434",
		});
		await expect(getModelsForProvider("ollama")).resolves.toEqual({});
		expect(BUILTIN_PROVIDER_MANIFESTS_BY_ID["ollama"]?.apiKeyEnv).toEqual([
			"OLLAMA_API_KEY",
		]);
		expect(
			BUILTIN_PROVIDER_MANIFESTS_BY_ID["openai-compatible"]?.apiKeyEnv,
		).toEqual([]);
	});

	it("marks popular providers with a provider capability and rank", async () => {
		await expect(getProvider("litellm")).resolves.toMatchObject({
			capabilities: expect.arrayContaining(["popular"]),
			metadata: { popularRank: 40 },
		});
		await expect(getProvider("openai-compatible")).resolves.toMatchObject({
			capabilities: expect.arrayContaining(["popular"]),
			metadata: { popularRank: 35 },
		});
		await expect(getProvider("ollama")).resolves.toMatchObject({
			capabilities: expect.arrayContaining(["popular"]),
			metadata: { popularRank: 25 },
		});
	});

	it("every kept manifest has at least one model and a default model id", () => {
		for (const providerId of KEPT_PROVIDER_IDS) {
			const manifest = BUILTIN_PROVIDER_MANIFESTS_BY_ID[providerId];
			expect(manifest?.defaultModelId, providerId).toBeTruthy();
			expect(manifest?.models.length, providerId).toBeGreaterThan(0);
		}
	});

	it("provides a generated model lookup for runtime providers", () => {
		expect(getGeneratedModelsForRuntimeProvider("openai-compatible")).toEqual(
			{},
		);
		expect(getGeneratedModelsForRuntimeProvider("anthropic-compatible")).toEqual(
			{},
		);
	});
});

describe("regional API line base URLs", () => {
	it("does not expose regional API lines for kept local-first providers", () => {
		for (const providerId of KEPT_PROVIDER_IDS) {
			const spec = BUILTIN_SPECS.find((s) => s.id === providerId);
			expect(spec?.apiLineBaseUrls, providerId).toBeUndefined();
			expect(
				resolveProviderApiLineBaseUrl(providerId, "china"),
				providerId,
			).toBeUndefined();
		}
	});

	it("validates API line names and returns undefined for unknown providers", () => {
		expect(isProviderApiLine("china")).toBe(true);
		expect(isProviderApiLine("international")).toBe(true);
		expect(isProviderApiLine("mars")).toBe(false);
		expect(
			resolveProviderApiLineBaseUrl("openai-compatible", undefined),
		).toBeUndefined();
		expect(
			resolveProviderApiLineBaseUrl("openai-compatible", "mars"),
		).toBeUndefined();
	});
});
