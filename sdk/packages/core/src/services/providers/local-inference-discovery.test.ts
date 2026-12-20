import type { ProviderConfig } from "@cline/llms";
import { hasLocalInferenceTokenCounter } from "@cline/shared";
import { describe, expect, it } from "vitest";
import {
	discoverLocalInferenceModels,
	getLocalModelDefaults,
} from "./local-inference-discovery";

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
