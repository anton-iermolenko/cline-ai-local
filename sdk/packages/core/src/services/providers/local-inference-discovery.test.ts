import type { ProviderConfig } from "@cline/llms";
import { hasLocalInferenceTokenCounter } from "@cline/shared";
import { describe, expect, it } from "vitest";
import {
	discoverLocalInferenceModels,
	getLocalModelDefaults,
} from "./local-inference-discovery";

describe.each([
	"openai-compatible",
	"anthropic-compatible",
])("%s generic discovery", (providerId) => {
	it("reads the routed catalog and retains estimated counting and advertised tools", async () => {
		const baseUrl = "http://gateway-fixture/mount/v1";
		const models = await discoverLocalInferenceModels({
			providerId,
			modelId: "peer/model",
			baseUrl,
			apiKey: "fixture-key",
			fetch: async (url, init) => {
				expect(String(url)).toBe(`${baseUrl}/models`);
				expect(new Headers(init?.headers).get("authorization")).toBe(
					"Bearer fixture-key",
				);
				return Response.json({
					data: [
						{
							id: "peer/model",
							context_length: 100000,
							top_provider: { max_completion_tokens: 16000 },
							supported_parameters: ["tools", "reasoning_effort"],
						},
					],
				});
			},
		});
		expect(models["peer/model"]).toMatchObject({
			contextWindow: 100000,
			maxTokens: 16000,
		});
		expect(models["peer/model"].capabilities).toEqual(
			expect.arrayContaining(["tools", "reasoning"]),
		);
		expect(
			getLocalModelDefaults(baseUrl, "peer/model", providerId),
		).toMatchObject({ inputTokenCounting: false });
		expect(hasLocalInferenceTokenCounter(providerId)).toBe(false);
	});
});

describe.each(["seppia", "omlx"])("%s native model discovery", (providerId) => {
	it("retains native counting and only the server's reported model settings", async () => {
		const baseUrl = `http://${providerId}-fixture/mount/v1`;
		const models = await discoverLocalInferenceModels({
			providerId,
			baseUrl,
			fetch: async (url: string | URL | Request) => {
				expect(String(url)).toBe(`${baseUrl}/models`);
				return Response.json({
					data: [
						{
							id: "fixture",
							max_model_len: 64000,
							...(providerId === "seppia"
								? {
										input_modalities: ["text", "image"],
										sampling_defaults: { top_k: 12, temperature: 0.7 },
									}
								: {}),
						},
					],
				});
			},
		} as ProviderConfig);
		const defaults = getLocalModelDefaults(baseUrl, "fixture", providerId)!;
		expect(defaults.contextWindow).toBe(64000);
		expect(hasLocalInferenceTokenCounter(providerId, defaults)).toBe(true);
		expect(defaults.supportsReasoning).toBeUndefined();
		if (providerId === "seppia") {
			expect(defaults).toMatchObject({
				topK: 12,
				temperature: 0.7,
				supportsVision: true,
			});
			expect(models.fixture.capabilities).toContain("images");
		} else expect(defaults.supportsVision).toBeUndefined();
	});
});
