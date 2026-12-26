import { describe, expect, it } from "vitest";
import { createOpenAICompatibleProvider } from "./ai-sdk";
import { BUILTIN_PROVIDER_REGISTRATIONS } from "./builtins-runtime";
import { createGateway } from "./gateway";
import { BUILT_IN_PROVIDER_IDS, normalizeProviderId } from "./ids";
import {
	getModelsForProvider,
	getProvider,
	getProviderIds,
} from "./model-registry";
import { GENERATED_PROVIDER_SPECS } from "./providers.generated";

function generatedProviderDefault(providerId: string): string {
	const defaultModelId = GENERATED_PROVIDER_SPECS.find(
		(spec) => spec.id === providerId,
	)?.defaultModelId;
	if (!defaultModelId) {
		throw new Error(`Generated provider ${providerId} has no default model`);
	}
	return defaultModelId;
}

describe("provider-ids", () => {
	it("keeps built-in provider ids aligned with model registry loaders", () => {
		const registryProviderIds = new Set(getProviderIds());
		for (const providerId of BUILT_IN_PROVIDER_IDS) {
			expect(registryProviderIds.has(providerId)).toBe(true);
		}
		for (const providerId of registryProviderIds) {
			expect(BUILT_IN_PROVIDER_IDS).toContain(providerId);
		}
	});

;

	it("uses openai-compatible as the OpenAI Compatible built-in provider", async () => {
		expect(normalizeProviderId("openai")).toBe("openai-compatible");
		expect(BUILT_IN_PROVIDER_IDS).not.toContain("openai");
		expect(BUILT_IN_PROVIDER_IDS).toContain("openai-compatible");

		await expect(getProvider("openai-compatible")).resolves.toMatchObject({
			id: "openai-compatible",
			name: "OpenAI Compatible",
			baseUrl: "http://localhost:8000/v1",
			defaultModelId: "local-model",
			client: "openai-compatible",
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

		const registration = BUILTIN_PROVIDER_REGISTRATIONS.find(
			(item) => item.manifest.id === "openai-compatible",
		);
		await expect(registration?.loadProvider?.()).resolves.toMatchObject({
			createProvider: createOpenAICompatibleProvider,
		});

		const gateway = createGateway({
			providerConfigs: [
				{
					providerId: "openai-compatible",
					apiKey: "test-key",
					baseUrl: "https://gateway.example.invalid/v1",
					models: [{ id: "gpt-oss-120b", name: "GPT OSS 120B" }],
				},
			],
		});
		expect(gateway.listModels("openai-compatible")).toContainEqual(
			expect.objectContaining({
				id: "gpt-oss-120b",
				providerId: "openai-compatible",
			}),
		);
	});

;

;

;

	it("routes LiteLLM through Chat Completions like other openai-compatible built-ins", async () => {
		// LiteLLM proxies commonly serve /chat/completions but not /responses;
		// pinning the provider to the Responses API broke them (#10781, #13003).
		const provider = await getProvider("litellm");
		expect(provider).toMatchObject({
			id: "litellm",
			protocol: "openai-chat",
			client: "openai-compatible",
		});

		const registration = BUILTIN_PROVIDER_REGISTRATIONS.find(
			(item) => item.manifest.id === "litellm",
		);
		await expect(registration?.loadProvider?.()).resolves.toMatchObject({
			createProvider: createOpenAICompatibleProvider,
		});
	});

;

;

;

;
});
